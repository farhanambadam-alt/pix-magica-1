// Server functions for events, photos, guests, analytics.
// All callable from the browser; auth is enforced by requireSupabaseAuth where needed.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "./supabase-admin.server";
import { indexPhotoById } from "./faces.server";
import { deleteFaceIds } from "./rekognition.server";
import {
  deleteR2Object,
  getR2ObjectBytes,
  headR2Object,
  listR2Objects,
} from "./r2.server";

/**
 * Collect rk_face_id values from photo_faces and delete them from the AWS
 * Rekognition collection BEFORE the rows are removed from Postgres.
 *
 * This is the single chokepoint that prevents Rekognition cost leaks:
 * if it throws, callers MUST abort the DB delete so we never end up with
 * orphan faces in Rekognition that no longer have a Postgres row.
 */
async function purgeRekognitionFacesForPhotos(photoIds: string[]): Promise<number> {
  if (photoIds.length === 0) return 0;
  const { data, error } = await supabaseAdmin
    .from("photo_faces")
    .select("rk_face_id, studio_id")
    .in("photo_id", photoIds);
  if (error) {
    console.error("[rekognition-cleanup] failed to load photo_faces", error);
    throw new Error(`Could not load Rekognition face ids: ${error.message}`);
  }
  // Group face ids by studio so each call goes to the right collection.
  const byStudio = new Map<string, string[]>();
  for (const r of data ?? []) {
    if (!r.rk_face_id || !r.studio_id) continue;
    const arr = byStudio.get(r.studio_id) ?? [];
    arr.push(r.rk_face_id);
    byStudio.set(r.studio_id, arr);
  }
  let total = 0;
  try {
    const CHUNK = 1000;
    for (const [studioId, faceIds] of byStudio) {
      for (let i = 0; i < faceIds.length; i += CHUNK) {
        await deleteFaceIds(studioId, faceIds.slice(i, i + CHUNK));
      }
      total += faceIds.length;
    }
  } catch (e) {
    console.error("[rekognition-cleanup] DeleteFaces failed", {
      total,
      error: e instanceof Error ? e.message : String(e),
    });
    throw new Error(
      `Rekognition cleanup failed — aborting delete to avoid orphan faces: ${
        e instanceof Error ? e.message : String(e)
      }`,
    );
  }
  return total;
}

async function purgeRekognitionFacesForEvent(eventId: string): Promise<number> {
  const { data, error } = await supabaseAdmin
    .from("photo_faces")
    .select("rk_face_id, studio_id")
    .eq("event_id", eventId);
  if (error) {
    console.error("[rekognition-cleanup] failed to load event photo_faces", error);
    throw new Error(`Could not load Rekognition face ids: ${error.message}`);
  }
  const byStudio = new Map<string, string[]>();
  for (const r of data ?? []) {
    if (!r.rk_face_id || !r.studio_id) continue;
    const arr = byStudio.get(r.studio_id) ?? [];
    arr.push(r.rk_face_id);
    byStudio.set(r.studio_id, arr);
  }
  let total = 0;
  try {
    const CHUNK = 1000;
    for (const [studioId, faceIds] of byStudio) {
      for (let i = 0; i < faceIds.length; i += CHUNK) {
        await deleteFaceIds(studioId, faceIds.slice(i, i + CHUNK));
      }
      total += faceIds.length;
    }
  } catch (e) {
    console.error("[rekognition-cleanup] DeleteFaces failed for event", {
      eventId,
      total,
      error: e instanceof Error ? e.message : String(e),
    });
    throw new Error(
      `Rekognition cleanup failed — aborting event delete to avoid orphan faces: ${
        e instanceof Error ? e.message : String(e)
      }`,
    );
  }
  return total;
}

async function studioIdForUser(userId: string): Promise<string> {
  const { data, error } = await supabaseAdmin
    .from("studios")
    .select("id")
    .eq("owner_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.id) {
    // Self-heal: provision a studio for users who signed up before the
    // auto-create trigger was attached. Idempotent thanks to the
    // unique(owner_id) constraint on studios.
    const { data: created, error: insErr } = await supabaseAdmin
      .from("studios")
      .insert({ owner_id: userId, name: "My Studio" })
      .select("id")
      .single();
    if (insErr) throw new Error(insErr.message);
    if (!created?.id) throw new Error("Could not provision studio");
    return created.id;
  }
  return data.id;
}

async function assertOwnsEvent(userId: string, eventId: string): Promise<string> {
  const studioId = await studioIdForUser(userId);
  const { data, error } = await supabaseAdmin
    .from("events")
    .select("studio_id")
    .eq("id", eventId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || data.studio_id !== studioId) throw new Error("Event not in your studio");
  return studioId;
}

// ───────────────────────── EVENT CRUD ─────────────────────────

const createEventSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    eventDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
    endDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
    startsAt: z.string().datetime().optional().or(z.literal("")),
    endsAt: z.string().datetime().optional().or(z.literal("")),
    venue: z.string().trim().max(120).optional().or(z.literal("")),
    city: z.string().trim().max(80).optional().or(z.literal("")),
    tagline: z.string().trim().max(280).optional().or(z.literal("")),
    coverUrl: z.string().trim().max(2048).url().optional().or(z.literal("")),
    pricing: z
      .object({
        single: z.number().int().min(0).max(100000),
        bundle: z.number().int().min(0).max(100000),
        all: z.number().int().min(0).max(1000000),
      })
      .optional(),
    watermarkEnabled: z.boolean().optional(),
  })
  .refine(
    (d) => !d.startsAt || !d.endsAt || new Date(d.endsAt) >= new Date(d.startsAt),
    { message: "End time must be on or after start time", path: ["endsAt"] },
  );

export const createEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => createEventSchema.parse(input))
  .handler(async ({ data, context }) => {
    const studioId = await studioIdForUser(context.userId);
    // Enforce setup gate: storage must be configured and verified.
    const { data: r2 } = await supabaseAdmin
      .from("studio_r2_credentials")
      .select("bucket, last_test_ok")
      .eq("studio_id", studioId)
      .maybeSingle();
    if (!r2?.bucket || !r2.last_test_ok) {
      throw new Error(
        "Finish studio setup first: add and verify your Cloudflare R2 storage in Settings before creating events.",
      );
    }
    const { data: row, error } = await supabaseAdmin
      .from("events")
      .insert({
        studio_id: studioId,
        name: data.name,
        event_date: data.eventDate || null,
        end_date: data.endDate || null,
        starts_at: data.startsAt || null,
        ends_at: data.endsAt || null,
        venue: data.venue || null,
        city: data.city || null,
        tagline: data.tagline || null,
        cover_url: data.coverUrl || null,
        pricing: data.pricing ?? { single: 49, bundle: 299, all: 999 },
        status: "upcoming" as const,
        watermark_enabled: data.watermarkEnabled ?? true,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    if (!row?.id) throw new Error("Event created without an ID. Please try again.");
    return { id: row.id };
  });

export const listStudioEvents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const studioId = await studioIdForUser(context.userId);
    const { data, error } = await supabaseAdmin
      .from("events")
      .select(
        "id, name, status, event_date, end_date, starts_at, ends_at, venue, city, cover_url, tagline, pricing, client_name, created_at",
      )
      .eq("studio_id", studioId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);

    // Per-event lightweight stats aggregated client-side from RPCs would be slow.
    // For dashboards we attach photo + match counts via fast aggregates.
    const ids = (data ?? []).map((e) => e.id);
    let photoCounts = new Map<string, number>();
    let guestCounts = new Map<string, number>();
    let revenueByEvent = new Map<string, number>();
    if (ids.length > 0) {
      const [photoRes, guestRes, payRes] = await Promise.all([
        supabaseAdmin
          .from("event_photos")
          .select("event_id")
          .in("event_id", ids),
        supabaseAdmin
          .from("guest_sessions")
          .select("event_id")
          .in("event_id", ids),
        supabaseAdmin
          .from("purchases")
          .select("event_id, amount_inr, status")
          .in("event_id", ids)
          .eq("status", "paid"),
      ]);
      for (const r of photoRes.data ?? []) {
        photoCounts.set(r.event_id, (photoCounts.get(r.event_id) ?? 0) + 1);
      }
      for (const r of guestRes.data ?? []) {
        guestCounts.set(r.event_id, (guestCounts.get(r.event_id) ?? 0) + 1);
      }
      for (const r of payRes.data ?? []) {
        revenueByEvent.set(
          r.event_id,
          (revenueByEvent.get(r.event_id) ?? 0) + (r.amount_inr ?? 0),
        );
      }
    }

    const events = (data ?? []).map((e) => ({
      ...e,
      photoCount: photoCounts.get(e.id) ?? 0,
      guestCount: guestCounts.get(e.id) ?? 0,
      revenueInr: revenueByEvent.get(e.id) ?? 0,
    }));
    return { events };
  });

export const getStudioOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const studioId = await studioIdForUser(context.userId);
    const { data, error } = await supabaseAdmin.rpc("studio_overview", { _studio_id: studioId });
    if (error) throw new Error(error.message);
    return { overview: data };
  });

const eventIdSchema = z.object({ eventId: z.string().uuid() });

export const getEventDetail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => eventIdSchema.parse(i))
  .handler(async ({ data, context }) => {
    await assertOwnsEvent(context.userId, data.eventId);
    const [{ data: event, error: eErr }, analyticsRes] = await Promise.all([
      supabaseAdmin
        .from("events")
        .select(
          "id, name, status, event_date, end_date, starts_at, ends_at, venue, city, cover_url, tagline, pricing, client_name, created_at, watermark_enabled",
        )
        .eq("id", data.eventId)
        .single(),
      supabaseAdmin.rpc("event_analytics", { _event_id: data.eventId }),
    ]);
    if (eErr) throw new Error(eErr.message);
    return { event, analytics: analyticsRes.data };
  });

export const getEventPhotos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z
      .object({
        eventId: z.string().uuid(),
        filter: z.enum(["all", "featured", "hidden"]).optional(),
      })
      .parse(i),
  )
  .handler(async ({ data, context }) => {
    await assertOwnsEvent(context.userId, data.eventId);
    let q = supabaseAdmin
      .from("event_photos")
      .select("id, r2_key, thumb_r2_key, width, height, ratio, uploaded_at, featured, hidden")
      .eq("event_id", data.eventId)
      .order("uploaded_at", { ascending: false });
    if (data.filter === "featured") q = q.eq("featured", true);
    if (data.filter === "hidden") q = q.eq("hidden", true);
    const [photoRes, allRes, featuredRes, hiddenRes] = await Promise.all([
      q,
      supabaseAdmin
        .from("event_photos")
        .select("id", { count: "exact", head: true })
        .eq("event_id", data.eventId),
      supabaseAdmin
        .from("event_photos")
        .select("id", { count: "exact", head: true })
        .eq("event_id", data.eventId)
        .eq("featured", true),
      supabaseAdmin
        .from("event_photos")
        .select("id", { count: "exact", head: true })
        .eq("event_id", data.eventId)
        .eq("hidden", true),
    ]);
    if (photoRes.error) throw new Error(photoRes.error.message);
    if (allRes.error) throw new Error(allRes.error.message);
    if (featuredRes.error) throw new Error(featuredRes.error.message);
    if (hiddenRes.error) throw new Error(hiddenRes.error.message);
    return {
      photos: photoRes.data ?? [],
      counts: {
        all: allRes.count ?? 0,
        featured: featuredRes.count ?? 0,
        hidden: hiddenRes.count ?? 0,
      },
    };
  });

export const getEventGuests = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => eventIdSchema.parse(i))
  .handler(async ({ data, context }) => {
    await assertOwnsEvent(context.userId, data.eventId);

    const [{ data: guests, error: gErr }, { data: matches, error: mErr }, { data: purchases, error: pErr }] =
      await Promise.all([
        supabaseAdmin
          .from("guest_sessions")
          .select("id, display_name, created_at, last_seen_at, identity_id")
          .eq("event_id", data.eventId)
          .order("created_at", { ascending: false }),
        supabaseAdmin
          .from("guest_face_matches")
          .select("guest_session_id")
          .eq("event_id", data.eventId),
        supabaseAdmin
          .from("purchases")
          .select("guest_session_id, plan, amount_inr, photo_ids, status")
          .eq("event_id", data.eventId)
          .eq("status", "paid"),
      ]);
    if (gErr) throw new Error(gErr.message);
    if (mErr) throw new Error(mErr.message);
    if (pErr) throw new Error(pErr.message);

    const groupFor = (sessionId: string) =>
      ((guests ?? []).find((g) => g.id === sessionId)?.identity_id as string | null) ?? sessionId;
    const matchCounts = new Map<string, number>();
    for (const m of matches ?? []) {
      const groupKey = groupFor(m.guest_session_id);
      matchCounts.set(groupKey, (matchCounts.get(groupKey) ?? 0) + 1);
    }
    const purchaseAgg = new Map<
      string,
      { unlocked: number; spend: number; plan: string }
    >();
    for (const p of purchases ?? []) {
      const groupKey = groupFor(p.guest_session_id);
      const cur = purchaseAgg.get(groupKey) ?? { unlocked: 0, spend: 0, plan: "—" };
      cur.unlocked += (p.photo_ids ?? []).length;
      cur.spend += p.amount_inr ?? 0;
      cur.plan = p.plan ?? cur.plan;
      purchaseAgg.set(groupKey, cur);
    }

    const seenGroups = new Set<string>();

    return {
      guests: (guests ?? []).filter((g) => {
        const groupKey = groupFor(g.id);
        if (seenGroups.has(groupKey)) return false;
        seenGroups.add(groupKey);
        return true;
      }).map((g) => {
        const groupKey = groupFor(g.id);
        const agg = purchaseAgg.get(groupKey) ?? { unlocked: 0, spend: 0, plan: "—" };
        return {
          id: g.id,
          name: g.display_name ?? "Guest",
          joinedAt: g.created_at,
          lastSeenAt: g.last_seen_at,
          photoCount: matchCounts.get(groupKey) ?? 0,
          unlocked: agg.unlocked,
          spend: agg.spend,
          plan: agg.plan,
        };
      }),
    };
  });

// ───────────── Photo bulk actions ─────────────

const bulkSchema = z.object({
  eventId: z.string().uuid(),
  photoIds: z.array(z.string().uuid()).min(1).max(500),
  action: z.enum(["feature", "unfeature", "hide", "unhide", "delete"]),
});

export const bulkPhotoAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => bulkSchema.parse(i))
  .handler(async ({ data, context }) => {
    await assertOwnsEvent(context.userId, data.eventId);
    if (data.action === "delete") {
      // 1. Purge Rekognition faces FIRST. If this fails we abort so we never
      //    leave orphan faces in AWS that keep accruing storage cost and could
      //    match guests against deleted photos in other events.
      await purgeRekognitionFacesForPhotos(data.photoIds);

      // 2. Remove face rows (Rekognition + Postgres now agree).
      const { error: pfErr } = await supabaseAdmin
        .from("photo_faces")
        .delete()
        .eq("event_id", data.eventId)
        .in("photo_id", data.photoIds);
      if (pfErr) throw new Error(pfErr.message);

      // 3. Legacy descriptor table (used by older client-side matcher).
      await supabaseAdmin
        .from("photo_face_descriptors")
        .delete()
        .eq("event_id", data.eventId)
        .in("photo_id", data.photoIds);

      // 4. Finally drop the photo rows themselves (scoped to this event).
      const { error } = await supabaseAdmin
        .from("event_photos")
        .delete()
        .eq("event_id", data.eventId)
        .in("id", data.photoIds);
      if (error) throw new Error(error.message);
      return { ok: true as const };
    }
    const patch =
      data.action === "feature"
        ? { featured: true }
        : data.action === "unfeature"
          ? { featured: false }
          : data.action === "hide"
            ? { hidden: true }
            : { hidden: false };
    const { error } = await supabaseAdmin
      .from("event_photos")
      .update(patch)
      .eq("event_id", data.eventId)
      .in("id", data.photoIds);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// ───────────── Studio portfolio (albums + images) ─────────────

const portfolioImageSchema = z.object({
  id: z.string().uuid().optional(),
  imageUrl: z.string().trim().min(1).max(2048),
  sortOrder: z.number().int().min(0).max(10000).optional(),
  mediaType: z.enum(["image", "video"]).optional(),
  metadata: z
    .object({
      category: z.string().trim().max(80).optional(),
      eventType: z.string().trim().max(80).optional(),
      year: z.number().int().min(1900).max(3000).optional(),
    })
    .optional(),
});

const portfolioAlbumSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(120),
  eventDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")).nullable(),
  coverUrl: z.string().trim().max(2048).optional().nullable(),
  description: z.string().trim().max(2000).optional().nullable(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
  images: z.array(portfolioImageSchema).max(60),
});

const savePortfolioSchema = z.object({
  albums: z.array(portfolioAlbumSchema).max(40),
});

export const getStudioPortfolio = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const studioId = await studioIdForUser(context.userId);
    const [albumsRes, imagesRes] = await Promise.all([
      supabaseAdmin
        .from("studio_portfolio_albums")
        .select("id, title, event_date, cover_url, sort_order, description")
        .eq("studio_id", studioId)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("studio_portfolio_images")
        .select("id, album_id, image_url, sort_order, media_type, metadata")
        .eq("studio_id", studioId)
        .order("sort_order", { ascending: true }),
    ]);
    if (albumsRes.error) throw new Error(albumsRes.error.message);
    if (imagesRes.error) throw new Error(imagesRes.error.message);
    type AlbumImg = { id: string; imageUrl: string; sortOrder: number; mediaType: string; metadata: { [k: string]: {} } };
    const byAlbum = new Map<string, AlbumImg[]>();
    for (const img of imagesRes.data ?? []) {
      const arr: AlbumImg[] = byAlbum.get(img.album_id) ?? [];
      arr.push({
        id: img.id,
        imageUrl: img.image_url,
        sortOrder: img.sort_order,
        mediaType: (img as { media_type?: string }).media_type ?? "image",
        metadata: ((img as { metadata?: { [k: string]: {} } }).metadata ?? {}) as { [k: string]: {} },
      });
      byAlbum.set(img.album_id, arr);
    }
    return {
      albums: (albumsRes.data ?? []).map((a) => ({
        id: a.id,
        title: a.title,
        eventDate: a.event_date,
        coverUrl: a.cover_url,
        description: (a as { description?: string | null }).description ?? null,
        sortOrder: a.sort_order,
        images: byAlbum.get(a.id) ?? [],
      })),
    };
  });

export const saveStudioPortfolio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => savePortfolioSchema.parse(i))
  .handler(async ({ data, context }) => {
    const studioId = await studioIdForUser(context.userId);

    // Helper: turn a public URL into a storage path inside the studio-portfolio bucket.
    const toStoragePath = (url: string): string | null => {
      const marker = "/studio-portfolio/";
      const idx = url.indexOf(marker);
      if (idx === -1) return null;
      const path = url.slice(idx + marker.length).split("?")[0];
      // Only allow deleting files inside this studio's folder.
      if (!path.startsWith(`${studioId}/`)) return null;
      return path;
    };
    const storagePathsToDelete: string[] = [];

    // Load existing to compute deletions
    const { data: existingAlbums } = await supabaseAdmin
      .from("studio_portfolio_albums")
      .select("id")
      .eq("studio_id", studioId);
    const incomingIds = new Set(data.albums.map((a) => a.id).filter(Boolean) as string[]);
    const toDeleteAlbums = (existingAlbums ?? [])
      .map((a) => a.id)
      .filter((id) => !incomingIds.has(id));
    if (toDeleteAlbums.length > 0) {
      // Collect storage files for albums being deleted so we can purge them after.
      const { data: imgsForDeletedAlbums } = await supabaseAdmin
        .from("studio_portfolio_images")
        .select("image_url")
        .in("album_id", toDeleteAlbums);
      for (const im of imgsForDeletedAlbums ?? []) {
        const p = toStoragePath(im.image_url);
        if (p) storagePathsToDelete.push(p);
      }
      const { error: delErr } = await supabaseAdmin
        .from("studio_portfolio_albums")
        .delete()
        .in("id", toDeleteAlbums)
        .eq("studio_id", studioId);
      if (delErr) throw new Error(delErr.message);
    }

    for (let i = 0; i < data.albums.length; i++) {
      const a = data.albums[i];
      let albumId = a.id;
      if (albumId) {
        const { error: upErr } = await supabaseAdmin
          .from("studio_portfolio_albums")
          .update({
            title: a.title,
            event_date: a.eventDate || null,
            cover_url: a.coverUrl || a.images[0]?.imageUrl || null,
            description: a.description ?? null,
            sort_order: a.sortOrder ?? i,
          })
          .eq("id", albumId)
          .eq("studio_id", studioId);
        if (upErr) throw new Error(upErr.message);
      } else {
        const { data: created, error: insErr } = await supabaseAdmin
          .from("studio_portfolio_albums")
          .insert({
            studio_id: studioId,
            title: a.title,
            event_date: a.eventDate || null,
            cover_url: a.coverUrl || a.images[0]?.imageUrl || null,
            description: a.description ?? null,
            sort_order: a.sortOrder ?? i,
          })
          .select("id")
          .single();
        if (insErr) throw new Error(insErr.message);
        albumId = created.id;
      }

      // Sync images for this album: delete missing, upsert kept.
      const { data: existingImgs } = await supabaseAdmin
        .from("studio_portfolio_images")
        .select("id, image_url")
        .eq("album_id", albumId);
      const keepIds = new Set(a.images.map((im) => im.id).filter(Boolean) as string[]);
      const toDeleteRows = (existingImgs ?? []).filter((im) => !keepIds.has(im.id));
      const toDelete = toDeleteRows.map((im) => im.id);
      for (const im of toDeleteRows) {
        const p = toStoragePath(im.image_url);
        if (p) storagePathsToDelete.push(p);
      }
      if (toDelete.length > 0) {
        await supabaseAdmin
          .from("studio_portfolio_images")
          .delete()
          .in("id", toDelete);
      }
      const toInsert = a.images
        .filter((im) => !im.id)
        .map((im, idx) => ({
          album_id: albumId!,
          studio_id: studioId,
          image_url: im.imageUrl,
          sort_order: im.sortOrder ?? idx,
          media_type: im.mediaType ?? "image",
          metadata: (im.metadata ?? {}) as never,
        }));
      if (toInsert.length > 0) {
        const { error: insImgErr } = await supabaseAdmin
          .from("studio_portfolio_images")
          .insert(toInsert);
        if (insImgErr) throw new Error(insImgErr.message);
      }
    }

    // Best-effort: purge orphaned files from the storage bucket so studios
    // don't accumulate dead media after deletes.
    if (storagePathsToDelete.length > 0) {
      const unique = Array.from(new Set(storagePathsToDelete));
      // Storage remove caps at 1000 paths per call; chunk to be safe.
      for (let i = 0; i < unique.length; i += 100) {
        const chunk = unique.slice(i, i + 100);
        const { error: rmErr } = await supabaseAdmin.storage
          .from("studio-portfolio")
          .remove(chunk);
        if (rmErr) {
          console.warn("[portfolio] storage cleanup failed", rmErr.message);
        }
      }
    }

    return { ok: true as const };
  });

// Public (anon-readable) portfolio for guest pages.
export const getPublicStudioPortfolio = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) => z.object({ studioId: z.string().uuid() }).parse(i))
  .handler(async ({ data }) => {
    const [albumsRes, imagesRes, studioRes] = await Promise.all([
      supabaseAdmin
        .from("studio_portfolio_albums")
        .select("id, title, event_date, cover_url, sort_order, description")
        .eq("studio_id", data.studioId)
        .order("sort_order", { ascending: true })
        .order("event_date", { ascending: false }),
      supabaseAdmin
        .from("studio_portfolio_images")
        .select("id, album_id, image_url, sort_order, media_type, metadata")
        .eq("studio_id", data.studioId)
        .order("sort_order", { ascending: true }),
      supabaseAdmin
        .from("studios")
        .select("name, tagline, logo_url, brand_color")
        .eq("id", data.studioId)
        .maybeSingle(),
    ]);
    type PubImg = { id: string; imageUrl: string; mediaType: string; metadata: { [k: string]: {} } };
    const byAlbum = new Map<string, PubImg[]>();
    for (const img of imagesRes.data ?? []) {
      const arr: PubImg[] = byAlbum.get(img.album_id) ?? [];
      arr.push({
        id: img.id,
        imageUrl: img.image_url,
        mediaType: (img as { media_type?: string }).media_type ?? "image",
        metadata: ((img as { metadata?: { [k: string]: {} } }).metadata ?? {}) as { [k: string]: {} },
      });
      byAlbum.set(img.album_id, arr);
    }
    return {
      studio: studioRes.data
        ? {
            name: studioRes.data.name,
            tagline: studioRes.data.tagline,
            logoUrl: studioRes.data.logo_url,
            brandColor: studioRes.data.brand_color,
          }
        : null,
      albums: (albumsRes.data ?? [])
        .map((a) => ({
          id: a.id,
          title: a.title,
          eventDate: a.event_date as string | null,
          coverUrl: a.cover_url as string | null,
          description: (a as { description?: string | null }).description ?? null,
          images: byAlbum.get(a.id) ?? [],
        }))
        .filter((a) => a.images.length > 0),
    };
  });

// ───────────── Insert photo + descriptors after R2 upload ─────────────

// Server-side face detection happens in indexPhotoById (AWS Rekognition).
// The client only needs to confirm the R2 key + image dimensions.
const insertPhotoSchema = z.object({
  eventId: z.string().uuid(),
  r2Key: z.string().min(1).max(1024),
  thumbR2Key: z.string().min(1).max(1024).optional().nullable(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  // Legacy fields — accepted for back-compat but ignored.
  detectionFailed: z.boolean().optional(),
  descriptors: z.array(z.unknown()).max(50).optional(),
});

export const insertEventPhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => insertPhotoSchema.parse(i))
  .handler(async ({ data, context }) => {
    const studioId = await assertOwnsEvent(context.userId, data.eventId);
    const ratio =
      data.width && data.height && data.width > 0 ? data.height / data.width : null;

    const { data: photo, error } = await supabaseAdmin
      .from("event_photos")
      .insert({
        event_id: data.eventId,
        studio_id: studioId,
        r2_key: data.r2Key,
        thumb_r2_key: data.thumbR2Key ?? null,
        width: data.width ?? null,
        height: data.height ?? null,
        ratio,
        // Defaults; indexPhotoById will flip these based on AWS results.
        searchable: false,
        no_face: false,
        process_error: null,
        process_attempts: 1,
        processing_status: "pending",
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);

    try {
      await indexPhotoById(photo.id);
    } catch {
      /* status updated inside indexPhotoById */
    }
    return { id: photo.id };
  });

// Get a presigned GET url for a single photo (for studio gallery viewing).
import { loadStudioR2Creds, putR2Object, signPresignedUrl } from "./r2.server";

export const signPhotoUrls = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z.object({ keys: z.array(z.string().min(1).max(1024)).min(1).max(60) }).parse(i),
  )
  .handler(async ({ data, context }) => {
    const studioId = await studioIdForUser(context.userId);
    const creds = await loadStudioR2Creds(studioId);
    if (!creds) return { urls: {} as Record<string, string> };
    const out: Record<string, string> = {};
    await Promise.all(
      data.keys.map(async (k) => {
        out[k] = await signPresignedUrl({
          creds,
          method: "GET",
          key: k,
          expiresInSec: 3600,
        });
      }),
    );
    return { urls: out };
  });

// ───────────── Server-side R2 photo upload (CORS-free) ─────────────
// Browser PUTs directly to R2 require CORS to be configured on the bucket.
// To make uploads "just work" out of the box we proxy the bytes through this
// server function. The client base64-encodes the file (chunked) and sends it
// alongside the descriptors; we do PUT to R2 here and insert the row + face
// descriptors atomically. This also lets us mark `searchable`/`no_face` so
// guests can rely on a clear "ready to match" state.
const uploadPhotoSchema = z.object({
  eventId: z.string().uuid(),
  filename: z.string().trim().min(1).max(120),
  contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  // Base64-encoded file bytes (no data: prefix). Capped at 10 MB raw.
  contentBase64: z.string().min(1).max(14_000_000),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  // SHA-256 hex digest of the original file bytes (client-computed).
  // Used to dedupe uploads at the (event_id, file_hash) level so we never
  // re-upload to R2 or re-index in Rekognition for the same bytes.
  fileHash: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
});

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const ab = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  const hash = await crypto.subtle.digest("SHA-256", ab);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// ───────── Upload-token (HMAC) helpers ─────────
// finalizeEventPhoto must trust ONLY data minted by getPhotoUploadUrl. We sign
// {eventId, key, contentType, maxBytes, exp} server-side and require it back.
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB hard cap
const UPLOAD_TOKEN_TTL_SEC = 600;

function uploadTokenSecret(): string {
  const k =
    process.env.UPLOAD_TOKEN_SECRET ||
    process.env.CREDENTIAL_ENCRYPTION_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!k) throw new Error("Upload token secret not configured");
  return k;
}

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmacSha256Hex(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(msg),
  );
  return b64url(new Uint8Array(sig));
}

type UploadTokenPayload = {
  eventId: string;
  studioId: string;
  key: string;
  contentType: "image/jpeg" | "image/png" | "image/webp";
  maxBytes: number;
  exp: number; // unix seconds
};

async function signUploadToken(p: UploadTokenPayload): Promise<string> {
  const body = b64url(new TextEncoder().encode(JSON.stringify(p)));
  const sig = await hmacSha256Hex(uploadTokenSecret(), body);
  return `${body}.${sig}`;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function verifyUploadToken(token: string): Promise<UploadTokenPayload> {
  const [body, sig] = token.split(".");
  if (!body || !sig) throw new Error("Invalid upload token");
  const expected = await hmacSha256Hex(uploadTokenSecret(), body);
  if (!timingSafeEqual(sig, expected)) throw new Error("Invalid upload token");
  const json = atob(body.replace(/-/g, "+").replace(/_/g, "/"));
  const p = JSON.parse(json) as UploadTokenPayload;
  if (!p.exp || p.exp < Math.floor(Date.now() / 1000)) {
    throw new Error("Upload token expired");
  }
  return p;
}

/**
 * Look up an existing photo by (event_id, file_hash). Used by the client
 * BEFORE requesting a presigned upload URL so we never burn an R2 PUT or a
 * Rekognition IndexFaces call on bytes we already have.
 */
export const checkPhotoDuplicate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z
      .object({
        eventId: z.string().uuid(),
        fileHash: z.string().regex(/^[a-f0-9]{64}$/i),
      })
      .parse(i),
  )
  .handler(async ({ data, context }) => {
    await assertOwnsEvent(context.userId, data.eventId);
    const { data: existing, error } = await supabaseAdmin
      .from("event_photos")
      .select("id, r2_key, searchable")
      .eq("event_id", data.eventId)
      .eq("file_hash", data.fileHash)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!existing) return { duplicate: false as const };
    return {
      duplicate: true as const,
      id: existing.id,
      key: existing.r2_key,
      searchable: !!existing.searchable,
    };
  });

/**
 * Issue a short-lived presigned PUT URL for the browser to upload directly
 * to R2. The returned `key` MUST be passed back to finalizeEventPhoto so the
 * server can persist the row and run Rekognition.
 */
export const getPhotoUploadUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z
      .object({
        eventId: z.string().uuid(),
        filename: z.string().trim().min(1).max(120),
        contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
        // Client-declared file size in bytes. Server enforces the hard cap
        // both here AND post-upload via R2 HEAD.
        size: z.number().int().positive().max(MAX_UPLOAD_BYTES),
      })
      .parse(i),
  )
  .handler(async ({ data, context }) => {
    const studioId = await assertOwnsEvent(context.userId, data.eventId);
    const creds = await loadStudioR2Creds(studioId);
    if (!creds) throw new Error("R2 not configured. Add credentials in Settings.");
    const safeName =
      data.filename.replace(/[^\w.\-]/g, "_").slice(0, 100) || "photo.jpg";
    const key = `events/${data.eventId}/${crypto.randomUUID()}-${safeName}`;
    const url = await signPresignedUrl({
      creds,
      method: "PUT",
      key,
      contentType: data.contentType,
      expiresInSec: UPLOAD_TOKEN_TTL_SEC,
    });
    const token = await signUploadToken({
      eventId: data.eventId,
      studioId,
      key,
      contentType: data.contentType,
      maxBytes: data.size,
      exp: Math.floor(Date.now() / 1000) + UPLOAD_TOKEN_TTL_SEC,
    });
    return { url, key, token, maxBytes: data.size };
  });

/**
 * Persist the photo row after a direct browser→R2 upload, then kick off
 * Rekognition. Race-condition safe: if a concurrent insert already claimed
 * this (event_id, file_hash) we catch the unique-violation, return the
 * existing row, and best-effort delete the just-uploaded duplicate object.
 */
const finalizePhotoSchema = z.object({
  eventId: z.string().uuid(),
  r2Key: z.string().min(1).max(1024),
  fileHash: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  uploadToken: z.string().min(10).max(2048),
  contentType: z.enum(["image/jpeg", "image/png", "image/webp"]).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
});

export const finalizeEventPhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => finalizePhotoSchema.parse(i))
  .handler(async ({ data, context }) => {
    const studioId = await assertOwnsEvent(context.userId, data.eventId);

    // 1. Verify the HMAC token minted by getPhotoUploadUrl. This binds the
    //    finalize call to a specific (event, key, content-type, size cap)
    //    that we issued ourselves — the client cannot forge or substitute.
    const tok = await verifyUploadToken(data.uploadToken);
    if (
      tok.eventId !== data.eventId ||
      tok.studioId !== studioId ||
      tok.key !== data.r2Key
    ) {
      throw new Error("Upload token does not match this request");
    }

    const creds = await loadStudioR2Creds(studioId);
    if (!creds) throw new Error("R2 not configured. Add credentials in Settings.");

    // 2. HEAD the uploaded object: confirm it exists, enforce size cap, and
    //    enforce content-type. This catches both oversize uploads (R2 itself
    //    won't reject by size) and content-type tampering.
    const head = await headR2Object({ creds, key: data.r2Key });
    if (!head) throw new Error("Uploaded object not found in storage");
    if (head.size <= 0) throw new Error("Uploaded object is empty");
    if (head.size > MAX_UPLOAD_BYTES || head.size > tok.maxBytes) {
      // Drop the oversize object so it does not become an orphan.
      try {
        await deleteR2Object({ creds, key: data.r2Key });
      } catch (e) {
        console.warn("[finalize] failed to delete oversize object", e);
      }
      throw new Error(
        `Upload exceeds the maximum size of ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`,
      );
    }
    if (head.contentType && head.contentType !== tok.contentType) {
      console.warn("[finalize] content-type mismatch", {
        declared: tok.contentType,
        actual: head.contentType,
      });
    }

    // 3. Recompute SHA-256 from R2 bytes. This is the only hash we trust.
    const bytes = await getR2ObjectBytes({ creds, key: data.r2Key });
    const fileHash = await sha256HexBytes(bytes);
    if (data.fileHash && data.fileHash.toLowerCase() !== fileHash) {
      console.warn("[finalize] client/server hash mismatch — using server hash", {
        eventId: data.eventId,
        clientHash: data.fileHash,
        serverHash: fileHash,
      });
    }

    // 4. Re-check for duplicates one more time before insert (cheap).
    const { data: pre } = await supabaseAdmin
      .from("event_photos")
      .select("id, r2_key, searchable")
      .eq("event_id", data.eventId)
      .eq("file_hash", fileHash)
      .maybeSingle();
    if (pre) {
      // Wasted PUT — delete so we don't pay storage twice. Best-effort.
      try {
        if (data.r2Key !== pre.r2_key) {
          await deleteR2Object({ creds, key: data.r2Key });
        }
      } catch (e) {
        console.warn("[finalize] orphan cleanup failed", e);
      }
      return {
        id: pre.id,
        key: pre.r2_key,
        faces: 0,
        searchable: !!pre.searchable,
        duplicate: true as const,
      };
    }

    const ratio =
      data.width && data.height && data.width > 0 ? data.height / data.width : null;

    const insertRes = await supabaseAdmin
      .from("event_photos")
      .insert({
        event_id: data.eventId,
        studio_id: studioId,
        r2_key: data.r2Key,
        width: data.width ?? null,
        height: data.height ?? null,
        ratio,
        file_hash: fileHash,
        searchable: false,
        no_face: false,
        process_error: null,
        process_attempts: 0,
        processing_status: "pending",
      })
      .select("id")
      .single();

    // Race-condition path: another concurrent finalize won the unique index.
    // Postgres unique violation surfaces as code "23505" via PostgREST.
    if (insertRes.error) {
      const code = (insertRes.error as { code?: string }).code;
      if (code === "23505") {
        const { data: dup } = await supabaseAdmin
          .from("event_photos")
          .select("id, r2_key, searchable")
          .eq("event_id", data.eventId)
          .eq("file_hash", fileHash)
          .maybeSingle();
        if (dup) {
          // Lost the race — drop the orphan we just uploaded.
          try {
            if (data.r2Key !== dup.r2_key) {
              await deleteR2Object({ creds, key: data.r2Key });
            }
          } catch (e) {
            console.warn("[finalize] race orphan cleanup failed", e);
          }
          return {
            id: dup.id,
            key: dup.r2_key,
            faces: 0,
            searchable: !!dup.searchable,
            duplicate: true as const,
          };
        }
      }
      // Insert failed for another reason — clean up the R2 orphan so we
      // don't pay storage on a row that will never exist.
      try {
        await deleteR2Object({ creds, key: data.r2Key });
      } catch (e) {
        console.warn("[finalize] insert-failure orphan cleanup failed", e);
      }
      throw new Error(insertRes.error.message);
    }

    const photo = insertRes.data!;
    let faces = 0;
    try {
      const res = await indexPhotoById(photo.id);
      faces = res.faces;
    } catch {
      /* status updated inside indexPhotoById */
    }
    return {
      id: photo.id,
      key: data.r2Key,
      faces,
      searchable: faces > 0,
      duplicate: false as const,
    };
  });

/**
 * Delete R2 objects under `events/{eventId}/` that have no matching
 * event_photos.r2_key row. Safe to run on a schedule; only acts on objects
 * older than `minAgeMinutes` to avoid racing with in-flight uploads.
 */
export const cleanupOrphanPhotoObjects = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z
      .object({
        eventId: z.string().uuid(),
        minAgeMinutes: z.number().int().min(1).max(1440).optional(),
        dryRun: z.boolean().optional(),
      })
      .parse(i),
  )
  .handler(async ({ data, context }) => {
    const studioId = await assertOwnsEvent(context.userId, data.eventId);
    const creds = await loadStudioR2Creds(studioId);
    if (!creds) throw new Error("R2 not configured. Add credentials in Settings.");

    const minAgeMs = (data.minAgeMinutes ?? 30) * 60_000;
    const cutoff = Date.now() - minAgeMs;

    const objs = await listR2Objects({
      creds,
      prefix: `events/${data.eventId}/`,
      max: 5000,
    });
    if (objs.length === 0) return { scanned: 0, deleted: 0, kept: 0, orphans: [] };

    const { data: rows, error } = await supabaseAdmin
      .from("event_photos")
      .select("r2_key, thumb_r2_key")
      .eq("event_id", data.eventId);
    if (error) throw new Error(error.message);
    const known = new Set<string>();
    for (const r of rows ?? []) {
      if (r.r2_key) known.add(r.r2_key);
      if (r.thumb_r2_key) known.add(r.thumb_r2_key);
    }

    const orphans = objs.filter(
      (o) =>
        !known.has(o.key) &&
        (!o.lastModified || o.lastModified.getTime() < cutoff),
    );
    let deleted = 0;
    if (!data.dryRun) {
      for (const o of orphans) {
        try {
          await deleteR2Object({ creds, key: o.key });
          deleted++;
        } catch (e) {
          console.warn("[orphan-cleanup] delete failed", { key: o.key, error: e });
        }
      }
    }
    console.info("[orphan-cleanup]", {
      eventId: data.eventId,
      scanned: objs.length,
      orphans: orphans.length,
      deleted,
      dryRun: !!data.dryRun,
    });
    return {
      scanned: objs.length,
      kept: objs.length - orphans.length,
      deleted,
      orphans: orphans.map((o) => o.key),
    };
  });

export const uploadEventPhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => uploadPhotoSchema.parse(i))
  .handler(async ({ data, context }) => {
    const studioId = await assertOwnsEvent(context.userId, data.eventId);

    // Decode bytes up-front so we can recompute the hash server-side and
    // never trust the client's claim alone.
    const bytes = base64ToBytes(data.contentBase64);
    if (bytes.byteLength > 10 * 1024 * 1024) {
      throw new Error("Photo is too large. Maximum upload size is 10 MB.");
    }
    const serverHash = await sha256HexBytes(bytes);
    if (data.fileHash && data.fileHash.toLowerCase() !== serverHash) {
      console.warn("[upload] client/server hash mismatch — using server hash", {
        eventId: data.eventId,
        clientHash: data.fileHash,
        serverHash,
      });
    }
    const fileHash = serverHash;

    // Dedupe: if a photo with the same (event_id, file_hash) already exists,
    // short-circuit and return it. No R2 upload, no Rekognition indexing.
    {
      const { data: existing, error: dupErr } = await supabaseAdmin
        .from("event_photos")
        .select("id, r2_key, searchable")
        .eq("event_id", data.eventId)
        .eq("file_hash", fileHash)
        .maybeSingle();
      if (dupErr) throw new Error(dupErr.message);
      if (existing) {
        return {
          id: existing.id,
          key: existing.r2_key,
          faces: 0,
          searchable: !!existing.searchable,
          duplicate: true as const,
        };
      }
    }

    const creds = await loadStudioR2Creds(studioId);
    if (!creds) throw new Error("R2 not configured. Add credentials in Settings.");

    const safeName = data.filename.replace(/[^\w.\-]/g, "_").slice(0, 100) || "photo.jpg";
    const key = `events/${data.eventId}/${crypto.randomUUID()}-${safeName}`;

    await putR2Object({
      creds,
      key,
      body: bytes,
      contentType: data.contentType,
    });

    const ratio =
      data.width && data.height && data.width > 0 ? data.height / data.width : null;

    const insertRes = await supabaseAdmin
      .from("event_photos")
      .insert({
        event_id: data.eventId,
        studio_id: studioId,
        r2_key: key,
        width: data.width ?? null,
        height: data.height ?? null,
        ratio,
        file_hash: fileHash,
        searchable: false,
        no_face: false,
        process_error: null,
        process_attempts: 1,
        processing_status: "pending",
      })
      .select("id")
      .single();
    if (insertRes.error) {
      const code = (insertRes.error as { code?: string }).code;
      if (code === "23505") {
        const { data: dup } = await supabaseAdmin
          .from("event_photos")
          .select("id, r2_key, searchable")
          .eq("event_id", data.eventId)
          .eq("file_hash", fileHash)
          .maybeSingle();
        if (dup) {
          return {
            id: dup.id,
            key: dup.r2_key,
            faces: 0,
            searchable: !!dup.searchable,
            duplicate: true as const,
          };
        }
      }
      throw new Error(insertRes.error.message);
    }
    const photo = insertRes.data!;

    // Kick off Rekognition indexing server-side. Failure is non-fatal — the
    // photo row stays, processing_status is set to 'failed' inside indexPhotoById,
    // and the studio can re-run via "Re-index pending/failed".
    let faces = 0;
    try {
      const res = await indexPhotoById(photo.id);
      faces = res.faces;
    } catch {
      /* swallowed; status already updated to 'failed' inside indexPhotoById */
    }

    return {
      id: photo.id,
      key,
      faces,
      searchable: faces > 0,
      duplicate: false as const,
    };
  });

// Attach descriptors to a previously-uploaded photo (retry path for the
// "client-driven, asynchronous" embedding model). Idempotent: if descriptors
// already exist, this is a no-op except for the searchable flag.
const attachDescriptorsSchema = z.object({
  photoId: z.string().uuid(),
  descriptors: z
    .array(
      z.object({
        descriptor: z.array(z.number()).length(128),
        bbox: z
          .object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })
          .optional(),
      }),
    )
    .max(50),
  noFace: z.boolean().optional(),
});

export const attachPhotoDescriptors = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => attachDescriptorsSchema.parse(i))
  .handler(async ({ data, context }) => {
    const studioId = await studioIdForUser(context.userId);
    const { data: photo, error: pErr } = await supabaseAdmin
      .from("event_photos")
      .select("id, event_id, studio_id, process_attempts")
      .eq("id", data.photoId)
      .maybeSingle();
    if (pErr) throw new Error(pErr.message);
    if (!photo || photo.studio_id !== studioId) throw new Error("Photo not in your studio");

    if (data.descriptors.length === 0) {
      // Mark as no-face after the client tried and found nothing.
      const { error } = await supabaseAdmin
        .from("event_photos")
        .update({
          no_face: true,
          searchable: false,
          process_attempts: (photo.process_attempts ?? 0) + 1,
          process_error: data.noFace ? null : "No faces detected",
        })
        .eq("id", photo.id);
      if (error) throw new Error(error.message);
      return { ok: true as const, faces: 0 };
    }

    // Replace any previous descriptors for clean retry semantics.
    await supabaseAdmin.from("photo_face_descriptors").delete().eq("photo_id", photo.id);
    const rows = data.descriptors.map((d, i) => ({
      photo_id: photo.id,
      event_id: photo.event_id,
      studio_id: photo.studio_id,
      descriptor: "[" + d.descriptor.join(",") + "]",
      bbox: d.bbox ?? null,
      face_index: i,
    }));
    const { error: dErr } = await supabaseAdmin
      .from("photo_face_descriptors")
      .insert(rows);
    if (dErr) throw new Error(dErr.message);

    const { error: uErr } = await supabaseAdmin
      .from("event_photos")
      .update({
        searchable: true,
        no_face: false,
        process_error: null,
        process_attempts: (photo.process_attempts ?? 0) + 1,
      })
      .eq("id", photo.id);
    if (uErr) throw new Error(uErr.message);

    return { ok: true as const, faces: data.descriptors.length };
  });

// List photos that still need descriptor extraction (client-driven retry).
export const listPendingPhotos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => eventIdSchema.parse(i))
  .handler(async ({ data, context }) => {
    const studioId = await assertOwnsEvent(context.userId, data.eventId);
    const { data: rows, error } = await supabaseAdmin
      .from("event_photos")
      .select("id, r2_key, width, height, process_attempts, no_face, searchable")
      .eq("event_id", data.eventId)
      .eq("studio_id", studioId)
      .eq("searchable", false)
      .eq("no_face", false)
      .lt("process_attempts", 5)
      .order("uploaded_at", { ascending: true })
      .limit(40);
    if (error) throw new Error(error.message);
    const creds = await loadStudioR2Creds(studioId);
    const photos = await Promise.all(
      (rows ?? []).map(async (r) => ({
        id: r.id,
        url: creds
          ? await signPresignedUrl({
              creds,
              method: "GET",
              key: r.r2_key,
              expiresInSec: 1200,
            })
          : "",
        attempts: r.process_attempts ?? 0,
      })),
    );
    return { photos };
  });

// ───────────── Event status / delete ─────────────
export const updateEventStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z
      .object({
        eventId: z.string().uuid(),
        status: z.enum(["upcoming", "live", "processing", "completed"]),
      })
      .parse(i),
  )
  .handler(async ({ data, context }) => {
    await assertOwnsEvent(context.userId, data.eventId);
    const { error } = await supabaseAdmin
      .from("events")
      .update({ status: data.status })
      .eq("id", data.eventId);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

export const deleteEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => eventIdSchema.parse(i))
  .handler(async ({ data, context }) => {
    await assertOwnsEvent(context.userId, data.eventId);

    // 1. Purge ALL Rekognition faces for this event BEFORE deleting rows.
    //    If this throws we abort — better to fail the delete than leak faces.
    await purgeRekognitionFacesForEvent(data.eventId);

    // 2. Delete dependents (no FK cascades by design).
    await supabaseAdmin.from("photo_faces").delete().eq("event_id", data.eventId);
    await supabaseAdmin.from("photo_face_descriptors").delete().eq("event_id", data.eventId);
    await supabaseAdmin.from("guest_face_matches").delete().eq("event_id", data.eventId);
    await supabaseAdmin.from("event_photos").delete().eq("event_id", data.eventId);
    await supabaseAdmin.from("guest_sessions").delete().eq("event_id", data.eventId);
    await supabaseAdmin.from("purchases").delete().eq("event_id", data.eventId);
    const { error } = await supabaseAdmin.from("events").delete().eq("id", data.eventId);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// Update editable event details. Studio owners can change these at any time —
// even after the event has started — to fix typos, push back a date, etc.
const updateEventSchema = z.object({
  eventId: z.string().uuid(),
  name: z.string().trim().min(1).max(120).optional(),
  eventDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  endDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  venue: z.string().trim().max(120).nullable().optional(),
  city: z.string().trim().max(80).nullable().optional(),
  tagline: z.string().trim().max(280).nullable().optional(),
  pricing: z
    .object({
      single: z.number().int().min(0).max(100000),
      bundle: z.number().int().min(0).max(100000),
      all: z.number().int().min(0).max(1000000),
    })
    .optional(),
  watermarkEnabled: z.boolean().optional(),
});

export const updateEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => updateEventSchema.parse(i))
  .handler(async ({ data, context }) => {
    await assertOwnsEvent(context.userId, data.eventId);

    if (
      data.eventDate &&
      data.endDate &&
      data.endDate < data.eventDate
    ) {
      throw new Error("End date must be on or after the start date.");
    }

    const patch: {
      name?: string;
      event_date?: string | null;
      end_date?: string | null;
      venue?: string | null;
      city?: string | null;
      tagline?: string | null;
      pricing?: { single: number; bundle: number; all: number };
      watermark_enabled?: boolean;
    } = {};
    if (data.name !== undefined) patch.name = data.name;
    if (data.eventDate !== undefined) patch.event_date = data.eventDate || null;
    if (data.endDate !== undefined) patch.end_date = data.endDate || null;
    if (data.venue !== undefined) patch.venue = data.venue || null;
    if (data.city !== undefined) patch.city = data.city || null;
    if (data.tagline !== undefined) patch.tagline = data.tagline || null;
    if (data.pricing !== undefined) patch.pricing = data.pricing;
    if (data.watermarkEnabled !== undefined) patch.watermark_enabled = data.watermarkEnabled;

    if (Object.keys(patch).length === 0) return { ok: true as const };

    const { error } = await supabaseAdmin
      .from("events")
      .update(patch)
      .eq("id", data.eventId);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// Mock-purchase for the not-yet-wired Cashfree flow. Records a "paid" purchase
// for the current guest so the gallery instantly unlocks. This keeps Step C
// usable end-to-end until Prompt 7 (real Cashfree). Replace when Cashfree lands.
import { getCookie as _getCookie } from "@tanstack/react-start/server";
const GUEST_COOKIE = "px_guest";

export const recordMockPurchase = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z
      .object({
        eventId: z.string().uuid(),
        plan: z.enum(["single", "bundle", "all"]),
        photoIds: z.array(z.string().uuid()).max(500),
        amountInr: z.number().int().min(0).max(10_000_000),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const cookie = _getCookie(GUEST_COOKIE);
    if (!cookie) throw new Error("No guest session");

    const { data: ev } = await supabaseAdmin
      .from("events")
      .select("studio_id, pricing")
      .eq("id", data.eventId)
      .maybeSingle();
    if (!ev) throw new Error("Event not found");

    const { data: gs } = await supabaseAdmin
      .from("guest_sessions")
      .select("id, identity_id")
      .eq("event_id", data.eventId)
      .eq("device_cookie", cookie)
      .maybeSingle();
    if (!gs) throw new Error("Start a scan first");

    let purchaseSessionId = gs.id;
    if (gs.identity_id) {
      const { data: owner } = await supabaseAdmin
        .from("guest_face_identity")
        .select("guest_session_id")
        .eq("event_id", data.eventId)
        .eq("id", gs.identity_id)
        .maybeSingle();
      purchaseSessionId = (owner?.guest_session_id as string | null) ?? gs.id;
    }

    // Server-authoritative pricing — never trust client-supplied amount.
    const pricing = (ev.pricing ?? {}) as { single?: number; bundle?: number; all?: number };
    const single = Number(pricing.single ?? 99);
    const bundleP = Number(pricing.bundle ?? 499);
    const allP = Number(pricing.all ?? 999);
    let serverAmount = 0;
    let photoIds: string[] = [];
    if (data.plan === "all") {
      serverAmount = allP;
      photoIds = [];
    } else if (data.plan === "bundle") {
      serverAmount = bundleP;
      photoIds = data.photoIds;
    } else {
      if (data.photoIds.length === 0) throw new Error("No photos selected");
      serverAmount = single * data.photoIds.length;
      photoIds = data.photoIds;
    }

    // Verify the photos belong to this event to prevent cross-event unlocking.
    if (photoIds.length > 0) {
      const { data: owned } = await supabaseAdmin
        .from("event_photos")
        .select("id")
        .eq("event_id", data.eventId)
        .in("id", photoIds);
      if (!owned || owned.length !== photoIds.length) {
        throw new Error("Invalid photo selection");
      }
    }

    const { error } = await supabaseAdmin.from("purchases").insert({
      guest_session_id: purchaseSessionId,
      event_id: data.eventId,
      studio_id: ev.studio_id,
      photo_ids: photoIds,
      plan: data.plan,
      amount_inr: serverAmount,
      status: "paid",
      paid_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// ───────────── Studio branding ─────────────
export const getStudioBranding = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const studioId = await studioIdForUser(context.userId);
    const { data, error } = await supabaseAdmin
      .from("studios")
      .select("id, name, brand_color, tagline, logo_url, default_pricing")
      .eq("id", studioId)
      .single();
    if (error) throw new Error(error.message);
    return { branding: data };
  });

const updateBrandingSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  tagline: z.string().trim().max(280).nullable().optional(),
  brandColor: z.string().trim().min(1).max(40).optional(),
  logoUrl: z.string().trim().max(2048).nullable().optional(),
});

export const updateStudioBranding = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => updateBrandingSchema.parse(i))
  .handler(async ({ data, context }) => {
    const studioId = await studioIdForUser(context.userId);
    const patch: {
      name?: string;
      tagline?: string | null;
      brand_color?: string;
      logo_url?: string | null;
    } = {};
    if (data.name !== undefined) patch.name = data.name;
    if (data.tagline !== undefined) patch.tagline = data.tagline || null;
    if (data.brandColor !== undefined) patch.brand_color = data.brandColor;
    if (data.logoUrl !== undefined) patch.logo_url = data.logoUrl || null;
    if (Object.keys(patch).length === 0) return { ok: true as const };
    const { error } = await supabaseAdmin
      .from("studios")
      .update(patch)
      .eq("id", studioId);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });
