// On-device face detection + 128-D descriptor extraction via face-api.js.
// Models are loaded lazily from /models (served from /public/models).
// 100% client-side: no face data ever leaves the browser unhashed.

import type * as FaceApi from "face-api.js";

let modelsLoaded = false;
let loadingPromise: Promise<typeof FaceApi> | null = null;

async function loadFaceApi(): Promise<typeof FaceApi> {
  if (loadingPromise) return loadingPromise;
  loadingPromise = (async () => {
    const fa = await import("face-api.js");
    if (!modelsLoaded) {
      const url = "/models";
      await Promise.all([
        fa.nets.tinyFaceDetector.loadFromUri(url),
        fa.nets.faceLandmark68Net.loadFromUri(url),
        fa.nets.faceRecognitionNet.loadFromUri(url),
      ]);
      modelsLoaded = true;
    }
    return fa;
  })();
  return loadingPromise;
}

export async function preloadFaceModels(): Promise<void> {
  await loadFaceApi();
}

export type FaceDescriptor = number[]; // length 128

/** Extract first face descriptor from an HTMLImageElement / canvas / video. */
export async function extractDescriptor(
  input: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
): Promise<FaceDescriptor | null> {
  const fa = await loadFaceApi();
  const result = await fa
    .detectSingleFace(input, new fa.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 }))
    .withFaceLandmarks()
    .withFaceDescriptor();
  if (!result?.descriptor) return null;
  return Array.from(result.descriptor);
}

/** Extract ALL face descriptors from a photo (for batch upload). */
export async function extractAllDescriptors(
  input: HTMLImageElement | HTMLCanvasElement,
): Promise<{ descriptor: FaceDescriptor; bbox: { x: number; y: number; w: number; h: number } }[]> {
  const fa = await loadFaceApi();
  const results = await fa
    .detectAllFaces(input, new fa.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.5 }))
    .withFaceLandmarks()
    .withFaceDescriptors();
  return results.map((r) => ({
    descriptor: Array.from(r.descriptor),
    bbox: {
      x: Math.round(r.detection.box.x),
      y: Math.round(r.detection.box.y),
      w: Math.round(r.detection.box.width),
      h: Math.round(r.detection.box.height),
    },
  }));
}

/** Load a File into an HTMLImageElement. */
export function fileToImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}

/** Format a descriptor as Postgres pgvector literal: "[0.1,0.2,...]" */
export function descriptorToPgVector(d: FaceDescriptor): string {
  return "[" + d.join(",") + "]";
}
