import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "node:crypto";
import { runCleanupOrphans } from "@/backend/cleanup.server";

function safeEq(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/**
 * Scheduled orphan-cleanup endpoint. Auth via x-cron-secret (timing-safe);
 * delegates to the shared in-process runner.
 */
export const Route = createFileRoute("/api/public/hooks/cleanup-orphan-photos")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const provided = request.headers.get("x-cron-secret") ?? "";
        const expected = process.env.CRON_SECRET ?? "";
        if (!expected || !provided || !safeEq(provided, expected)) {
          return new Response(
            JSON.stringify({ ok: false, error: "unauthorized" }),
            { status: 401, headers: { "Content-Type": "application/json" } },
          );
        }

        const result = await runCleanupOrphans();
        const status = result.ok ? 200 : 500;
        return new Response(JSON.stringify(result), {
          status,
          headers: { "Content-Type": "application/json" },
        });
      },
    },
  },
});
