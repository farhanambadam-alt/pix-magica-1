// Per-event end-of-life cleanup. Runs from the public cron route and the
// admin "Run cleanup now" trigger. Safe by design:
//   - only events past (ends_at + grace) AND with cleanup_completed_at IS NULL
//   - paginated R2 deletes
//   - Rekognition faces purged BEFORE DB rows (avoids cost leaks)
//   - per-event try/catch -> single failure never aborts the whole job
//   - per-run cap + wallclock budget so the job always returns under Worker limits

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  loadStudioR2Creds,
  listR2Objects,
  deleteR2Object,
  type R2Creds,
} from "@/backend/r2.server";
import { deleteFaceIds } from "@/backend/rekognition.server";

// 72h grace period — late uploads / late downloads / accidental ends_at clicks.
export const GRACE_PERIOD_HOURS = 72;

const MAX_EVENTS_PER_RUN = 25;
const MAX_RUNTIME_MS = 25_000;
const R2_PAGE_SIZE = 1000;
const REKOGNITION_CHUNK = 1000;

export type EventCleanupResult = {
  ok: boolean;
  processed: number;
  candidates: number;
  totalDeletedFiles: number;
  totalDeletedRecords: number;
  totalRekognitionFaces: number;
  errors: Array<{ eventId: string; error: string }>;
  durationMs: number;
  timedOut: boolean;
};

type ExpiredEvent = {
  id: string;
  studio_id: string;
  ends_at: string | null;
  expires_at: string | null;
};

async function purgeRekognitionForEvent(
  eventId: string,
): Promise<number> {
  const byStudio = new Map<string, string[]>();

  // 1. Photo faces (all faces detected in event photos).
  const { data: pf, error: pfErr } = await supabaseAdmin
    .from("photo_faces")
    .select("rk_face_id, studio_id")
    .eq("event_id", eventId);
  if (pfErr) throw new Error(`load photo_faces: ${pfErr.message}`);
  for (const r of pf ?? []) {
    if (!r.rk_face_id || !r.studio_id) continue;
    const arr = byStudio.get(r.studio_id) ?? [];
    arr.push(r.rk_face_id);
    byStudio.set(r.studio_id, arr);
  }

  // 2. Enrolled guest selfie identities.
  const { data: gi, error: giErr } = await supabaseAdmin
    .from("guest_face_identity")
    .select("rk_face_id, studio_id")
    .eq("event_id", eventId);
  if (giErr) throw new Error(`load guest_face_identity: ${giErr.message}`);
  for (const r of gi ?? []) {
    if (!r.rk_face_id || !r.studio_id) continue;
    const arr = byStudio.get(r.studio_id) ?? [];
    arr.push(r.rk_face_id);
    byStudio.set(r.studio_id, arr);
  }

  let total = 0;
  for (const [studioId, faceIds] of byStudio) {
    for (let i = 0; i < faceIds.length; i += REKOGNITION_CHUNK) {
      await deleteFaceIds(studioId, faceIds.slice(i, i + REKOGNITION_CHUNK));
    }
    total += faceIds.length;
  }
  return total;
}

async function purgeR2ForEvent(
  eventId: string,
  creds: R2Creds,
  budgetUntil: number,
): Promise<{ deleted: number; remaining: boolean }> {
  let deleted = 0;
  // Paged listing under the strict per-event prefix only. We never touch keys
  // outside `events/{eventId}/` so cross-event blast radius is impossible.
  let remaining = false;
  // listR2Objects internally pages; we cap at R2_PAGE_SIZE per pass to allow
  // multiple cron runs for very large events.
  while (true) {
    if (Date.now() > budgetUntil) {
      remaining = true;
      break;
    }
    const objs = await listR2Objects({
      creds,
      prefix: `events/${eventId}/`,
      max: R2_PAGE_SIZE,
    });
    if (objs.length === 0) break;
    for (const o of objs) {
      if (Date.now() > budgetUntil) {
        remaining = true;
        break;
      }
      try {
        await deleteR2Object({ creds, key: o.key });
        deleted++;
      } catch (e) {
        console.warn("[event-cleanup] r2 delete failed", {
          eventId,
          key: o.key,
          error: (e as Error)?.message,
        });
      }
    }
    if (remaining) break;
    if (objs.length < R2_PAGE_SIZE) break;
  }
  return { deleted, remaining };
}

async function purgeDbForEvent(eventId: string): Promise<number> {
  // Order matters: child rows referencing event_photos / guest_sessions first.
  let total = 0;

  const tables = [
    "photo_likes",
    "shared_photos",
    "guest_face_matches",
    "guest_face_identity",
    "photo_face_descriptors",
    "photo_faces",
    "contest_participants",
    "guest_sessions",
    "purchases",
    "prize_payouts",
    "event_photos",
  ] as const;

  for (const t of tables) {
    const { error, count } = await supabaseAdmin
      .from(t)
      .delete({ count: "exact" })
      .eq("event_id", eventId);
    if (error) {
      // Don't fail the whole event for missing column / table — log + continue.
      console.warn("[event-cleanup] db delete failed", {
        eventId,
        table: t,
        error: error.message,
      });
      continue;
    }
    total += count ?? 0;
  }
  return total;
}

/**
 * Process expired events. Safe to invoke from cron or admin trigger.
 */
export async function runEventCleanup(): Promise<EventCleanupResult> {
  const started = Date.now();
  const budgetUntil = started + MAX_RUNTIME_MS;
  const errors: Array<{ eventId: string; error: string }> = [];
  let processed = 0;
  let totalDeletedFiles = 0;
  let totalDeletedRecords = 0;
  let totalRekognitionFaces = 0;

  // Cutoff: ends_at (or expires_at override) must be older than now - grace.
  const cutoffIso = new Date(
    Date.now() - GRACE_PERIOD_HOURS * 60 * 60 * 1000,
  ).toISOString();

  // Pull candidates. We OR across two timestamp columns; manual `expires_at`
  // wins if set, otherwise `ends_at`.
  const { data: candidates, error: qErr } = await supabaseAdmin
    .from("events")
    .select("id, studio_id, ends_at, expires_at")
    .is("cleanup_completed_at", null)
    .or(`expires_at.lt.${cutoffIso},ends_at.lt.${cutoffIso}`)
    .limit(MAX_EVENTS_PER_RUN);

  if (qErr) {
    return {
      ok: false,
      processed: 0,
      candidates: 0,
      totalDeletedFiles: 0,
      totalDeletedRecords: 0,
      totalRekognitionFaces: 0,
      errors: [{ eventId: "(query)", error: qErr.message }],
      durationMs: Date.now() - started,
      timedOut: false,
    };
  }

  // Belt & braces: re-validate the timestamp client-side.
  const expired: ExpiredEvent[] = (candidates ?? []).filter((e) => {
    const t =
      (e.expires_at ? Date.parse(e.expires_at) : NaN) ||
      (e.ends_at ? Date.parse(e.ends_at) : NaN);
    return Number.isFinite(t) && t < Date.parse(cutoffIso);
  });

  let timedOut = false;
  for (const ev of expired) {
    if (Date.now() > budgetUntil) {
      timedOut = true;
      break;
    }
    const evStart = Date.now();
    let rekFaces = 0;
    let deletedFiles = 0;
    let deletedRecords = 0;
    let evOk = true;
    const evErrors: string[] = [];

    try {
      // 1. Rekognition first (cost-leak prevention).
      try {
        rekFaces = await purgeRekognitionForEvent(ev.id);
      } catch (e) {
        evOk = false;
        const msg = (e as Error)?.message ?? String(e);
        evErrors.push(`rekognition: ${msg}`);
        errors.push({ eventId: ev.id, error: `rekognition: ${msg}` });
        // Skip R2/DB so we retry next run.
        throw e;
      }

      // 2. R2 objects under events/{id}/ only.
      const creds = await loadStudioR2Creds(ev.studio_id);
      if (creds) {
        const r = await purgeR2ForEvent(ev.id, creds, budgetUntil);
        deletedFiles = r.deleted;
        if (r.remaining) {
          // Don't mark cleanup_completed_at — let next run finish.
          evErrors.push("r2: budget reached, will resume next run");
        }
      }

      // 3. DB rows scoped strictly by event_id.
      deletedRecords = await purgeDbForEvent(ev.id);

      // 4. Mark complete only if R2 fully drained.
      const r2Done = !evErrors.some((m) => m.startsWith("r2: budget"));
      if (r2Done) {
        const { error: upErr } = await supabaseAdmin
          .from("events")
          .update({ cleanup_completed_at: new Date().toISOString() })
          .eq("id", ev.id);
        if (upErr) {
          evErrors.push(`mark complete: ${upErr.message}`);
          errors.push({ eventId: ev.id, error: `mark: ${upErr.message}` });
        }
      }
    } catch (e) {
      evOk = false;
      const msg = (e as Error)?.message ?? String(e);
      if (!evErrors.length) evErrors.push(msg);
      if (!errors.some((x) => x.eventId === ev.id)) {
        errors.push({ eventId: ev.id, error: msg });
      }
    }

    totalDeletedFiles += deletedFiles;
    totalDeletedRecords += deletedRecords;
    totalRekognitionFaces += rekFaces;
    processed++;

    try {
      await supabaseAdmin.from("event_cleanup_runs").insert([
        {
          event_id: ev.id,
          studio_id: ev.studio_id,
          deleted_files_count: deletedFiles,
          deleted_records_count: deletedRecords,
          rekognition_faces_deleted: rekFaces,
          duration_ms: Date.now() - evStart,
          ok: evOk && evErrors.length === 0,
          errors: evErrors as unknown as object,
        },
      ] as never);
    } catch (e) {
      console.warn("[event-cleanup] log insert failed", e);
    }
  }

  const result: EventCleanupResult = {
    ok: errors.length === 0,
    processed,
    candidates: expired.length,
    totalDeletedFiles,
    totalDeletedRecords,
    totalRekognitionFaces,
    errors,
    durationMs: Date.now() - started,
    timedOut,
  };
  console.info("[event-cleanup] done", result);
  return result;
}
