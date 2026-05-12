// Server-only helpers for Cloudflare R2 access using dependency-free SigV4.
// Each studio brings its own R2 account; the secret access key is encrypted
// at rest with CREDENTIAL_ENCRYPTION_KEY (or the legacy R2_ENCRYPTION_KEY).
// Decryption only
// happens here, on the server, never in the browser.

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const enc = new TextEncoder();

async function hmac(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey(
    "raw",
    key as ArrayBuffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", k, enc.encode(data));
}

async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === "string" ? enc.encode(data) : data;
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const hash = await crypto.subtle.digest("SHA-256", ab);
  return toHex(new Uint8Array(hash));
}

function toHex(buf: Uint8Array | ArrayBuffer): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function rfc3986(str: string): string {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
  );
}

export type R2Creds = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  region: string; // "auto" or jurisdiction marker: "eu" | "fedramp"
};

function endpointHost(accountId: string, jurisdiction?: string): string {
  const j = (jurisdiction ?? "").trim().toLowerCase();
  if (j && j !== "auto") return `${accountId}.${j}.r2.cloudflarestorage.com`;
  return `${accountId}.r2.cloudflarestorage.com`;
}

function s3Client(creds: R2Creds): S3Client {
  return new S3Client({
    region: "auto",
    endpoint: `https://${endpointHost(creds.accountId, creds.region)}`,
    forcePathStyle: true,
    credentials: {
      accessKeyId: creds.accessKeyId,
      secretAccessKey: creds.secretAccessKey,
    },
  });
}

export async function putR2Object(opts: {
  creds: R2Creds;
  key: string;
  body: Uint8Array | ArrayBuffer;
  contentType?: string;
}): Promise<void> {
  await s3Client(opts.creds).send(
    new PutObjectCommand({
      Bucket: opts.creds.bucket,
      Key: opts.key,
      Body: opts.body instanceof Uint8Array ? opts.body : new Uint8Array(opts.body),
      ContentType: opts.contentType,
    }),
  );
}

/** HEAD an R2 object — returns size + content-type, or null if missing. */
export async function headR2Object(opts: {
  creds: R2Creds;
  key: string;
}): Promise<{ size: number; contentType?: string } | null> {
  try {
    const res = await s3Client(opts.creds).send(
      new HeadObjectCommand({ Bucket: opts.creds.bucket, Key: opts.key }),
    );
    return {
      size: Number(res.ContentLength ?? 0),
      contentType: res.ContentType,
    };
  } catch (e) {
    const code = (e as { name?: string; $metadata?: { httpStatusCode?: number } })
      ?.$metadata?.httpStatusCode;
    if (code === 404 || (e as { name?: string })?.name === "NotFound") return null;
    throw e;
  }
}

/** Download an R2 object as bytes. */
export async function getR2ObjectBytes(opts: {
  creds: R2Creds;
  key: string;
}): Promise<Uint8Array> {
  const res = await s3Client(opts.creds).send(
    new GetObjectCommand({ Bucket: opts.creds.bucket, Key: opts.key }),
  );
  const body = res.Body as { transformToByteArray?: () => Promise<Uint8Array> };
  if (!body?.transformToByteArray) throw new Error("R2 GET returned no body");
  return body.transformToByteArray();
}

/** Delete a single R2 object. Best-effort; throws on real errors. */
export async function deleteR2Object(opts: {
  creds: R2Creds;
  key: string;
}): Promise<void> {
  await s3Client(opts.creds).send(
    new DeleteObjectCommand({ Bucket: opts.creds.bucket, Key: opts.key }),
  );
}

/** List object keys under a prefix (paged). Capped at `max`. */
export async function listR2Objects(opts: {
  creds: R2Creds;
  prefix: string;
  max?: number;
}): Promise<Array<{ key: string; size: number; lastModified?: Date }>> {
  const max = opts.max ?? 1000;
  const out: Array<{ key: string; size: number; lastModified?: Date }> = [];
  let token: string | undefined;
  while (out.length < max) {
    const res = await s3Client(opts.creds).send(
      new ListObjectsV2Command({
        Bucket: opts.creds.bucket,
        Prefix: opts.prefix,
        ContinuationToken: token,
        MaxKeys: Math.min(1000, max - out.length),
      }),
    );
    for (const o of res.Contents ?? []) {
      if (!o.Key) continue;
      out.push({
        key: o.Key,
        size: Number(o.Size ?? 0),
        lastModified: o.LastModified,
      });
    }
    if (!res.IsTruncated || !res.NextContinuationToken) break;
    token = res.NextContinuationToken;
  }
  return out;
}

export async function configureR2Cors(creds: R2Creds, origin?: string | null): Promise<void> {
  const allowedOrigins = Array.from(
    new Set(
      [origin, "http://localhost:3000", "http://localhost:5173"].filter(
        (x): x is string => !!x && /^https?:\/\//.test(x),
      ),
    ),
  );
  if (allowedOrigins.length === 0) return;

  await s3Client(creds).send(
    new PutBucketCorsCommand({
      Bucket: creds.bucket,
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedOrigins: allowedOrigins,
            AllowedMethods: ["PUT", "GET", "HEAD"],
            AllowedHeaders: ["*"],
            ExposeHeaders: ["ETag"],
            MaxAgeSeconds: 3600,
          },
        ],
      },
    }),
  );
}

/**
 * Sign an S3 (R2) request with AWS SigV4. Returns headers to attach.
 * Supports optional UNSIGNED-PAYLOAD for presigned URLs (use signPresignedUrl instead).
 */
export async function signRequest(opts: {
  creds: R2Creds;
  method: "GET" | "PUT" | "DELETE" | "HEAD" | "POST";
  path: string; // must start with /
  body?: Uint8Array | string;
  contentType?: string;
}): Promise<{ url: string; headers: Record<string, string> }> {
  const { creds, method, path } = opts;
  const host = endpointHost(creds.accountId, creds.region);
  const service = "s3";
  const region = "auto";
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);

  const bodyBytes =
    typeof opts.body === "string"
      ? enc.encode(opts.body)
      : (opts.body ?? new Uint8Array());
  const payloadHash = await sha256Hex(bodyBytes);

  const headers: Record<string, string> = {
    host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  if (opts.contentType) headers["content-type"] = opts.contentType;

  const signedHeaderNames = Object.keys(headers).sort();
  const canonicalHeaders =
    signedHeaderNames.map((h) => `${h}:${headers[h].trim()}`).join("\n") + "\n";
  const signedHeaders = signedHeaderNames.join(";");

  const canonicalRequest = [
    method,
    path,
    "", // no query
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = await hmac(enc.encode(`AWS4${creds.secretAccessKey}`), dateStamp);
  const kRegion = await hmac(kDate, region);
  const kService = await hmac(kRegion, service);
  const kSigning = await hmac(kService, "aws4_request");
  const signature = toHex(await hmac(kSigning, stringToSign));

  const authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    url: `https://${host}${path}`,
    headers: { ...headers, authorization },
  };
}

/**
 * Generate a presigned PUT URL valid for `expiresInSec` seconds.
 */
export async function signPresignedUrl(opts: {
  creds: R2Creds;
  method: "PUT" | "GET";
  key: string; // object key without leading slash
  expiresInSec?: number;
  contentType?: string;
}): Promise<string> {
  const command =
    opts.method === "PUT"
      ? new PutObjectCommand({
          Bucket: opts.creds.bucket,
          Key: opts.key,
          ContentType: opts.contentType,
        })
      : new GetObjectCommand({ Bucket: opts.creds.bucket, Key: opts.key });

  return getSignedUrl(s3Client(opts.creds), command, {
    expiresIn: opts.expiresInSec ?? 600,
  });
}

/**
 * Decrypt the studio's R2 secret_access_key using pgcrypto and the Lovable
 * R2_ENCRYPTION_KEY secret. Returns full creds ready for SigV4.
 */
export async function loadStudioR2Creds(
  studioId: string,
  client: SupabaseClient<Database> = supabaseAdmin,
): Promise<R2Creds | null> {
  const key = process.env.CREDENTIAL_ENCRYPTION_KEY ?? process.env.R2_ENCRYPTION_KEY;
  if (!key) throw new Error("CREDENTIAL_ENCRYPTION_KEY not configured");

  // Read encrypted row + decrypt the secret in one round trip.
  const { data, error } = await client.rpc("decrypt_r2_secret", {
    _studio_id: studioId,
    _key: key,
  });
  if (error) throw new Error(error.message);
  if (!data || (Array.isArray(data) && data.length === 0)) return null;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.secret_access_key) return null;
  const r = row as {
    account_id: string;
    access_key_id: string;
    secret_access_key: string;
    bucket: string;
    region: string | null;
  };
  return {
    accountId: r.account_id,
    accessKeyId: r.access_key_id,
    secretAccessKey: r.secret_access_key,
    bucket: r.bucket,
    region: r.region || "auto",
  };
}

/**
 * Encrypt and upsert R2 credentials for a studio.
 */
export async function saveStudioR2Creds(
  studioId: string,
  input: {
    accountId: string;
    accessKeyId: string;
    secretAccessKey: string;
    bucket: string;
    region?: string;
    publicBaseUrl?: string | null;
  },
  client: SupabaseClient<Database> = supabaseAdmin,
): Promise<void> {
  const key = process.env.CREDENTIAL_ENCRYPTION_KEY ?? process.env.R2_ENCRYPTION_KEY;
  if (!key) throw new Error("CREDENTIAL_ENCRYPTION_KEY not configured");

  const { error } = await client.rpc("upsert_r2_credentials", {
    _studio_id: studioId,
    _account_id: input.accountId,
    _access_key_id: input.accessKeyId,
    _secret_access_key: input.secretAccessKey,
    _bucket: input.bucket,
    _region: input.region ?? "auto",
    _public_base_url: (input.publicBaseUrl ?? "") as string,
    _key: key,
  });
  if (error) throw new Error(error.message);
}

export async function recordR2Test(
  studioId: string,
  ok: boolean,
  message: string,
): Promise<void> {
  await supabaseAdmin
    .from("studio_r2_credentials")
    .update({
      last_tested_at: new Date().toISOString(),
      last_test_ok: ok,
      last_test_message: message,
    })
    .eq("studio_id", studioId);
}
