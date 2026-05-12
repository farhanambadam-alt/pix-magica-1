// Server-only helpers for AWS Rekognition face indexing.
// MUST NOT be imported from any client-reachable module. Only `.functions.ts`
// files (which the build RPC-stubs in client bundles) or other `.server.ts`
// files may import this.

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { loadStudioR2Creds, signPresignedUrl } from "./r2.server";
import {
  collectionIdForStudio,
  indexPhotoFaces,
  deleteFaceIds,
} from "./rekognition.server";

// Fetch the original photo bytes from R2 using a short-lived signed GET.
async function fetchPhotoBytes(
  studioId: string,
  r2Key: string,
): Promise<Uint8Array> {
  const creds = await loadStudioR2Creds(studioId);
  if (!creds) throw new Error("R2 credentials not configured for this studio");
  const url = await signPresignedUrl({
    creds,
    method: "GET",
    key: r2Key,
    expiresInSec: 300,
  });
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(
      `Could not download photo from R2 (${res.status} ${res.statusText})`,
    );
  }
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Index (or re-index) a single photo's faces in Rekognition.
 * Reads bytes from R2 server-side. Updates `processing_status` and writes
 * `photo_faces` rows.
 */
export async function indexPhotoById(photoId: string): Promise<{
  status: "completed" | "no_faces" | "failed";
  faces: number;
  error?: string;
}> {
  const { data: photo, error: pErr } = await supabaseAdmin
    .from("event_photos")
    .select("id, event_id, studio_id, r2_key, process_attempts")
    .eq("id", photoId)
    .maybeSingle();
  if (pErr) throw new Error(pErr.message);
  if (!photo) throw new Error("Photo not found");
  const nextAttempts = (photo.process_attempts ?? 0) + 1;

  // Mark in-flight so observers can see something is running.
  await supabaseAdmin
    .from("event_photos")
    .update({
      processing_status: "processing",
      process_attempts: nextAttempts,
    })
    .eq("id", photo.id);

  // Clean up any prior face rows + Rekognition entries for idempotency.
  const { data: prior } = await supabaseAdmin
    .from("photo_faces")
    .select("rk_face_id")
    .eq("photo_id", photo.id);
  const priorIds = (prior ?? [])
    .map((r) => r.rk_face_id)
    .filter((x): x is string => !!x);
  if (priorIds.length > 0) {
    try {
      await deleteFaceIds(photo.studio_id, priorIds);
    } catch {
      /* best-effort */
    }
    await supabaseAdmin.from("photo_faces").delete().eq("photo_id", photo.id);
  }

  try {
    const bytes = await fetchPhotoBytes(photo.studio_id, photo.r2_key);
    const faces = await indexPhotoFaces({
      studioId: photo.studio_id,
      imageBytes: bytes,
      externalImageId: photo.id,
    });

    if (faces.length === 0) {
      await supabaseAdmin
        .from("event_photos")
        .update({
          processing_status: "no_faces",
          searchable: false,
          no_face: true,
          process_error: null,
        })
        .eq("id", photo.id);
      console.info("[rekognition] no faces", { photoId: photo.id });
      return { status: "no_faces", faces: 0 };
    }

    const rows = faces.map((f, i) => ({
      photo_id: photo.id,
      event_id: photo.event_id,
      studio_id: photo.studio_id,
      face_index: i,
      rk_face_id: f.Face?.FaceId ?? null,
      rk_external_id: f.Face?.ExternalImageId ?? photo.id,
      rk_image_id: f.Face?.ImageId ?? null,
      box_x: f.Face?.BoundingBox?.Left ?? null,
      box_y: f.Face?.BoundingBox?.Top ?? null,
      box_width: f.Face?.BoundingBox?.Width ?? null,
      box_height: f.Face?.BoundingBox?.Height ?? null,
      confidence_score: f.Face?.Confidence ?? null,
    }));
    const { error: insErr } = await supabaseAdmin
      .from("photo_faces")
      .insert(rows);
    if (insErr) throw new Error(insErr.message);

    await supabaseAdmin
      .from("event_photos")
      .update({
        processing_status: "completed",
        searchable: true,
        no_face: false,
        process_error: null,
      })
      .eq("id", photo.id);

    console.info("[rekognition] indexed", {
      photoId: photo.id,
      faces: faces.length,
      attempts: nextAttempts,
    });
    return { status: "completed", faces: faces.length };
  } catch (e) {
    const err = e as { name?: string; message?: string };
    const name = err?.name || "Error";
    const collectionId = collectionIdForStudio(photo.studio_id);
    const msg = `${name}: ${err?.message || String(e)} (collection: ${collectionId})`;
    console.error("[rekognition] failed", {
      photoId: photo.id,
      eventId: photo.event_id,
      studioId: photo.studio_id,
      collectionId,
      attempt: nextAttempts,
      errorName: name,
      error: err?.message || String(e),
    });
    await supabaseAdmin
      .from("event_photos")
      .update({
        processing_status: "failed",
        searchable: false,
        no_face: false,
        process_error: msg.slice(0, 500),
      })
      .eq("id", photo.id);
    return { status: "failed", faces: 0, error: msg };
  }
}
