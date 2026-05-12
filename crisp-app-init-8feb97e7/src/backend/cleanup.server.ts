import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  loadStudioR2Creds,
  listR2Objects,
  deleteR2Object,
} from "@/backend/r2.server";

const PAGE_SIZE = 200;
const MAX_EVENTS_PER_RUN = 300;
const MAX_RUNTIME_MS = 25_000;
export const ADVISORY_LOCK_KEY = 778899123;

export type CleanupResult =
  | {
      ok: true;
      skipped: true;
    }
  | {
      ok: true;
      skipped?: false;
      eventsTotal: number;
      eventsProcessed: number;
      scanned: number;
      deleted: number;
      errors: Array<{ eventId: string; error: string }>;
      duration: number;
      tookMs: number;
      timedOut: boolean;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Inspect the most recent 3 cleanup_runs records. If ALL three are unhealthy
 * (errors[] non-empty OR skipped=true), emit a high-priority console.error
 * so it shows up in worker logs. No external alerting service.
 */
export async function checkConsecutiveFailures(): Promise<void> {
  try {
    const { data, error } = await supabaseAdmin
      .from("cleanup_runs")
      .select("id, ran_at, scanned, deleted, errors, skipped, duration_ms")
      .order("ran_at", { ascending: false })
      .limit(3);
    if (error) {
      console.warn("[cron.cleanup-orphans] alert check query failed", error);
      return;
    }
    const rows = data ?? [];
    if (rows.length < 3) return;
    const unhealthy = rows.every((r) => {
      const errs = (r as { errors?: unknown }).errors;
      const errCount = Array.isArray(errs) ? errs.length : 0;
      const skipped = Boolean((r as { skipped?: boolean }).skipped);
      return errCount > 0 || skipped;
    });
    if (unhealthy) {
      console.error(
        "[cron.cleanup-orphans] ALERT: 3 consecutive unhealthy runs",
        {
          severity: "high",
          runs: rows.map((r) => ({
            id: (r as { id: string }).id,
            ran_at: (r as { ran_at: string }).ran_at,
            scanned: (r as { scanned: number }).scanned,
            deleted: (r as { deleted: number }).deleted,
            duration_ms: (r as { duration_ms: number }).duration_ms,
            skipped: Boolean((r as { skipped?: boolean }).skipped),
            errorCount: Array.isArray((r as { errors?: unknown }).errors)
              ? ((r as { errors: unknown[] }).errors).length
              : 0,
          })),
        },
      );
    }
  } catch (e) {
    console.warn("[cron.cleanup-orphans] alert check threw", e);
  }
}

/**
 * Run the orphan-photo cleanup in-process. Acquires an advisory lock, scans
 * R2 for objects not referenced in event_photos, deletes those older than the
 * safety window, and persists a row in cleanup_runs. Always releases the lock.
 *
 * This is the SINGLE implementation; both the public cron HTTP handler and the
 * authenticated "Run cleanup now" admin trigger call it directly so we never
 * loop a request back through the edge (which caused HTTP 522 timeouts).
 */
export async function runCleanupOrphans(): Promise<CleanupResult> {
  const minAgeMinutes = 30;
  const cutoff = Date.now() - minAgeMinutes * 60_000;
  const started = Date.now();

  // Concurrency lock via SQL wrapper (no fallback)
  let lockAcquired = false;
  try {
    const { data, error } = await supabaseAdmin.rpc(
      "try_lock" as never,
      { key: ADVISORY_LOCK_KEY } as never,
    );
    if (error) {
      console.error("[cron.cleanup-orphans] try_lock failed", error);
      return { ok: false, error: "lock_unavailable" };
    }
    lockAcquired = Boolean(data);
  } catch (e) {
    console.error("[cron.cleanup-orphans] try_lock threw", e);
    return { ok: false, error: "lock_unavailable" };
  }

  if (!lockAcquired) {
    try {
      await supabaseAdmin.from("cleanup_runs").insert([
        {
          scanned: 0,
          deleted: 0,
          errors: [] as unknown as object,
          duration_ms: 0,
          skipped: true,
        },
      ] as never);
    } catch (e) {
      console.warn("[cron.cleanup-orphans] skip log insert failed", e);
    }
    await checkConsecutiveFailures();
    return { ok: true, skipped: true };
  }

  try {
    let scanned = 0;
    let deleted = 0;
    let eventsProcessed = 0;
    const errors: Array<{ eventId: string; error: string }> = [];
    const credsCache = new Map<
      string,
      Awaited<ReturnType<typeof loadStudioR2Creds>>
    >();

    const events: Array<{ id: string; studio_id: string }> = [];
    let from = 0;
    let totalEvents = 0;
    while (events.length < MAX_EVENTS_PER_RUN) {
      const to = from + PAGE_SIZE - 1;
      const { data: page, error } = await supabaseAdmin
        .from("events")
        .select("id, studio_id")
        .range(from, to);
      if (error) {
        console.error("[cron.cleanup-orphans] events query failed", error);
        errors.push({ eventId: "(query)", error: error.message });
        break;
      }
      if (!page || page.length === 0) break;
      events.push(...page);
      totalEvents += page.length;
      if (page.length < PAGE_SIZE) break;
      from += PAGE_SIZE;
    }
    const eventsToProcess = events.slice(0, MAX_EVENTS_PER_RUN);

    let timedOut = false;
    for (const ev of eventsToProcess) {
      if (Date.now() - started > MAX_RUNTIME_MS) {
        timedOut = true;
        break;
      }
      try {
        let creds = credsCache.get(ev.studio_id);
        if (creds === undefined) {
          creds = await loadStudioR2Creds(ev.studio_id);
          credsCache.set(ev.studio_id, creds);
        }
        if (!creds) continue;

        const objs = await listR2Objects({
          creds,
          prefix: `events/${ev.id}/`,
          max: 5000,
        });
        if (objs.length === 0) {
          eventsProcessed++;
          continue;
        }
        scanned += objs.length;

        const { data: rows } = await supabaseAdmin
          .from("event_photos")
          .select("r2_key, thumb_r2_key")
          .eq("event_id", ev.id);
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
        for (const o of orphans) {
          try {
            await deleteR2Object({ creds, key: o.key });
            deleted++;
          } catch (e) {
            console.warn("[cron.cleanup-orphans] delete failed", {
              eventId: ev.id,
              key: o.key,
              error: (e as Error)?.message,
            });
          }
        }
        eventsProcessed++;
      } catch (e) {
        errors.push({
          eventId: ev.id,
          error: (e as Error)?.message ?? String(e),
        });
      }
    }

    const duration = Date.now() - started;

    try {
      await supabaseAdmin.from("cleanup_runs").insert([
        {
          scanned,
          deleted,
          errors: errors as unknown as object,
          duration_ms: duration,
          skipped: false,
        },
      ] as never);
    } catch (e) {
      console.warn("[cron.cleanup-orphans] log insert failed", e);
    }
    await checkConsecutiveFailures();

    const result = {
      ok: true as const,
      skipped: false as const,
      eventsTotal: totalEvents,
      eventsProcessed,
      scanned,
      deleted,
      errors,
      duration,
      tookMs: duration,
      timedOut,
    };
    console.info("[cron.cleanup-orphans] done", result);
    return result;
  } finally {
    try {
      const { error } = await supabaseAdmin.rpc(
        "try_unlock" as never,
        { key: ADVISORY_LOCK_KEY } as never,
      );
      if (error) {
        console.warn("[cron.cleanup-orphans] try_unlock failed", error);
      }
    } catch (e) {
      console.warn("[cron.cleanup-orphans] try_unlock threw", e);
    }
  }
}
