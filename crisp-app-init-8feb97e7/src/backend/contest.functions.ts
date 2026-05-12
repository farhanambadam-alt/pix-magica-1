// Server functions for the social leaderboard contest.
// Guest-side calls are anonymous (httpOnly device cookie).
// Studio-side calls require auth.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getCookie } from "@tanstack/react-start/server";
import { supabaseAdmin } from "./supabase-admin.server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { loadStudioR2Creds, signPresignedUrl } from "./r2.server";

const COOKIE_NAME = "px_guest";

async function resolveIdentitySessionIds(
  eventId: string,
  sessionId: string,
): Promise<string[]> {
  const { data: cur } = await supabaseAdmin
    .from("guest_sessions")
    .select("identity_id")
    .eq("id", sessionId)
    .maybeSingle();
  if (!cur?.identity_id) return [sessionId];
  const { data: sibs } = await supabaseAdmin
    .from("guest_sessions")
    .select("id")
    .eq("event_id", eventId)
    .eq("identity_id", cur.identity_id);
  const ids = new Set<string>([sessionId]);
  for (const s of sibs ?? []) ids.add(s.id);
  return Array.from(ids);
}

async function requireGuest(
  eventId: string,
): Promise<{ sessionId: string; sessionIds: string[] }> {
  const cookie = getCookie(COOKIE_NAME);
  if (!cookie) throw new Error("No guest session — please scan first");
  const { data: gs } = await supabaseAdmin
    .from("guest_sessions")
    .select("id")
    .eq("event_id", eventId)
    .eq("device_cookie", cookie)
    .maybeSingle();
  if (!gs) throw new Error("No guest session — please scan first");
  const sessionIds = await resolveIdentitySessionIds(eventId, gs.id);
  return { sessionId: gs.id, sessionIds };
}

async function resolveCurrentSessionIds(
  eventId: string,
): Promise<{ sessionId: string | null; sessionIds: string[] }> {
  const cookie = getCookie(COOKIE_NAME);
  if (!cookie) return { sessionId: null, sessionIds: [] };
  const { data: gs } = await supabaseAdmin
    .from("guest_sessions")
    .select("id")
    .eq("event_id", eventId)
    .eq("device_cookie", cookie)
    .maybeSingle();
  if (!gs) return { sessionId: null, sessionIds: [] };
  const sessionIds = await resolveIdentitySessionIds(eventId, gs.id);
  return { sessionId: gs.id, sessionIds };
}

async function loadEventIdentityGroups(eventId: string): Promise<{
  groupKeyBySessionId: Map<string, string>;
  sessionIdsByGroupKey: Map<string, string[]>;
}> {
  const { data: sessions } = await supabaseAdmin
    .from("guest_sessions")
    .select("id, identity_id")
    .eq("event_id", eventId);
  const groupKeyBySessionId = new Map<string, string>();
  const sessionIdsByGroupKey = new Map<string, string[]>();
  for (const s of sessions ?? []) {
    const groupKey = (s.identity_id as string | null) ?? s.id;
    groupKeyBySessionId.set(s.id, groupKey);
    const ids = sessionIdsByGroupKey.get(groupKey) ?? [];
    ids.push(s.id);
    sessionIdsByGroupKey.set(groupKey, ids);
  }
  return { groupKeyBySessionId, sessionIdsByGroupKey };
}

// ───────────────── Contest status (anon) ─────────────────

export const getContestStatus = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z.object({ eventId: z.string().uuid() }).parse(i),
  )
  .handler(async ({ data }) => {
    const { data: status, error } = await supabaseAdmin.rpc(
      "contest_status_for_event",
      { _event_id: data.eventId },
    );
    if (error) throw new Error(error.message);
    return { status };
  });

// ───────────────── My participation (anon) ─────────────────

export const getMyParticipation = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z.object({ eventId: z.string().uuid() }).parse(i),
  )
  .handler(async ({ data }) => {
    const { sessionId, sessionIds } = await resolveCurrentSessionIds(
      data.eventId,
    );
    if (!sessionId) return { participant: null as null };
    const { data: rows } = await supabaseAdmin
      .from("contest_participants")
      .select("id, display_name, upi_id, joined_at, left_at")
      .eq("event_id", data.eventId)
      .in("guest_session_id", sessionIds)
      .is("left_at", null)
      .order("joined_at", { ascending: false })
      .limit(1);
    const row = rows?.[0];
    if (!row || row.left_at)
      return { participant: null as null, sessionId };
    return {
      participant: {
        id: row.id,
        displayName: row.display_name,
        upiId: row.upi_id,
        joinedAt: row.joined_at,
      },
      sessionId,
    };
  });

// ───────────────── Opt in (anon) ─────────────────

export const joinContest = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z
      .object({
        eventId: z.string().uuid(),
        displayName: z.string().trim().min(1).max(40),
        upiId: z.string().trim().max(80).optional().or(z.literal("")),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const { sessionId, sessionIds } = await requireGuest(data.eventId);
    // also push display name onto guest_sessions for consistency
    await supabaseAdmin
      .from("guest_sessions")
      .update({ display_name: data.displayName })
      .in("id", sessionIds);

    const upi = data.upiId && data.upiId.trim() ? data.upiId.trim() : null;
    // Reactivate any sibling participation row first (identity-aware).
    await supabaseAdmin
      .from("contest_participants")
      .update({
        display_name: data.displayName,
        upi_id: upi,
        left_at: null,
      })
      .eq("event_id", data.eventId)
      .in("guest_session_id", sessionIds);
    const { error } = await supabaseAdmin
      .from("contest_participants")
      .upsert(
        {
          event_id: data.eventId,
          guest_session_id: sessionId,
          display_name: data.displayName,
          upi_id: upi,
          left_at: null,
        },
        { onConflict: "event_id,guest_session_id" },
      );
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

export const updateMyUpi = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z
      .object({
        eventId: z.string().uuid(),
        upiId: z.string().trim().min(1).max(80),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const { sessionIds } = await requireGuest(data.eventId);
    const { error } = await supabaseAdmin
      .from("contest_participants")
      .update({ upi_id: data.upiId })
      .eq("event_id", data.eventId)
      .in("guest_session_id", sessionIds);
    if (error) throw new Error(error.message);
    // Also reflect onto prize_payouts if winner is this guest.
    await supabaseAdmin
      .from("prize_payouts")
      .update({ winner_upi_id: data.upiId, status: "pending" })
      .eq("event_id", data.eventId)
      .in("winner_session_id", sessionIds);
    return { ok: true as const };
  });

export const leaveContest = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z.object({ eventId: z.string().uuid() }).parse(i),
  )
  .handler(async ({ data }) => {
    const { sessionIds } = await requireGuest(data.eventId);
    await supabaseAdmin
      .from("contest_participants")
      .update({ left_at: new Date().toISOString() })
      .eq("event_id", data.eventId)
      .in("guest_session_id", sessionIds);
    // hide their shared photos from the feed
    await supabaseAdmin
      .from("shared_photos")
      .update({ hidden: true })
      .eq("event_id", data.eventId)
      .in("sharer_session_id", sessionIds);
    return { ok: true as const };
  });

// ───────────────── Share to feed (anon) ─────────────────

export const shareToFeed = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z
      .object({
        eventId: z.string().uuid(),
        photoId: z.string().uuid(),
        caption: z.string().trim().max(280).optional(),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const { sessionId, sessionIds } = await requireGuest(data.eventId);
    // Confirm guest is matched on that photo (basic anti-abuse).
    const { data: m } = await supabaseAdmin
      .from("guest_face_matches")
      .select("id")
      .in("guest_session_id", sessionIds)
      .eq("photo_id", data.photoId)
      .limit(1);
    if (!m || m.length === 0)
      throw new Error("You can only share photos you appear in");

    // Paywall guard: require either a free event, or a paid purchase covering this photo.
    const { data: ev } = await supabaseAdmin
      .from("events")
      .select("monetization_mode, pricing")
      .eq("id", data.eventId)
      .maybeSingle();
    const pricing = (ev?.pricing ?? {}) as { all?: number; single?: number; bundle?: number };
    const isFreeEvent =
      ev?.monetization_mode === "free" ||
      ((pricing.all ?? 0) === 0 &&
        (pricing.single ?? 0) === 0 &&
        (pricing.bundle ?? 0) === 0);
    if (!isFreeEvent) {
      const { data: paid } = await supabaseAdmin
        .from("purchases")
        .select("plan, photo_ids")
        .in("guest_session_id", sessionIds)
        .eq("event_id", data.eventId)
        .eq("status", "paid");
      const unlocked =
        (paid ?? []).some((p) => p.plan === "all") ||
        (paid ?? []).some((p) =>
          ((p.photo_ids ?? []) as string[]).includes(data.photoId),
        );
      if (!unlocked) throw new Error("Unlock this photo before sharing it");
    }

    const { data: existingShares } = await supabaseAdmin
      .from("shared_photos")
      .select("id")
      .eq("event_id", data.eventId)
      .eq("photo_id", data.photoId)
      .in("sharer_session_id", sessionIds)
      .limit(1);
    if (existingShares?.[0]?.id) {
      const { error } = await supabaseAdmin
        .from("shared_photos")
        .update({ caption: data.caption ?? null, hidden: false })
        .eq("id", existingShares[0].id);
      if (error) throw new Error(error.message);
      return { ok: true as const };
    }

    const { error } = await supabaseAdmin.from("shared_photos").insert(
      {
        event_id: data.eventId,
        photo_id: data.photoId,
        sharer_session_id: sessionId,
        caption: data.caption ?? null,
        hidden: false,
      },
    );
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

export const unshareFromFeed = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z
      .object({ eventId: z.string().uuid(), photoId: z.string().uuid() })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const { sessionIds } = await requireGuest(data.eventId);
    const { error } = await supabaseAdmin
      .from("shared_photos")
      .delete()
      .eq("event_id", data.eventId)
      .eq("photo_id", data.photoId)
      .in("sharer_session_id", sessionIds);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// ───────────────── Like / unlike (anon) ─────────────────

export const toggleLike = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z
      .object({
        eventId: z.string().uuid(),
        sharedPhotoId: z.string().uuid(),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const { sessionId, sessionIds } = await requireGuest(data.eventId);

    // Disallow self-like.
    const { data: sp } = await supabaseAdmin
      .from("shared_photos")
      .select("sharer_session_id, hidden")
      .eq("id", data.sharedPhotoId)
      .maybeSingle();
    if (!sp || sp.hidden) throw new Error("Photo unavailable");
    if (sessionIds.includes(sp.sharer_session_id)) {
      throw new Error("You can't like your own shared photo");
    }

    const { data: existing } = await supabaseAdmin
      .from("photo_likes")
      .select("id")
      .eq("shared_photo_id", data.sharedPhotoId)
      .in("liker_session_id", sessionIds)
      .limit(1);

    if (existing && existing.length > 0) {
      await supabaseAdmin
        .from("photo_likes")
        .delete()
        .eq("shared_photo_id", data.sharedPhotoId)
        .in("liker_session_id", sessionIds);
      return { liked: false as const };
    }
    const { error } = await supabaseAdmin.from("photo_likes").insert({
      event_id: data.eventId,
      shared_photo_id: data.sharedPhotoId,
      liker_session_id: sessionId,
    });
    if (error) throw new Error(error.message);
    return { liked: true as const };
  });

// ───────────────── Feed (anon) ─────────────────

export const getEventFeed = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z.object({ eventId: z.string().uuid() }).parse(i),
  )
  .handler(async ({ data }) => {
    const { sessionId: mySession, sessionIds: mySessionIds } =
      await resolveCurrentSessionIds(data.eventId);
    const mineSet = new Set(mySessionIds);

    const { data: shareRows, error } = await supabaseAdmin
      .from("shared_photos")
      .select("id, photo_id, sharer_session_id, caption, shared_at")
      .eq("event_id", data.eventId)
      .eq("hidden", false)
      .order("shared_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);

    // Hydrate event_photos separately (no FK relationship for PostgREST embedding).
    const photoIds = Array.from(new Set((shareRows ?? []).map((r) => r.photo_id)));
    const { data: photoRows } = photoIds.length
      ? await supabaseAdmin
          .from("event_photos")
          .select("id, r2_key, thumb_r2_key, ratio, width, height, studio_id, hidden")
          .in("id", photoIds)
      : { data: [] as any[] };
    const photoById = new Map<string, any>();
    for (const p of photoRows ?? []) photoById.set(p.id, p);
    const feedRows = (shareRows ?? [])
      .map((r) => ({ ...r, event_photos: photoById.get(r.photo_id) }))
      .filter((r) => r.event_photos && !r.event_photos.hidden);

    if (!feedRows || feedRows.length === 0) {
      return { items: [] as Array<{
        id: string; photoId: string; sharerSessionId: string; sharerName: string;
        url: string; thumbUrl: string; ratio: number; width: number | null; height: number | null;
        likeCount: number; likedByMe: boolean; isMine: boolean; sharedAt: string;
      }> };
    }

    const { groupKeyBySessionId, sessionIdsByGroupKey } =
      await loadEventIdentityGroups(data.eventId);

    // Resolve sharer display names from contest_participants.
    const sharerIds = Array.from(new Set(feedRows.map((r: any) => r.sharer_session_id)));
    const sharerIdentityIds = Array.from(
      new Set(
        sharerIds.flatMap(
          (id) => sessionIdsByGroupKey.get(groupKeyBySessionId.get(id) ?? id) ?? [id],
        ),
      ),
    );
    const { data: participants } = await supabaseAdmin
      .from("contest_participants")
      .select("guest_session_id, display_name, joined_at")
      .eq("event_id", data.eventId)
      .in("guest_session_id", sharerIdentityIds)
      .order("joined_at", { ascending: false });
    const nameBySession = new Map<string, string>();
    for (const p of participants ?? []) {
      const key = groupKeyBySessionId.get(p.guest_session_id) ?? p.guest_session_id;
      const nm = (p.display_name ?? "").trim();
      if (nm && !nameBySession.has(key)) nameBySession.set(key, nm);
    }
    // Fallback: pull display_name from guest_sessions for sharers without a contest entry.
    const missingIds = sharerIdentityIds.filter(
      (id) => !nameBySession.has(groupKeyBySessionId.get(id) ?? id),
    );
    if (missingIds.length) {
      const { data: gsRows } = await supabaseAdmin
        .from("guest_sessions")
        .select("id, display_name")
        .in("id", missingIds);
      for (const g of gsRows ?? []) {
        const key = groupKeyBySessionId.get(g.id) ?? g.id;
        const nm = (g.display_name ?? "").trim();
        if (nm && !nameBySession.has(key)) nameBySession.set(key, nm);
      }
    }

    // Like counts in batch.
    const sharedIds = feedRows.map((r: any) => r.id);
    const { data: likeRows } = await supabaseAdmin
      .from("photo_likes")
      .select("shared_photo_id, liker_session_id")
      .in("shared_photo_id", sharedIds);
    const counts = new Map<string, number>();
    const myLikes = new Set<string>();
    const countedLikeGroups = new Set<string>();
    const myGroupKeys = new Set(
      mySessionIds.map((id) => groupKeyBySessionId.get(id) ?? id),
    );
    for (const l of likeRows ?? []) {
      const likerGroup = groupKeyBySessionId.get(l.liker_session_id) ?? l.liker_session_id;
      const likeKey = `${l.shared_photo_id}:${likerGroup}`;
      if (!countedLikeGroups.has(likeKey)) {
        countedLikeGroups.add(likeKey);
        counts.set(l.shared_photo_id, (counts.get(l.shared_photo_id) ?? 0) + 1);
      }
      if (mineSet.has(l.liker_session_id) || myGroupKeys.has(likerGroup)) {
        myLikes.add(l.shared_photo_id);
      }
    }

    // Sign URLs once per studio.
    const studioId = (feedRows[0] as any).event_photos.studio_id as string;
    const creds = await loadStudioR2Creds(studioId);

    const items = await Promise.all(
      feedRows.map(async (r: any) => {
        const ep = r.event_photos;
        const url = creds
          ? await signPresignedUrl({ creds, method: "GET", key: ep.r2_key, expiresInSec: 3600 })
          : "";
        const thumbUrl = creds && ep.thumb_r2_key
          ? await signPresignedUrl({ creds, method: "GET", key: ep.thumb_r2_key, expiresInSec: 3600 })
          : url;
        return {
          id: r.id as string,
          photoId: r.photo_id as string,
          sharerSessionId: r.sharer_session_id as string,
          sharerName: nameBySession.get(groupKeyBySessionId.get(r.sharer_session_id) ?? r.sharer_session_id) ?? "Guest",
          url,
          thumbUrl,
          ratio: ep.ratio ?? 1,
          width: ep.width,
          height: ep.height,
          likeCount: counts.get(r.id) ?? 0,
          likedByMe: myLikes.has(r.id),
          isMine: myGroupKeys.has(
            groupKeyBySessionId.get(r.sharer_session_id) ?? r.sharer_session_id,
          ),
          sharedAt: r.shared_at as string,
        };
      }),
    );
    return { items };
  });

// ───────────────── My shared photo IDs (so the gallery can show "shared" state) ─────────────────

export const getMyShares = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z.object({ eventId: z.string().uuid() }).parse(i),
  )
  .handler(async ({ data }) => {
    const { sessionId, sessionIds } = await resolveCurrentSessionIds(
      data.eventId,
    );
    if (!sessionId) return { photoIds: [] as string[] };
    const { data: rows } = await supabaseAdmin
      .from("shared_photos")
      .select("photo_id")
      .eq("event_id", data.eventId)
      .in("sharer_session_id", sessionIds);
    return { photoIds: Array.from(new Set((rows ?? []).map((r) => r.photo_id))) };
  });

// ───────────────── Leaderboard (anon) ─────────────────

export const getLeaderboard = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z
      .object({
        eventId: z.string().uuid(),
        scope: z.enum(["all", "week"]).default("all"),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const { groupKeyBySessionId } = await loadEventIdentityGroups(data.eventId);
    const { sessionIds: mySessionIds } = await resolveCurrentSessionIds(
      data.eventId,
    );
    const myGroupKeys = new Set(
      mySessionIds.map((id) => groupKeyBySessionId.get(id) ?? id),
    );

    const { data: participants, error: pError } = await supabaseAdmin
      .from("contest_participants")
      .select("id, guest_session_id, display_name, joined_at")
      .eq("event_id", data.eventId)
      .is("left_at", null)
      .order("joined_at", { ascending: false });
    if (pError) throw new Error(pError.message);

    const participantByGroup = new Map<string, {
      participantId: string;
      guestSessionId: string;
      displayName: string;
      joinedAt: string;
      likeCount: number;
      firstLikeAt: string | null;
    }>();
    for (const p of participants ?? []) {
      const groupKey = groupKeyBySessionId.get(p.guest_session_id) ?? p.guest_session_id;
      if (!participantByGroup.has(groupKey)) {
        participantByGroup.set(groupKey, {
          participantId: p.id,
          guestSessionId: p.guest_session_id,
          displayName: p.display_name,
          joinedAt: p.joined_at,
          likeCount: 0,
          firstLikeAt: null,
        });
      }
    }

    const { data: shares } = await supabaseAdmin
      .from("shared_photos")
      .select("id, sharer_session_id")
      .eq("event_id", data.eventId)
      .eq("hidden", false);
    const sharedIds = (shares ?? []).map((s) => s.id);
    const shareGroupById = new Map<string, string>();
    for (const s of shares ?? []) {
      shareGroupById.set(s.id, groupKeyBySessionId.get(s.sharer_session_id) ?? s.sharer_session_id);
    }

    const weekStart = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const { data: likes } = sharedIds.length > 0
      ? await supabaseAdmin
          .from("photo_likes")
          .select("shared_photo_id, liker_session_id, liked_at")
          .eq("event_id", data.eventId)
          .in("shared_photo_id", sharedIds)
      : { data: [] as Array<{ shared_photo_id: string; liker_session_id: string; liked_at: string }> };

    const counted = new Set<string>();
    for (const l of likes ?? []) {
      if (data.scope === "week" && new Date(l.liked_at).getTime() < weekStart) continue;
      const sharerGroup = shareGroupById.get(l.shared_photo_id);
      if (!sharerGroup || !participantByGroup.has(sharerGroup)) continue;
      const likerGroup = groupKeyBySessionId.get(l.liker_session_id) ?? l.liker_session_id;
      const countKey = `${l.shared_photo_id}:${likerGroup}`;
      if (counted.has(countKey)) continue;
      counted.add(countKey);
      const entry = participantByGroup.get(sharerGroup)!;
      entry.likeCount += 1;
      if (!entry.firstLikeAt || l.liked_at < entry.firstLikeAt) entry.firstLikeAt = l.liked_at;
    }

    const sorted = Array.from(participantByGroup.entries()).sort((a, b) => {
      const av = a[1];
      const bv = b[1];
      if (bv.likeCount !== av.likeCount) return bv.likeCount - av.likeCount;
      const at = av.firstLikeAt ? new Date(av.firstLikeAt).getTime() : Number.POSITIVE_INFINITY;
      const bt = bv.firstLikeAt ? new Date(bv.firstLikeAt).getTime() : Number.POSITIVE_INFINITY;
      if (at !== bt) return at - bt;
      return av.displayName.localeCompare(bv.displayName);
    });

    let lastRank = 0;
    let lastLikes: number | null = null;
    let lastFirst: string | null = null;
    const entries = sorted.map(([groupKey, entry], index) => {
      if (entry.likeCount !== lastLikes || entry.firstLikeAt !== lastFirst) {
        lastRank = index + 1;
        lastLikes = entry.likeCount;
        lastFirst = entry.firstLikeAt;
      }
      return {
        participantId: entry.participantId,
        guestSessionId: entry.guestSessionId,
        displayName: entry.displayName,
        likeCount: entry.likeCount,
        firstLikeAt: entry.firstLikeAt,
        rank: lastRank,
        isMe: myGroupKeys.has(groupKey),
      };
    });

    const me = entries.find((e) => e.isMe) ?? null;
    return { entries, me };
  });

// ═════════════════════════════════════════════════════════
// STUDIO-SIDE
// ═════════════════════════════════════════════════════════

const monetizationSchema = z.object({
  eventId: z.string().uuid(),
  mode: z.enum(["pay_per_image", "social_contest", "free"]),
  contestPoolPercent: z.number().int().min(0).max(100).optional(),
  contestEndsAt: z.string().datetime().nullable().optional(),
  prizeTitle: z.string().trim().max(120).nullable().optional(),
  prizeImageUrl: z.string().trim().url().max(2048).nullable().optional(),
});

async function assertOwnsEvent(userId: string, eventId: string): Promise<string> {
  const { data: studio } = await supabaseAdmin
    .from("studios")
    .select("id")
    .eq("owner_id", userId)
    .maybeSingle();
  if (!studio) throw new Error("No studio");
  const { data: ev } = await supabaseAdmin
    .from("events")
    .select("studio_id")
    .eq("id", eventId)
    .maybeSingle();
  if (!ev || ev.studio_id !== studio.id) throw new Error("Event not in your studio");
  return studio.id;
}

export const updateMonetization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => monetizationSchema.parse(i))
  .handler(async ({ data, context }) => {
    await assertOwnsEvent(context.userId, data.eventId);

    // If switching OUT of social_contest, freeze.
    const { data: prev } = await supabaseAdmin
      .from("events")
      .select("monetization_mode, contest_frozen")
      .eq("id", data.eventId)
      .single();

    const patch: {
      monetization_mode: "pay_per_image" | "social_contest" | "free";
      contest_pool_percent?: number;
      contest_ends_at?: string | null;
      prize_title?: string | null;
      prize_image_url?: string | null;
      contest_frozen?: boolean;
      contest_frozen_at?: string | null;
    } = { monetization_mode: data.mode };
    if (data.contestPoolPercent !== undefined)
      patch.contest_pool_percent = data.contestPoolPercent;
    if (data.contestEndsAt !== undefined)
      patch.contest_ends_at = data.contestEndsAt;
    if (data.prizeTitle !== undefined) patch.prize_title = data.prizeTitle;
    if (data.prizeImageUrl !== undefined)
      patch.prize_image_url = data.prizeImageUrl;

    if (
      prev?.monetization_mode === "social_contest" &&
      data.mode !== "social_contest" &&
      !prev.contest_frozen
    ) {
      patch.contest_frozen = true;
      patch.contest_frozen_at = new Date().toISOString();
    }
    if (data.mode === "social_contest") {
      patch.contest_frozen = false;
      patch.contest_frozen_at = null;
    }

    const { error } = await supabaseAdmin
      .from("events")
      .update(patch)
      .eq("id", data.eventId);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

export const finalizeWinner = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z.object({ eventId: z.string().uuid() }).parse(i),
  )
  .handler(async ({ data, context }) => {
    await assertOwnsEvent(context.userId, data.eventId);
    const { data: result, error } = await supabaseAdmin.rpc(
      "finalize_contest_winner",
      { _event_id: data.eventId },
    );
    if (error) throw new Error(error.message);
    return { result };
  });

export const getPayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z.object({ eventId: z.string().uuid() }).parse(i),
  )
  .handler(async ({ data, context }) => {
    await assertOwnsEvent(context.userId, data.eventId);
    const { data: row } = await supabaseAdmin
      .from("prize_payouts")
      .select("*")
      .eq("event_id", data.eventId)
      .maybeSingle();
    return { payout: row };
  });

export const markPrizePaid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z.object({ eventId: z.string().uuid() }).parse(i),
  )
  .handler(async ({ data, context }) => {
    await assertOwnsEvent(context.userId, data.eventId);
    const { error } = await supabaseAdmin.rpc("mark_prize_paid", {
      _event_id: data.eventId,
    });
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });
