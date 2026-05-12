import { createFileRoute } from "@tanstack/react-router";
import { getCookie } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/backend/supabase-admin.server";
import { getR2ObjectBytes, loadStudioR2Creds } from "@/backend/r2.server";

const COOKIE_NAME = "px_guest";

function bad(status: number, msg: string): Response {
  return new Response(JSON.stringify({ error: msg }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function safeName(s: string): string {
  const trimmed = s.replace(/[^\w.\-]+/g, "_").slice(0, 120);
  return trimmed || "photo.jpg";
}

/**
 * Same-origin download proxy for guest-owned photos.
 * Bypasses R2 CORS by streaming the bytes through our origin and forces
 * a real "Save as" via Content-Disposition: attachment.
 *
 * Auth: requires the px_guest cookie. Photo must belong to the given event
 * and must be unlocked for the caller (per-photo purchase OR event-wide plan).
 */
export const Route = createFileRoute("/api/public/guest-download")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const eventId = url.searchParams.get("eventId") ?? "";
        const photoId = url.searchParams.get("photoId") ?? "";
        if (!eventId || !photoId) return bad(400, "Missing eventId/photoId");

        const cookie = getCookie(COOKIE_NAME);
        if (!cookie) return bad(401, "No session");

        const { data: session } = await supabaseAdmin
          .from("guest_sessions")
          .select("id, identity_id")
          .eq("event_id", eventId)
          .eq("device_cookie", cookie)
          .maybeSingle();
        if (!session) return bad(401, "No session");

        // Sibling sessions sharing the same identity (same person, other devices)
        let sessionIds: string[] = [session.id];
        if (session.identity_id) {
          const { data: siblings } = await supabaseAdmin
            .from("guest_sessions")
            .select("id")
            .eq("event_id", eventId)
            .eq("identity_id", session.identity_id);
          if (siblings && siblings.length > 0) {
            sessionIds = Array.from(new Set([session.id, ...siblings.map((s) => s.id)]));
          }
        }

        // The photo must belong to this event and be matched to this guest.
        const { data: photo } = await supabaseAdmin
          .from("event_photos")
          .select("id, r2_key, studio_id, event_id, hidden")
          .eq("id", photoId)
          .eq("event_id", eventId)
          .maybeSingle();
        if (!photo || photo.hidden) return bad(404, "Not found");

        const { data: match } = await supabaseAdmin
          .from("guest_face_matches")
          .select("photo_id")
          .in("guest_session_id", sessionIds)
          .eq("photo_id", photoId)
          .limit(1)
          .maybeSingle();
        if (!match) return bad(403, "Not your photo");

        // Free-event check (bypasses paywall)
        const { data: eventRow } = await supabaseAdmin
          .from("events")
          .select("monetization_mode, pricing")
          .eq("id", eventId)
          .maybeSingle();
        const pricing = (eventRow?.pricing ?? {}) as {
          all?: number;
          single?: number;
          bundle?: number;
        };
        const isFreeEvent =
          eventRow?.monetization_mode === "free" ||
          (Number(pricing.all ?? 0) === 0 &&
            Number(pricing.single ?? 0) === 0 &&
            Number(pricing.bundle ?? 0) === 0);

        let unlocked = isFreeEvent;
        if (!unlocked) {
          const { data: purchases } = await supabaseAdmin
            .from("purchases")
            .select("photo_ids, plan, status")
            .in("guest_session_id", sessionIds)
            .eq("event_id", eventId)
            .eq("status", "paid");
          unlocked = (purchases ?? []).some(
            (p) =>
              p.plan === "all" ||
              ((p.photo_ids ?? []) as string[]).includes(photoId),
          );
        }
        if (!unlocked) return bad(402, "Not unlocked");

        const creds = await loadStudioR2Creds(photo.studio_id);
        if (!creds) return bad(500, "Storage not configured");

        const bytes = await getR2ObjectBytes({ creds, key: photo.r2_key });
        const filename = safeName(photo.r2_key.split("/").pop() ?? "photo.jpg");
        const ab = bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ) as ArrayBuffer;

        return new Response(ab, {
          status: 200,
          headers: {
            "Content-Type": "application/octet-stream",
            "Content-Length": String(bytes.byteLength),
            "Content-Disposition": `attachment; filename="${filename}"`,
            "Cache-Control": "private, max-age=0, no-store",
          },
        });
      },
    },
  },
});
