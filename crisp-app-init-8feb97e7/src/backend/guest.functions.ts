// Guest server functions for face matching and gallery flow.
// Guests are anonymous — identified by an httpOnly device_cookie.
// Face matching uses pgvector cosine similarity against photo_face_descriptors.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { setCookie, getCookie } from "@tanstack/react-start/server";
import { supabaseAdmin } from "./supabase-admin.server";
import { loadStudioR2Creds, signPresignedUrl } from "./r2.server";
import { getEventStatus } from "@/lib/studio-events";

const COOKIE_NAME = "px_guest";

function deviceCookieFor(eventId: string): string {
  const existing = getCookie(COOKIE_NAME);
  if (existing) return existing;
  const fresh = crypto.randomUUID() + "." + Date.now().toString(36);
  setCookie(COOKIE_NAME, fresh, {
    httpOnly: true,
    sameSite: "lax",
    secure: true,
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return fresh;
}

async function assertEventIsLive(eventId: string) {
  const { data: event, error } = await supabaseAdmin
    .from("events")
    .select("status, event_date, end_date, starts_at, ends_at")
    .eq("id", eventId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!event) throw new Error("Event not found");

  const lifecycle = getEventStatus({
    status: event.status,
    starts_at: event.starts_at,
    ends_at: event.ends_at,
    event_date: event.event_date,
    end_date: event.end_date,
  });

  if (lifecycle === "upcoming") {
    throw new Error(
      "This event hasn't started yet. Please come back when the event is live to find your photos.",
    );
  }

  if (lifecycle === "expired") {
    throw new Error("This event has expired. Photo search and guest access are closed.");
  }

  return { lifecycle };
}

// ───────────────── Public event meta (anon-readable) ─────────────────

export const getPublicEvent = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z.object({ eventId: z.string().uuid() }).parse(i),
  )
  .handler(async ({ data }) => {
    const { data: event, error } = await supabaseAdmin
      .from("events")
      .select(
        "id, name, status, event_date, end_date, starts_at, ends_at, venue, city, cover_url, tagline, pricing, studio_id, monetization_mode, contest_pool_percent, contest_ends_at, prize_title, prize_image_url, contest_frozen, watermark_enabled",
      )
      .eq("id", data.eventId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!event) throw new Error("Event not found");

    const { data: studio } = await supabaseAdmin
      .from("studios")
      .select("name, brand_color, logo_url")
      .eq("id", event.studio_id)
      .maybeSingle();

    const { count: photoCount } = await supabaseAdmin
      .from("event_photos")
      .select("id", { count: "exact", head: true })
      .eq("event_id", data.eventId)
      .eq("hidden", false);

    const startsAt = (event as { starts_at?: string | null }).starts_at ?? null;
    const endsAt = (event as { ends_at?: string | null }).ends_at ?? null;
    const lifecycle = getEventStatus({
      status: event.status,
      starts_at: startsAt,
      ends_at: endsAt,
      event_date: event.event_date,
      end_date: event.end_date,
    });
    const isUpcoming = lifecycle === "upcoming";
    const hasEnded = lifecycle === "expired";

    return {
      event: {
        id: event.id,
        name: event.name,
        status: event.status,
        date: event.event_date,
        endDate: event.end_date as string | null,
        startsAt,
        endsAt,
        isUpcoming,
        hasEnded,
        lifecycle,
        venue: event.venue,
        city: event.city,
        coverUrl: event.cover_url,
        tagline: event.tagline,
        pricing: event.pricing as { single: number; bundle: number; all: number },
        monetizationMode: event.monetization_mode as "pay_per_image" | "social_contest" | "free",
        contestPoolPercent: event.contest_pool_percent as number,
        contestEndsAt: event.contest_ends_at as string | null,
        prizeTitle: event.prize_title as string | null,
        prizeImageUrl: event.prize_image_url as string | null,
        contestFrozen: event.contest_frozen as boolean,
        watermarkEnabled: (event as { watermark_enabled?: boolean }).watermark_enabled ?? true,
      },
      studio: {
        id: event.studio_id as string,
        name: studio?.name ?? "Studio",
        brandColor: studio?.brand_color ?? "#7C3AED",
        logoUrl: studio?.logo_url ?? null,
      },
      photoCount: photoCount ?? 0,
    };
  });

// ───────────────── Guest session bootstrap / re-entry ─────────────────

export const ensureGuestSession = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z
      .object({
        eventId: z.string().uuid(),
        displayName: z.string().trim().min(1).max(60).optional(),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    await assertEventIsLive(data.eventId);

    let cookie = deviceCookieFor(data.eventId);

    // Existing session for this device + event?
    const { data: existing } = await supabaseAdmin
      .from("guest_sessions")
      .select("id, display_name, selfie_descriptor, identity_id")
      .eq("event_id", data.eventId)
      .eq("device_cookie", cookie)
      .maybeSingle();

    if (existing) {
      if ((existing.selfie_descriptor || existing.identity_id) && data.displayName) {
        cookie = crypto.randomUUID() + "." + Date.now().toString(36);
        setCookie(COOKIE_NAME, cookie, {
          httpOnly: true,
          sameSite: "lax",
          secure: true,
          path: "/",
          maxAge: 60 * 60 * 24 * 365,
        });
        const { data: row, error } = await supabaseAdmin
          .from("guest_sessions")
          .insert({
            event_id: data.eventId,
            device_cookie: cookie,
            display_name: data.displayName,
          })
          .select("id, display_name")
          .single();
        if (error) throw new Error(error.message);
        return { sessionId: row.id, displayName: row.display_name, hasScanned: false };
      }
      await supabaseAdmin
        .from("guest_sessions")
        .update({
          last_seen_at: new Date().toISOString(),
          display_name: data.displayName ?? existing.display_name,
        })
        .eq("id", existing.id);
      return {
        sessionId: existing.id,
        displayName: data.displayName ?? existing.display_name,
        hasScanned: !!existing.selfie_descriptor,
      };
    }

    const { data: row, error } = await supabaseAdmin
      .from("guest_sessions")
      .insert({
        event_id: data.eventId,
        device_cookie: cookie,
        display_name: data.displayName ?? null,
      })
      .select("id, display_name")
      .single();
    if (error) throw new Error(error.message);
    return { sessionId: row.id, displayName: row.display_name, hasScanned: false };
  });

export const getCurrentGuest = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z.object({ eventId: z.string().uuid() }).parse(i),
  )
  .handler(async ({ data }) => {
    await assertEventIsLive(data.eventId);
    const cookie = getCookie(COOKIE_NAME);
    if (!cookie) return { session: null as null };
    const { data: row } = await supabaseAdmin
      .from("guest_sessions")
      .select("id, display_name, selfie_descriptor, identity_id, created_at")
      .eq("event_id", data.eventId)
      .eq("device_cookie", cookie)
      .maybeSingle();
    if (!row) return { session: null as null };
    let identityStoredName: string | null = null;
    let identityOwnerSessionId: string | null = null;
    if (row.identity_id) {
      const { data: ident } = await supabaseAdmin
        .from("guest_face_identity")
        .select("guest_session_id")
        .eq("event_id", data.eventId)
        .eq("id", row.identity_id)
        .maybeSingle();
      identityOwnerSessionId = (ident?.guest_session_id as string | null) ?? null;
      if (identityOwnerSessionId) {
        const { data: owner } = await supabaseAdmin
          .from("guest_sessions")
          .select("display_name")
          .eq("id", identityOwnerSessionId)
          .maybeSingle();
        identityStoredName = (owner?.display_name as string | null) ?? null;
      }
    }
    return {
      session: {
        id: row.id,
        displayName: row.display_name,
        identityId: row.identity_id,
        identityStoredName,
        identityOwnerSessionId,
        hasScanned: !!row.selfie_descriptor,
        createdAt: row.created_at,
      },
    };
  });

// ───────────────── Submit face descriptor + match ─────────────────

const matchSchema = z.object({
  eventId: z.string().uuid(),
  descriptor: z.array(z.number()).length(128),
  threshold: z.number().min(0).max(1).optional(),
});

export const submitFaceAndMatch = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) => matchSchema.parse(i))
  .handler(async ({ data }) => {
    const cookie = deviceCookieFor(data.eventId);

    // Get or create session for this device
    let sessionId: string;
    const { data: existing } = await supabaseAdmin
      .from("guest_sessions")
      .select("id")
      .eq("event_id", data.eventId)
      .eq("device_cookie", cookie)
      .maybeSingle();
    if (existing) {
      sessionId = existing.id;
    } else {
      const { data: row, error } = await supabaseAdmin
        .from("guest_sessions")
        .insert({ event_id: data.eventId, device_cookie: cookie })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      sessionId = row.id;
    }

    const vectorLiteral = "[" + data.descriptor.join(",") + "]";
    const threshold = data.threshold ?? 0.62; // cosine SIMILARITY threshold

    // Save selfie descriptor on session for future re-matches.
    await supabaseAdmin
      .from("guest_sessions")
      .update({ selfie_descriptor: vectorLiteral, last_seen_at: new Date().toISOString() })
      .eq("id", sessionId);

    // Run cosine-similarity match using pgvector. We use a parameterized RPC
    // for safety, but no RPC exists yet — use raw select via PostgREST.
    // We cast the literal as ::vector.
    const { data: matches, error } = await supabaseAdmin
      .rpc("match_event_faces", {
        _event_id: data.eventId,
        _descriptor: vectorLiteral,
        _threshold: threshold,
      });
    if (error) throw new Error(error.message);

    // Persist matches (skip duplicates).
    const matchRows = (matches ?? []).map((m: { photo_id: string; similarity: number }) => ({
      guest_session_id: sessionId,
      event_id: data.eventId,
      photo_id: m.photo_id,
      similarity: m.similarity,
    }));
    if (matchRows.length > 0) {
      // delete existing matches for this guest first to keep latest set fresh
      await supabaseAdmin
        .from("guest_face_matches")
        .delete()
        .eq("guest_session_id", sessionId)
        .eq("event_id", data.eventId);
      await supabaseAdmin.from("guest_face_matches").insert(matchRows);
    }

    return { sessionId, matchCount: matchRows.length };
  });

// Multi-angle enrollment: accept several descriptors captured from different
// angles (front, left, right, ...) and match using the multi-descriptor RPC.
// We persist the *first* descriptor on the session for re-entry (kept compatible
// with the single-vector column).
const matchManySchema = z.object({
  eventId: z.string().uuid(),
  descriptors: z.array(z.array(z.number()).length(128)).min(1).max(8),
  threshold: z.number().min(0).max(1).optional(),
});

export const submitFacesAndMatch = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) => matchManySchema.parse(i))
  .handler(async ({ data }) => {
    const cookie = deviceCookieFor(data.eventId);

    let sessionId: string;
    const { data: existing } = await supabaseAdmin
      .from("guest_sessions")
      .select("id")
      .eq("event_id", data.eventId)
      .eq("device_cookie", cookie)
      .maybeSingle();
    if (existing) {
      sessionId = existing.id;
    } else {
      const { data: row, error } = await supabaseAdmin
        .from("guest_sessions")
        .insert({ event_id: data.eventId, device_cookie: cookie })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      sessionId = row.id;
    }

    const literals = data.descriptors.map((d) => "[" + d.join(",") + "]");
    const threshold = data.threshold ?? 0.62;

    await supabaseAdmin
      .from("guest_sessions")
      .update({
        selfie_descriptor: literals[0],
        last_seen_at: new Date().toISOString(),
      })
      .eq("id", sessionId);

    const { data: matches, error } = await supabaseAdmin.rpc(
      "match_event_faces_multi",
      {
        _event_id: data.eventId,
        _descriptors: literals,
        _threshold: threshold,
      },
    );
    if (error) throw new Error(error.message);

    const matchRows = (matches ?? []).map(
      (m: { photo_id: string; similarity: number }) => ({
        guest_session_id: sessionId,
        event_id: data.eventId,
        photo_id: m.photo_id,
        similarity: m.similarity,
      }),
    );
    if (matchRows.length > 0) {
      await supabaseAdmin
        .from("guest_face_matches")
        .delete()
        .eq("guest_session_id", sessionId)
        .eq("event_id", data.eventId);
      await supabaseAdmin.from("guest_face_matches").insert(matchRows);
    }

    return { sessionId, matchCount: matchRows.length, anglesUsed: literals.length };
  });

// ───────────────── Fetch matched photos with signed URLs ─────────────────

export const getGuestGallery = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z.object({ eventId: z.string().uuid() }).parse(i),
  )
  .handler(async ({ data }) => {
    const cookie = getCookie(COOKIE_NAME);
    if (!cookie) return { photos: [], purchases: { all: false, photoIds: [] as string[] } };

    const { data: session } = await supabaseAdmin
      .from("guest_sessions")
      .select("id, identity_id")
      .eq("event_id", data.eventId)
      .eq("device_cookie", cookie)
      .maybeSingle();
    if (!session) return { photos: [], purchases: { all: false, photoIds: [] as string[] } };

    // Union all session ids that share this identity (so the same person on
    // any device sees the same gallery + purchases). Falls back to the
    // current device's session id when no identity is linked.
    let sessionIds: string[] = [session.id];
    if (session.identity_id) {
      const { data: siblings } = await supabaseAdmin
        .from("guest_sessions")
        .select("id")
        .eq("event_id", data.eventId)
        .eq("identity_id", session.identity_id);
      if (siblings && siblings.length > 0) {
        sessionIds = Array.from(new Set([session.id, ...siblings.map((s) => s.id)]));
      }
    }

    const { data: matches, error } = await supabaseAdmin
      .from("guest_face_matches")
      .select(
        "similarity, photo_id, event_photos!inner(id, r2_key, thumb_r2_key, width, height, ratio, hidden, studio_id)",
      )
      .in("guest_session_id", sessionIds)
      .eq("event_id", data.eventId)
      .order("similarity", { ascending: false });
    if (error) throw new Error(error.message);

    // Dedupe by photo_id (a photo could match against multiple sibling sessions).
    const seen = new Set<string>();
    const visible = (matches ?? []).filter(
      (m: { photo_id: string; event_photos: { hidden: boolean } }) => {
        if (m.event_photos.hidden) return false;
        if (seen.has(m.photo_id)) return false;
        seen.add(m.photo_id);
        return true;
      },
    );
    if (visible.length === 0) {
      return { photos: [], purchases: { all: false, photoIds: [] as string[] } };
    }

    // Sign URLs in batch using studio_id of first photo (all from same studio).
    const studioId = (visible[0] as { event_photos: { studio_id: string } }).event_photos.studio_id;
    const creds = await loadStudioR2Creds(studioId);

    const photos = await Promise.all(
      visible.map(async (m) => {
        const ep = (m as { event_photos: { id: string; r2_key: string; thumb_r2_key: string | null; width: number | null; height: number | null; ratio: number | null } }).event_photos;
        const url = creds
          ? await signPresignedUrl({ creds, method: "GET", key: ep.r2_key, expiresInSec: 3600 })
          : "";
        const thumbUrl = creds && ep.thumb_r2_key
          ? await signPresignedUrl({ creds, method: "GET", key: ep.thumb_r2_key, expiresInSec: 3600 })
          : url;
        return {
          id: ep.id,
          url,
          thumbUrl,
          ratio: ep.ratio ?? 1,
          width: ep.width,
          height: ep.height,
          similarity: (m as { similarity: number }).similarity,
        };
      }),
    );

    // Aggregate purchases across all sessions sharing this identity.
    const { data: purchases } = await supabaseAdmin
      .from("purchases")
      .select("photo_ids, plan, status")
      .in("guest_session_id", sessionIds)
      .eq("event_id", data.eventId)
      .eq("status", "paid");

    let all = false;
    const photoIds = new Set<string>();
    for (const p of purchases ?? []) {
      if (p.plan === "all") all = true;
      for (const pid of (p.photo_ids ?? []) as string[]) photoIds.add(pid);
    }

    return {
      photos,
      purchases: { all, photoIds: Array.from(photoIds) },
    };
  });

export const clearGuestSession = createServerFn({ method: "POST" })
  .handler(async () => {
    const fresh = crypto.randomUUID() + "." + Date.now().toString(36);
    setCookie(COOKIE_NAME, fresh, {
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    return { ok: true as const };
  });

// "Not me?" — unlink THIS device from any restored identity without touching
// other devices, the identity row, or its enrolled face. The device keeps its
// session row but loses identity-shared visibility; matches for this device
// are cleared so the next scan starts fresh.
export const disownIdentity = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z.object({ eventId: z.string().uuid() }).parse(i),
  )
  .handler(async ({ data }) => {
    const cookie = getCookie(COOKIE_NAME);
    if (!cookie) return { ok: true as const };
    const { data: session } = await supabaseAdmin
      .from("guest_sessions")
      .select("id")
      .eq("event_id", data.eventId)
      .eq("device_cookie", cookie)
      .maybeSingle();
    if (!session) return { ok: true as const };
    await supabaseAdmin
      .from("guest_sessions")
      .update({ identity_id: null, selfie_descriptor: null })
      .eq("id", session.id);
    await supabaseAdmin
      .from("guest_face_matches")
      .delete()
      .eq("guest_session_id", session.id)
      .eq("event_id", data.eventId);
    return { ok: true as const };
  });

// Update the guest's display name. Three modes:
//   • scope: "device"  → only this device's session (default behavior)
//   • scope: "all"     → every session sharing this identity_id (this event)
// Identity (face link) is never touched here — name is purely user-controlled.
export const updateIdentityName = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z
      .object({
        eventId: z.string().uuid(),
        name: z.string().trim().min(1).max(60),
        scope: z.enum(["device", "all"]).default("device"),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const cookie = getCookie(COOKIE_NAME);
    if (!cookie) throw new Error("No session");

    const { data: session } = await supabaseAdmin
      .from("guest_sessions")
      .select("id, identity_id")
      .eq("event_id", data.eventId)
      .eq("device_cookie", cookie)
      .maybeSingle();
    if (!session) throw new Error("No session");

    if (data.scope === "all" && session.identity_id) {
      const { data: updated, error } = await supabaseAdmin
        .from("guest_sessions")
        .update({ display_name: data.name })
        .eq("event_id", data.eventId)
        .eq("identity_id", session.identity_id)
        .select("id");
      if (error) throw new Error(error.message);
      return { ok: true as const, updatedCount: updated?.length ?? 0 };
    }

    // Device scope (or no identity linked yet): just this session.
    const { error } = await supabaseAdmin
      .from("guest_sessions")
      .update({ display_name: data.name })
      .eq("id", session.id);
    if (error) throw new Error(error.message);
    return { ok: true as const, updatedCount: 1 };
  });
