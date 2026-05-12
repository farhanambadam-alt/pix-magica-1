// AWS Rekognition helpers — per-studio, collection-based face indexing & search.
// Server-only. Reads credentials lazily inside the factory so Worker env binding works.
//
// Collection-per-studio strategy
// ──────────────────────────────
// Every studio gets its own Rekognition collection: `pixmagic-studio-{studioId}`.
// All face indexing, searching, and deletion is scoped to that collection, so it
// is **physically impossible** for a guest scanning at Studio A's event to match
// a face that was indexed by Studio B. The mapping is also persisted in the
// `rekognition_config` table for observability.
import {
  RekognitionClient,
  CreateCollectionCommand,
  IndexFacesCommand,
  SearchFacesByImageCommand,
  DeleteFacesCommand,
  DetectFacesCommand,
  type FaceRecord,
  type FaceMatch,
  type FaceDetail,
} from "@aws-sdk/client-rekognition";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

let _client: RekognitionClient | null = null;

/** Lazy factory — credentials are read on first call, NOT at module load. */
export function rekognition(): RekognitionClient {
  if (_client) return _client;

  // Strip whitespace AND invisible unicode (zero-width space, BOM, etc.)
  // that often sneak in when secrets are pasted from docs / chat.
  const clean = (v: string | undefined) =>
    v?.replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200D\uFEFF\s]/g, "") || "";
  const region = clean(process.env.AWS_REGION);
  const accessKeyId = clean(process.env.AWS_ACCESS_KEY_ID);
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY?.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();

  if (!region || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "AWS credentials missing — set AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY as Lovable secrets. Do NOT add AWS_SESSION_TOKEN — this project uses a permanent IAM user.",
    );
  }

  _client = new RekognitionClient({
    region,
    credentials: { accessKeyId, secretAccessKey },
  });
  return _client;
}

/** Compute the deterministic per-studio collection id. */
export function collectionIdForStudio(studioId: string): string {
  // Rekognition allows [a-zA-Z0-9_.-], max 255 chars. UUIDs satisfy this.
  return `pixmagic-studio-${studioId}`;
}

// In-memory cache so we only call CreateCollection once per Worker instance
// per studio. CreateCollection is idempotent at the API level (we ignore
// ResourceAlreadyExistsException) but skipping the round-trip is cheaper.
const _ensuredCollections = new Set<string>();

/**
 * Ensure the per-studio collection exists in AWS, and that we have a row in
 * `rekognition_config` mapping (studio_id → collection_id) for visibility.
 * Idempotent and safe to call on every request.
 */
export async function ensureCollectionForStudio(
  studioId: string,
): Promise<string> {
  const id = collectionIdForStudio(studioId);
  if (_ensuredCollections.has(id)) return id;

  try {
    await rekognition().send(new CreateCollectionCommand({ CollectionId: id }));
  } catch (e) {
    const err = e as { name?: string };
    if (
      err?.name !== "ResourceAlreadyExistsException" &&
      err?.name !== "AccessDeniedException"
    ) {
      throw e;
    }
  }

  // Persist mapping (best-effort — failure here must not block face ops).
  try {
    const { data: existing } = await supabaseAdmin
      .from("rekognition_config")
      .select("id")
      .eq("studio_id", studioId)
      .maybeSingle();
    if (!existing) {
      await supabaseAdmin
        .from("rekognition_config")
        .insert({ studio_id: studioId, collection_id: id });
    }
  } catch (e) {
    console.warn("[rekognition] could not persist collection mapping", e);
  }

  _ensuredCollections.add(id);
  return id;
}

/**
 * Compatibility helper for legacy callers — resolves the configured collection
 * for a studio. Always per-studio now; takes a required studioId.
 */
export async function configuredCollectionId(
  studioId: string,
): Promise<string> {
  return ensureCollectionForStudio(studioId);
}

export async function indexPhotoFaces(opts: {
  studioId: string;
  imageBytes: Uint8Array;
  externalImageId: string;
}): Promise<FaceRecord[]> {
  const collectionId = await ensureCollectionForStudio(opts.studioId);
  const out = await rekognition().send(
    new IndexFacesCommand({
      CollectionId: collectionId,
      Image: { Bytes: opts.imageBytes },
      ExternalImageId: opts.externalImageId,
      DetectionAttributes: ["DEFAULT"],
      MaxFaces: 50,
      QualityFilter: "AUTO",
    }),
  );
  return out.FaceRecords || [];
}

export async function searchByImage(opts: {
  studioId: string;
  imageBytes: Uint8Array;
  threshold?: number;
  maxFaces?: number;
}): Promise<FaceMatch[]> {
  const collectionId = await ensureCollectionForStudio(opts.studioId);
  const out = await rekognition().send(
    new SearchFacesByImageCommand({
      CollectionId: collectionId,
      Image: { Bytes: opts.imageBytes },
      FaceMatchThreshold: opts.threshold ?? 80,
      MaxFaces: opts.maxFaces ?? 50,
      QualityFilter: "AUTO",
    }),
  );
  return out.FaceMatches || [];
}

/**
 * Detect faces in an image WITHOUT touching any collection. Used as a
 * pre-flight on selfies to (a) reject multi-face shots and (b) read quality
 * (Confidence + Sharpness) before deciding whether to enroll.
 */
export async function detectFaceQuality(
  imageBytes: Uint8Array,
): Promise<FaceDetail[]> {
  const out = await rekognition().send(
    new DetectFacesCommand({
      Image: { Bytes: imageBytes },
      Attributes: ["DEFAULT"], // includes Quality.Sharpness + Confidence
    }),
  );
  return out.FaceDetails || [];
}

/**
 * Index a single selfie face into the per-studio collection and return the
 * resulting FaceId. Caller must have already validated quality. Returns null
 * if Rekognition rejects the face (e.g. quality filter).
 */
export async function indexSelfieFace(opts: {
  studioId: string;
  imageBytes: Uint8Array;
  externalImageId: string;
}): Promise<{ faceId: string; confidence: number } | null> {
  const collectionId = await ensureCollectionForStudio(opts.studioId);
  const out = await rekognition().send(
    new IndexFacesCommand({
      CollectionId: collectionId,
      Image: { Bytes: opts.imageBytes },
      ExternalImageId: opts.externalImageId,
      DetectionAttributes: ["DEFAULT"],
      MaxFaces: 1,
      QualityFilter: "HIGH",
    }),
  );
  const rec = (out.FaceRecords || [])[0];
  const fid = rec?.Face?.FaceId;
  const conf = rec?.Face?.Confidence;
  if (!fid || conf == null) return null;
  return { faceId: fid, confidence: conf };
}

export async function deleteFaceIds(
  studioId: string,
  faceIds: string[],
): Promise<void> {
  if (faceIds.length === 0) return;
  const collectionId = await ensureCollectionForStudio(studioId);
  await rekognition().send(
    new DeleteFacesCommand({ CollectionId: collectionId, FaceIds: faceIds }),
  );
}
