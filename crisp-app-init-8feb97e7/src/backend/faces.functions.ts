// Client-callable face server functions backed by AWS Rekognition.
// Heavy server-only helpers live in `./faces.server.ts`.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { setCookie, getCookie } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getEventStatus } from "@/lib/studio-events";
import { supabaseAdmin } from "./supabase-admin.server";
import { loadStudioR2Creds, signPresignedUrl } from "./r2.server";
import {
  searchByImage,
  detectFaceQuality,
  indexSelfieFace,
} from "./rekognition.server";
import { indexPhotoById } from "./faces.server";
import {
  enforceRateLimit,
  resolveIdentifier,
  RateLimitError,
} from "./rate-limit.server";

const COOKIE_NAME = "px_guest";

function deviceCookieFor(): string {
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

// Strip an optional `data:image/...;base64,` prefix and decode to bytes.
function base64ToBytes(b64: string): Uint8Array {
  const stripped = b64.includes(",") ? b64.slice(b64.indexOf(",") + 1) : b64;
  const bin = atob(stripped);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ───────────────────── Studio: re-index endpoints ─────────────────────

export const indexPhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z.object({ photoId: z.string().uuid() }).parse(i),
  )
  .handler(async ({ data, context }) => {
    // Ownership check
    const { data: photo } = await supabaseAdmin
      .from("event_photos")
      .select("studio_id")
      .eq("id", data.photoId)
      .maybeSingle();
    if (!photo) throw new Error("Photo not found");
    const { data: studio } = await supabaseAdmin
      .from("studios")
      .select("id")
      .eq("owner_id", context.userId)
      .maybeSingle();
    if (!studio || studio.id !== photo.studio_id) {
      throw new Error("Not your photo");
    }
    const result = await indexPhotoById(data.photoId);
    if (result.status === "failed") {
      throw new Error(result.error || "Rekognition indexing failed");
    }
    return result;
  });

export const reindexPendingForEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z.object({ eventId: z.string().uuid() }).parse(i),
  )
  .handler(async ({ data, context }) => {
    const { data: studio } = await supabaseAdmin
      .from("studios")
      .select("id")
      .eq("owner_id", context.userId)
      .maybeSingle();
    if (!studio) throw new Error("No studio");
    const { data: ev } = await supabaseAdmin
      .from("events")
      .select("studio_id")
      .eq("id", data.eventId)
      .maybeSingle();
    if (!ev || ev.studio_id !== studio.id) throw new Error("Not your event");

    const { data: rows } = await supabaseAdmin
      .from("event_photos")
      .select("id")
      .eq("event_id", data.eventId)
      .in("processing_status", ["pending", "failed"])
      .limit(200);

    let completed = 0;
    let noFaces = 0;
    let failed = 0;
    let firstError: string | null = null;
    for (const r of rows ?? []) {
      try {
        const res = await indexPhotoById(r.id);
        if (res.status === "completed") completed++;
        else if (res.status === "no_faces") noFaces++;
        else {
          failed++;
          firstError ??= res.error || "Rekognition indexing failed";
        }
      } catch (e) {
        failed++;
        const err = e as { name?: string; message?: string };
        firstError ??= `${err?.name || "Error"}: ${err?.message || String(e)}`;
      }
    }
    if (failed > 0 && firstError) {
      throw new Error(firstError);
    }
    return { processed: rows?.length ?? 0, completed, noFaces, failed };
  });

// ───────────────────── Guest: search by face ─────────────────────

const searchSchema = z.object({
  eventId: z.string().uuid(),
  imageBase64: z.string().min(64).max(20_000_000),
  threshold: z.number().min(50).max(100).optional(), // PRD allows 70..99
  maxFaces: z.number().int().min(1).max(50).optional(),
});

export const searchByFace = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) => searchSchema.parse(i))
  .handler(async ({ data }) => {
    const started = Date.now();
    const cookie = deviceCookieFor();

    // Rate limit: 10 req/min per identifier (guest → device → IP).
    const identifier = resolveIdentifier({ deviceToken: cookie });
    try {
      await enforceRateLimit({
        identifier,
        endpoint: "searchByFace",
        max: 10,
        windowSec: 60,
      });
    } catch (e) {
      if (e instanceof RateLimitError) {
        throw new Response(e.message, {
          status: 429,
          headers: { "retry-after": String(e.retryAfterSec) },
        });
      }
      throw e;
    }


    const { data: event } = await supabaseAdmin
      .from("events")
      .select("studio_id, status, event_date, end_date, starts_at, ends_at")
      .eq("id", data.eventId)
      .maybeSingle();
    if (!event?.studio_id) throw new Error("Event not found");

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

    const bytes = base64ToBytes(data.imageBase64);

    // ── Multi-face protection (CRITICAL) ─────────────────────────────
    // Reject any selfie that contains >1 faces. We do this BEFORE the
    // collection search so a group photo can never (a) match against
    // another guest's enrolled identity, or (b) silently enroll the wrong
    // face. 0 faces is allowed through — Rekognition returns empty and the
    // UI shows the "no face found" path.
    let selfieFaces: Awaited<ReturnType<typeof detectFaceQuality>> = [];
    try {
      selfieFaces = await detectFaceQuality(bytes);
    } catch (e) {
      const err = e as { name?: string; message?: string };
      if (err?.name !== "InvalidParameterException") throw e;
      selfieFaces = [];
    }
    if (selfieFaces.length > 1) {
      throw new Error(
        "Only one face should be in frame. Please retake the selfie alone.",
      );
    }
    const primaryFace = selfieFaces[0] ?? null;

    // Ensure a guest session row exists for this device + event.
    let sessionId: string;
    let sessionIdentityId: string | null = null;
    const { data: existing } = await supabaseAdmin
      .from("guest_sessions")
      .select("id, identity_id")
      .eq("event_id", data.eventId)
      .eq("device_cookie", cookie)
      .maybeSingle();
    if (existing) {
      sessionId = existing.id;
      sessionIdentityId = (existing.identity_id as string | null) ?? null;
      await supabaseAdmin
        .from("guest_sessions")
        .update({ last_seen_at: new Date().toISOString() })
        .eq("id", sessionId);
    } else {
      const { data: row, error } = await supabaseAdmin
        .from("guest_sessions")
        .insert({ event_id: data.eventId, device_cookie: cookie })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      sessionId = row.id;
    }

    // Capture the typed name for this device's session BEFORE any identity work.
    const { data: thisSession } = await supabaseAdmin
      .from("guest_sessions")
      .select("display_name")
      .eq("id", sessionId)
      .maybeSingle();
    const typedName: string | null =
      (thisSession?.display_name as string | null) ?? null;

    let matches: Awaited<ReturnType<typeof searchByImage>> = [];
    try {
      matches = await searchByImage({
        studioId: event.studio_id,
        imageBytes: bytes,
        threshold: data.threshold ?? 90,
        maxFaces: data.maxFaces ?? 30,
      });
    } catch (e) {
      const err = e as { name?: string; message?: string };
      // InvalidParameterException = "no face found in the image" — return empty
      // gracefully so the UI shows the "no matches" empty state.
      if (err?.name === "InvalidParameterException") {
        return {
          sessionId,
          matchCount: 0,
          matches: [] as Array<{
            photoId: string;
            similarity: number;
            url: string;
            thumbUrl: string;
            ratio: number;
            width: number | null;
            height: number | null;
          }>,
          queryTimeMs: Date.now() - started,
          noFaceInQuery: true,
          restoredIdentity: false,
          identityId: sessionIdentityId,
          storedName: null as string | null,
          typedName,
        };
      }
      const name = err?.name || "Error";
      const msg = err?.message || String(e);
      console.error("[rekognition.search]", name, msg, {
        region: process.env.AWS_REGION?.trim(),
        hasKey: !!process.env.AWS_ACCESS_KEY_ID,
        hasSecret: !!process.env.AWS_SECRET_ACCESS_KEY,
        keyPrefix: process.env.AWS_ACCESS_KEY_ID?.trim().slice(0, 4),
      });
      throw new Error(`Rekognition search failed: ${name}: ${msg}`);
    }

    // ── Identity restore + enrollment ───────────────────────────────
    // Safety thresholds (CRITICAL):
    //   • similarity ≥ 90 for the top match against an enrolled identity
    //     (matches the default scan strictness; previously 98 was too strict
    //     and caused same-face re-scans to enroll a brand-new identity,
    //     which then hid the Name Decision Card because owner == self).
    //   • gap to second-best ≥ 5 (when ≥2 matches exist)
    //   • only restore — never auto-merge if the device already has its own
    //     enrolled identity (sessionIdentityId != null)
    const IDENT_THRESHOLD = 90;
    const IDENT_GAP = 5;
    let restoredIdentity = false;
    let storedName: string | null = null;

    if (!sessionIdentityId && matches.length > 0) {
      const scoreByFaceId = new Map<string, number>();
      for (const m of matches) {
        const faceId = m.Face?.FaceId;
        if (!faceId) continue;
        const sim = Number(m.Similarity ?? 0);
        scoreByFaceId.set(faceId, Math.max(scoreByFaceId.get(faceId) ?? 0, sim));
      }

      const faceIds = Array.from(scoreByFaceId.keys());
      if (faceIds.length > 0) {
        const { data: identityRows } = await supabaseAdmin
          .from("guest_face_identity")
          .select("id, guest_session_id, rk_face_id")
          .eq("event_id", data.eventId)
          .in("rk_face_id", faceIds);

        const identityCandidates = (identityRows ?? [])
          .map((ident) => ({
            id: ident.id as string,
            guest_session_id: ident.guest_session_id as string | null,
            similarity: scoreByFaceId.get(ident.rk_face_id as string) ?? 0,
          }))
          .sort((a, b) => b.similarity - a.similarity);

        const ident = identityCandidates[0];
        const second = identityCandidates[1];
        const gapOk = !second || ident.similarity - second.similarity >= IDENT_GAP;
        if (ident && ident.similarity >= IDENT_THRESHOLD && gapOk) {
            // NON-destructive link: this device's session points at the same
            // identity as the original. Other devices keep their cookies and
            // sessions intact. Downstream gallery/purchases queries union by
            // identity_id (see getGuestGallery).
            await supabaseAdmin
              .from("guest_sessions")
              .update({ identity_id: ident.id })
              .eq("id", sessionId);
            sessionIdentityId = ident.id;
            restoredIdentity = true;

            // Look up the canonical "stored" name from the enrollment session
            // so the client can offer the user a name decision (Continue as
            // {storedName} / Keep typed / Update everywhere). We do NOT
            // overwrite this device's display_name here — that's user-driven.
            if (ident.guest_session_id) {
              const { data: enrollSession } = await supabaseAdmin
                .from("guest_sessions")
                .select("display_name")
                .eq("id", ident.guest_session_id)
                .maybeSingle();
              storedName =
                (enrollSession?.display_name as string | null) ?? null;
            }
        }
      }
    }

    // Enroll this selfie ONCE per (event, session) if quality is good enough
    // and no identity has been linked yet. Uses ON CONFLICT DO NOTHING via the
    // unique (event_id, guest_session_id) and (event_id, rk_face_id) constraints.
    const ENROLL_CONFIDENCE = 95;
    const ENROLL_SHARPNESS = 50;
    if (
      !sessionIdentityId &&
      primaryFace &&
      (primaryFace.Confidence ?? 0) >= ENROLL_CONFIDENCE &&
      (primaryFace.Quality?.Sharpness ?? 0) >= ENROLL_SHARPNESS
    ) {
      try {
        const enrolled = await indexSelfieFace({
          studioId: event.studio_id,
          imageBytes: bytes,
          externalImageId: `selfie:${sessionId}`,
        });
        if (enrolled) {
          const { data: identRow } = await supabaseAdmin
            .from("guest_face_identity")
            .upsert(
              {
                event_id: data.eventId,
                studio_id: event.studio_id,
                guest_session_id: sessionId,
                rk_face_id: enrolled.faceId,
                enroll_confidence: enrolled.confidence,
                enroll_sharpness: primaryFace.Quality?.Sharpness ?? null,
              },
              { onConflict: "event_id,guest_session_id", ignoreDuplicates: true },
            )
            .select("id")
            .maybeSingle();
          if (identRow?.id) {
            await supabaseAdmin
              .from("guest_sessions")
              .update({ identity_id: identRow.id })
              .eq("id", sessionId);
            sessionIdentityId = identRow.id;
          }
        }
      } catch (e) {
        // Enrollment is best-effort; never block the scan flow.
        console.warn("[identity] enroll failed", (e as Error)?.message);
      }
    }

    if (matches.length === 0) {
      const sentinel = "[" + new Array(128).fill(0).join(",") + "]";
      await supabaseAdmin
        .from("guest_sessions")
        .update({
          selfie_descriptor: sentinel,
          last_seen_at: new Date().toISOString(),
        })
        .eq("id", sessionId);
      return {
        sessionId,
        matchCount: 0,
        matches: [],
        queryTimeMs: Date.now() - started,
        noFaceInQuery: false,
        restoredIdentity,
        identityId: sessionIdentityId,
        storedName,
        typedName,
      };
    }

    const faceIds = matches
      .map((m) => m.Face?.FaceId)
      .filter((x): x is string => !!x);
    const sims = matches.map((m) => Number(m.Similarity ?? 0));

    const { data: matched, error } = await supabaseAdmin.rpc(
      "match_event_photos_by_face_ids",
      {
        _event_id: data.eventId,
        _face_ids: faceIds,
        _similarities: sims,
      },
    );
    if (error) throw new Error(error.message);
    const matchList = (matched ?? []) as Array<{
      photo_id: string;
      similarity: number;
    }>;

    // Persist to guest_face_matches so realtime + gallery query keep working.
    if (matchList.length > 0) {
      await supabaseAdmin
        .from("guest_face_matches")
        .delete()
        .eq("guest_session_id", sessionId)
        .eq("event_id", data.eventId);
      // Convert similarity from 0..100 → 0..1 to keep parity with prior schema.
      await supabaseAdmin.from("guest_face_matches").insert(
        matchList.map((m) => ({
          guest_session_id: sessionId,
          event_id: data.eventId,
          photo_id: m.photo_id,
          similarity: Math.max(0, Math.min(1, m.similarity / 100)),
        })),
      );
    }

    // Mark this session as "scanned" so the /finding gate (hasScanned) flips
    // true and the gallery query (`enabled: hasScanned`) actually runs. The
    // Rekognition flow doesn't produce a face-api descriptor, so we write a
    // sentinel 128-dim zero vector — its presence is what we check, not its
    // contents.
    const sentinel = "[" + new Array(128).fill(0).join(",") + "]";
    await supabaseAdmin
      .from("guest_sessions")
      .update({
        selfie_descriptor: sentinel,
        last_seen_at: new Date().toISOString(),
      })
      .eq("id", sessionId);

    // Hydrate photo metadata + signed URLs for an immediate UI render.
    const photoIds = matchList.map((m) => m.photo_id);
    const { data: photos } = await supabaseAdmin
      .from("event_photos")
      .select(
        "id, r2_key, thumb_r2_key, width, height, ratio, hidden, studio_id",
      )
      .in("id", photoIds);
    const visible = (photos ?? []).filter((p) => !p.hidden);

    const studioId = visible[0]?.studio_id;
    const creds = studioId ? await loadStudioR2Creds(studioId) : null;
    const byId = new Map(visible.map((p) => [p.id, p]));

    const hydrated = await Promise.all(
      matchList.map(async (m) => {
        const ep = byId.get(m.photo_id);
        if (!ep || !creds) return null;
        const url = await signPresignedUrl({
          creds,
          method: "GET",
          key: ep.r2_key,
          expiresInSec: 3600,
        });
        const thumbUrl = ep.thumb_r2_key
          ? await signPresignedUrl({
              creds,
              method: "GET",
              key: ep.thumb_r2_key,
              expiresInSec: 3600,
            })
          : url;
        return {
          photoId: ep.id,
          similarity: m.similarity,
          url,
          thumbUrl,
          ratio: ep.ratio ?? 1,
          width: ep.width,
          height: ep.height,
        };
      }),
    );
    const finalMatches = hydrated.filter(
      (x): x is NonNullable<typeof x> => x !== null,
    );

    return {
      sessionId,
      matchCount: finalMatches.length,
      matches: finalMatches,
      queryTimeMs: Date.now() - started,
      noFaceInQuery: false,
      restoredIdentity,
      identityId: sessionIdentityId,
      storedName,
      typedName,
    };
  });
