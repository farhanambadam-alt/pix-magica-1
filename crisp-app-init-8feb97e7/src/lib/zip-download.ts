import JSZip from "jszip";
import { toast } from "sonner";

export type ZipItem = { url: string; name?: string };

function safeZipName(s: string): string {
  return (s || "photos").replace(/[^\w\-]+/g, "_").slice(0, 60) || "photos";
}

function extFromBlob(blob: Blob, fallbackName?: string): string {
  const fromName = fallbackName?.match(/\.(\w{2,5})$/)?.[1]?.toLowerCase();
  if (fromName) return fromName;
  const t = blob.type;
  if (t.includes("jpeg")) return "jpg";
  if (t.includes("png")) return "png";
  if (t.includes("webp")) return "webp";
  if (t.includes("heic")) return "heic";
  return "jpg";
}

/**
 * Bundle a set of photos into a single .zip on the client and trigger one
 * browser download. No server roundtrip beyond fetching each image.
 */
export async function downloadPhotosZip(
  items: ZipItem[],
  eventName: string,
): Promise<void> {
  if (items.length === 0) return;

  const total = items.length;
  const zip = new JSZip();
  const toastId = toast.loading(`Bundling photo 1 of ${total}…`);
  let failed = 0;

  for (let i = 0; i < total; i++) {
    const item = items[i];
    toast.loading(`Bundling photo ${i + 1} of ${total}…`, { id: toastId });
    try {
      const res = await fetch(item.url, {
        mode: "cors",
        credentials: "include",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const ext = extFromBlob(blob, item.name);
      const name = item.name?.includes(".")
        ? item.name
        : `${item.name ?? `photo-${String(i + 1).padStart(3, "0")}`}.${ext}`;
      zip.file(name, blob);
    } catch (err) {
      console.warn("zip: failed to fetch", item.url, err);
      failed++;
    }
  }

  if (Object.keys(zip.files).length === 0) {
    toast.error("Couldn't prepare ZIP. Please try again.", { id: toastId });
    return;
  }

  toast.loading("Compressing ZIP…", { id: toastId });
  const blob = await zip.generateAsync({ type: "blob" }, (meta) => {
    if (meta.percent && meta.percent % 10 < 1) {
      toast.loading(`Compressing ZIP… ${Math.floor(meta.percent)}%`, {
        id: toastId,
      });
    }
  });

  const url = URL.createObjectURL(blob);
  const filename = `${safeZipName(eventName)}_Photos.zip`;
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  const ok = total - failed;
  if (failed === 0) {
    toast.success(`Downloaded ${ok} photo${ok === 1 ? "" : "s"} as ZIP`, {
      id: toastId,
    });
  } else {
    toast(`Downloaded ${ok} of ${total} (${failed} failed)`, { id: toastId });
  }
}
