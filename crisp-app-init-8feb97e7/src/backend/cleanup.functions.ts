import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { runCleanupOrphans } from "@/backend/cleanup.server";

export type CleanupRun = {
  id: string;
  ran_at: string;
  scanned: number;
  deleted: number;
  duration_ms: number;
  errorsJson: string;
  errorCount: number;
};

export type CleanupTriggerResult = {
  status: number;
  ok: boolean;
  tookMs: number;
  responseJson: string;
};

/**
 * List the most recent cleanup-cron runs. Reads via the service-role client
 * because `cleanup_runs` is RLS-locked away from clients. No PII in this table.
 */
export const listCleanupRuns = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<CleanupRun[]> => {
    const { data, error } = await supabaseAdmin
      .from("cleanup_runs")
      .select("id, ran_at, scanned, deleted, duration_ms, errors")
      .order("ran_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => {
      const errs = r.errors as unknown;
      const count = Array.isArray(errs) ? errs.length : 0;
      return {
        id: r.id as string,
        ran_at: r.ran_at as string,
        scanned: (r.scanned as number) ?? 0,
        deleted: (r.deleted as number) ?? 0,
        duration_ms: (r.duration_ms as number) ?? 0,
        errorsJson: JSON.stringify(errs ?? []),
        errorCount: count,
      };
    });
  });

/**
 * Manually trigger the orphan cleanup. Runs the cleanup logic in-process
 * (no HTTP loopback) to avoid Cloudflare 522 timeouts on long jobs. Auth is
 * enforced by requireSupabaseAuth middleware.
 */
export const triggerCleanupNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<CleanupTriggerResult> => {
    const started = Date.now();
    try {
      const result = await runCleanupOrphans();
      const tookMs = Date.now() - started;
      return {
        status: result.ok ? 200 : 500,
        ok: result.ok,
        tookMs,
        responseJson: JSON.stringify(result),
      };
    } catch (e) {
      const tookMs = Date.now() - started;
      const message = (e as Error)?.message ?? String(e);
      return {
        status: 500,
        ok: false,
        tookMs,
        responseJson: JSON.stringify({ ok: false, error: message }),
      };
    }
  });
