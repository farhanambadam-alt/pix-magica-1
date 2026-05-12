// Production-grade per-identifier rate limiter backed by Postgres.
// Uses an indexed window count over `request_logs` — never scans full table.

import { getRequestHeader, getRequestIP } from "@tanstack/react-start/server";
import { supabaseAdmin } from "./supabase-admin.server";

export class RateLimitError extends Error {
  status = 429 as const;
  retryAfterSec: number;
  constructor(retryAfterSec: number) {
    super(`Rate limit exceeded. Try again in ${retryAfterSec}s.`);
    this.retryAfterSec = retryAfterSec;
  }
}

/** Resolve a stable identifier: guest_id → device cookie → IP. */
export function resolveIdentifier(opts?: {
  guestId?: string | null;
  deviceToken?: string | null;
}): string {
  if (opts?.guestId) return `guest:${opts.guestId}`;
  if (opts?.deviceToken) return `device:${opts.deviceToken}`;
  try {
    const ip =
      getRequestIP({ xForwardedFor: true }) ||
      getRequestHeader("x-forwarded-for") ||
      getRequestHeader("cf-connecting-ip") ||
      "unknown";
    return `ip:${ip}`;
  } catch {
    return "ip:unknown";
  }
}

/**
 * Enforces `max` requests per `windowSec` for `identifier` on `endpoint`.
 * Throws RateLimitError when exceeded. Logs the request when allowed.
 */
export async function enforceRateLimit(args: {
  identifier: string;
  endpoint: string;
  max?: number;
  windowSec?: number;
}): Promise<void> {
  const max = args.max ?? 10;
  const windowSec = args.windowSec ?? 60;
  const since = new Date(Date.now() - windowSec * 1000).toISOString();

  // Indexed count via (identifier, endpoint, created_at desc).
  const { count, error } = await supabaseAdmin
    .from("request_logs")
    .select("id", { count: "exact", head: true })
    .eq("identifier", args.identifier)
    .eq("endpoint", args.endpoint)
    .gte("created_at", since);

  if (error) {
    // Fail-open on infra errors — do not block legitimate traffic.
    console.error("[rate-limit] count failed", error.message);
    return;
  }

  if ((count ?? 0) >= max) {
    throw new RateLimitError(windowSec);
  }

  // Record this request (fire-and-forget semantics, but awaited for consistency).
  const { error: insErr } = await supabaseAdmin
    .from("request_logs")
    .insert({ identifier: args.identifier, endpoint: args.endpoint });
  if (insErr) console.error("[rate-limit] log insert failed", insErr.message);
}
