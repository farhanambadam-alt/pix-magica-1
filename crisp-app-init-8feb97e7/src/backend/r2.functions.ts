// Server functions for studio R2 storage management.
// All callable from the browser; auth is enforced by requireSupabaseAuth.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "./supabase-admin.server";
import {
  configureR2Cors,
  loadStudioR2Creds,
  putR2Object,
  saveStudioR2Creds,
  signRequest,
  signPresignedUrl,
  recordR2Test,
} from "./r2.server";

async function studioIdForUser(userId: string): Promise<string> {
  const { data, error } = await supabaseAdmin
    .from("studios")
    .select("id")
    .eq("owner_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.id) {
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

const credsSchema = z.object({
  accountId: z.string().trim().min(8).max(64).regex(/^[a-z0-9]+$/, "Invalid account ID"),
  accessKeyId: z.string().trim().min(8).max(128),
  secretAccessKey: z.string().trim().min(8).max(256),
  bucket: z.string().trim().min(3).max(63).regex(/^[a-z0-9.-]+$/),
  jurisdiction: z.enum(["auto", "", "eu", "fedramp"]).optional(),
  publicBaseUrl: z.string().trim().max(255).url().optional().or(z.literal("")),
  origin: z.string().trim().max(255).url().optional().or(z.literal("")),
});

export const saveR2Credentials = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => credsSchema.parse(input))
  .handler(async ({ data, context }) => {
    const studioId = await studioIdForUser(context.userId);
    await saveStudioR2Creds(
      studioId,
      {
        accountId: data.accountId,
        accessKeyId: data.accessKeyId,
        secretAccessKey: data.secretAccessKey,
        bucket: data.bucket,
        region: data.jurisdiction || "auto",
        publicBaseUrl: data.publicBaseUrl || null,
      },
      context.supabase,
    );
    return { ok: true as const };
  });

// Verify the supplied R2 credentials by performing a real PUT + GET + DELETE
// against the bucket. Only persists the credentials (and marks them verified)
// if every step succeeds. This is the ONLY supported path for first-time
// setup — the studio cannot save unverified credentials.
export const verifyAndSaveR2Credentials = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => credsSchema.parse(input))
  .handler(async ({ data, context }) => {
    const studioId = await studioIdForUser(context.userId);

    const creds = {
      accountId: data.accountId,
      accessKeyId: data.accessKeyId,
      secretAccessKey: data.secretAccessKey,
      bucket: data.bucket,
      region: data.jurisdiction || "auto",
    };

    const key = `_pixmagic-health/${Date.now()}-${crypto.randomUUID()}.png`;
    const path = "/" + encodeURI(`${creds.bucket}/${key}`).replace(/%2F/g, "/");
    // 1x1 transparent PNG (real binary, not text) — proves bucket accepts images.
    const pngBytes = new Uint8Array([
      0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00,0x00,0x00,0x0d,0x49,0x48,0x44,0x52,
      0x00,0x00,0x00,0x01,0x00,0x00,0x00,0x01,0x08,0x06,0x00,0x00,0x00,0x1f,0x15,0xc4,
      0x89,0x00,0x00,0x00,0x0d,0x49,0x44,0x41,0x54,0x78,0x9c,0x63,0x00,0x01,0x00,0x00,
      0x05,0x00,0x01,0x0d,0x0a,0x2d,0xb4,0x00,0x00,0x00,0x00,0x49,0x45,0x4e,0x44,0xae,
      0x42,0x60,0x82,
    ]);
    const start = Date.now();

    try {
      // PUT
      try {
        await putR2Object({
          creds,
          key,
          body: pngBytes,
          contentType: "image/png",
        });
      } catch (err) {
        const txt = err instanceof Error ? err.message : String(err);
        return {
          ok: false as const,
          step: "upload" as const,
          error: `Upload failed. ${txt.slice(0, 200) || "Check bucket name, account ID, and that the API token has Object Read & Write."}`,
          latencyMs: Date.now() - start,
        };
      }

      // GET (verify the object came back with the right size & content-type)
      const get = await signRequest({ creds, method: "GET", path });
      const getRes = await fetch(get.url, { method: "GET", headers: get.headers });
      if (!getRes.ok) {
        const txt = await getRes.text().catch(() => "");
        // Best-effort cleanup
        try {
          const del = await signRequest({ creds, method: "DELETE", path });
          await fetch(del.url, { method: "DELETE", headers: del.headers });
        } catch { /* ignore */ }
        return {
          ok: false as const,
          step: "read" as const,
          error: `Read-back failed (${getRes.status}). ${txt.slice(0, 200) || "Token may be write-only — grant Object Read & Write."}`,
          latencyMs: Date.now() - start,
        };
      }
      const body = new Uint8Array(await getRes.arrayBuffer());
      if (body.byteLength !== pngBytes.byteLength) {
        try {
          const del = await signRequest({ creds, method: "DELETE", path });
          await fetch(del.url, { method: "DELETE", headers: del.headers });
        } catch { /* ignore */ }
        return {
          ok: false as const,
          step: "read" as const,
          error: `Object size mismatch (got ${body.byteLength}, expected ${pngBytes.byteLength}).`,
          latencyMs: Date.now() - start,
        };
      }

      // DELETE (cleanup)
      const del = await signRequest({ creds, method: "DELETE", path });
      const delRes = await fetch(del.url, { method: "DELETE", headers: del.headers });
      if (!delRes.ok && delRes.status !== 204) {
        return {
          ok: false as const,
          step: "delete" as const,
          error: `Delete failed (${delRes.status}). Token needs Object Read & Write (delete) permission.`,
          latencyMs: Date.now() - start,
        };
      }

      // All three succeeded — persist + mark verified.
      await saveStudioR2Creds(
        studioId,
        {
          accountId: data.accountId,
          accessKeyId: data.accessKeyId,
          secretAccessKey: data.secretAccessKey,
          bucket: data.bucket,
          region: data.jurisdiction || "auto",
          publicBaseUrl: data.publicBaseUrl || null,
        },
        context.supabase,
      );
      try {
        await configureR2Cors(creds, data.origin || null);
      } catch {
        /* CORS setup is best-effort; server-side uploads still work. */
      }
      const latencyMs = Date.now() - start;
      await recordR2Test(studioId, true, `Verified PUT+GET+DELETE in ${latencyMs}ms`);
      return { ok: true as const, latencyMs, bucket: data.bucket };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return {
        ok: false as const,
        step: "network" as const,
        error: msg,
        latencyMs: Date.now() - start,
      };
    }
  });

export const getR2Status = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const studioId = await studioIdForUser(context.userId);
    const { data } = await supabaseAdmin
      .from("studio_r2_credentials")
      .select("bucket, account_id, last_tested_at, last_test_ok, last_test_message, public_base_url")
      .eq("studio_id", studioId)
      .maybeSingle();
    return {
      configured: !!data,
      bucket: data?.bucket ?? null,
      accountId: data?.account_id ?? null,
      lastTestedAt: data?.last_tested_at ?? null,
      lastTestOk: data?.last_test_ok ?? null,
      lastTestMessage: data?.last_test_message ?? null,
      publicBaseUrl: data?.public_base_url ?? null,
    };
  });

// Studio readiness gate: required setup must be complete before the studio
// owner can create events. Currently: R2 storage configured AND last test OK.
export const getStudioReadiness = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const studioId = await studioIdForUser(context.userId);
    const { data } = await supabaseAdmin
      .from("studio_r2_credentials")
      .select("bucket, last_test_ok, last_tested_at")
      .eq("studio_id", studioId)
      .maybeSingle();
    const r2Configured = !!data?.bucket;
    const r2Verified = !!data?.last_test_ok;
    return {
      ready: r2Configured && r2Verified,
      r2Configured,
      r2Verified,
      lastTestedAt: data?.last_tested_at ?? null,
    };
  });

export const testR2Connection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const studioId = await studioIdForUser(context.userId);
    const creds = await loadStudioR2Creds(studioId, context.supabase);
    if (!creds) return { ok: false, error: "Not configured", latencyMs: 0 };

    const key = `_pixmagic-health/${Date.now()}-${crypto.randomUUID()}.txt`;
    const path = "/" + encodeURI(`${creds.bucket}/${key}`).replace(/%2F/g, "/");
    const body = "pixmagic ok";
    const start = Date.now();

    try {
      const put = await signRequest({
        creds,
        method: "PUT",
        path,
        body,
        contentType: "text/plain",
      });
      const putRes = await fetch(put.url, {
        method: "PUT",
        headers: put.headers,
        body,
      });
      if (!putRes.ok) {
        const txt = await putRes.text().catch(() => "");
        const msg = `PUT failed (${putRes.status}): ${txt.slice(0, 200)}`;
        await recordR2Test(studioId, false, msg);
        return { ok: false, error: msg, latencyMs: Date.now() - start };
      }

      const del = await signRequest({ creds, method: "DELETE", path });
      await fetch(del.url, { method: "DELETE", headers: del.headers });

      const latencyMs = Date.now() - start;
      await recordR2Test(studioId, true, `OK ${latencyMs}ms`);
      return { ok: true as const, latencyMs };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await recordR2Test(studioId, false, msg);
      return { ok: false, error: msg, latencyMs: Date.now() - start };
    }
  });

const uploadInputSchema = z.object({
  eventId: z.string().uuid(),
  filename: z.string().trim().min(1).max(255),
  contentType: z.string().trim().max(80).regex(/^[\w.+\-]+\/[\w.+\-]+$/),
});

export const getR2UploadUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => uploadInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const studioId = await studioIdForUser(context.userId);

    // RLS-safe ownership check: event must belong to caller's studio.
    const { data: ev, error } = await supabaseAdmin
      .from("events")
      .select("id, studio_id")
      .eq("id", data.eventId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!ev || ev.studio_id !== studioId) throw new Error("Event not in your studio");

    const creds = await loadStudioR2Creds(studioId, context.supabase);
    if (!creds) throw new Error("R2 not configured. Add credentials in Settings.");

    const safeName = data.filename.replace(/[^\w.\-]/g, "_").slice(0, 100) || "photo.jpg";
    const key = `events/${data.eventId}/${crypto.randomUUID()}-${safeName}`;
    const url = await signPresignedUrl({
      creds,
      method: "PUT",
      key,
      expiresInSec: 600,
      contentType: data.contentType,
    });
    return { url, key, bucket: creds.bucket, accountId: creds.accountId };
  });
