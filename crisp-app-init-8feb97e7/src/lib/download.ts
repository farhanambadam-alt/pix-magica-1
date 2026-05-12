import { toast } from "sonner";

function filenameFromUrl(url: string, fallback: string): string {
  try {
    const u = new URL(
      url,
      typeof window !== "undefined" ? window.location.href : undefined,
    );
    const last = u.pathname.split("/").pop() || fallback;
    return decodeURIComponent(last);
  } catch {
    return fallback;
  }
}

function isSameOriginUrl(url: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const utf8 = header.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (utf8) return decodeURIComponent(utf8.replace(/"/g, ""));
  return header.match(/filename="?([^";]+)"?/i)?.[1] ?? null;
}

export async function downloadFile(url: string, filename?: string): Promise<boolean> {
  const sameOrigin = isSameOriginUrl(url);
  try {
    const res = await fetch(url, {
      mode: sameOrigin ? "same-origin" : "cors",
      credentials: sameOrigin ? "include" : "omit",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const name =
      filename ||
      filenameFromDisposition(res.headers.get("content-disposition")) ||
      filenameFromUrl(url, "photo.jpg");
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = name;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    return true;
  } catch (error) {
    console.warn("Photo download failed", error);
    if (!sameOrigin) {
      window.open(url, "_blank", "noopener,noreferrer");
    }
    return false;
  }
}

/** Build a same-origin proxy URL that streams an unlocked guest photo
 *  with Content-Disposition: attachment. Bypasses R2 CORS. */
export function guestPhotoDownloadUrl(eventId: string, photoId: string): string {
  const params = new URLSearchParams({ eventId, photoId });
  return `/api/public/guest-download?${params.toString()}`;
}

export async function downloadMany(
  items: Array<{ url: string; name?: string }>,
): Promise<void> {
  if (items.length === 0) return;
  let ok = 0;
  let failed = 0;
  for (let i = 0; i < items.length; i++) {
    const success = await downloadFile(items[i].url, items[i].name);
    if (success) ok++;
    else failed++;
    // small gap so browsers don't throttle / block
    await new Promise((r) => setTimeout(r, 350));
  }
  if (failed === 0) {
    toast.success(`Downloaded ${ok} photo${ok === 1 ? "" : "s"}`);
  } else if (ok === 0) {
    toast.error("Couldn't download photos. Please try again.");
  } else {
    toast(`Downloaded ${ok}, ${failed} failed`);
  }
}