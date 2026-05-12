import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Eye, EyeOff, Loader2, RefreshCw, Star, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import {
  bulkPhotoAction,
  getEventPhotos,
  signPhotoUrls,
  listPendingPhotos,
  checkPhotoDuplicate,
  getPhotoUploadUrl,
  finalizeEventPhoto,
  uploadEventPhoto,
} from "@/backend/studio.functions";
import { getR2Status } from "@/backend/r2.functions";
import { reindexPendingForEvent } from "@/backend/faces.functions";

// Read image natural dimensions without running any face detection on the
// client. AWS Rekognition handles face detection server-side after upload.
function readImageDims(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const dims = { width: img.naturalWidth, height: img.naturalHeight };
      URL.revokeObjectURL(url);
      resolve(dims);
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}

export const Route = createFileRoute("/studio/events/$eventId/photos")({
  component: PhotosManager,
});

type PhotoRow = {
  id: string;
  r2_key: string;
  thumb_r2_key: string | null;
  width: number | null;
  height: number | null;
  ratio: number | null;
  uploaded_at: string;
  featured: boolean;
  hidden: boolean;
};

function PhotosManager() {
  const { eventId } = Route.useParams();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<"all" | "featured" | "hidden">("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  type UploadItem = {
    id: string;
    name: string;
    status: "queued" | "uploading" | "saving" | "done" | "duplicate" | "error";
    error?: string;
  };
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const uploadsRef = useRef<UploadItem[]>([]);
  useEffect(() => {
    uploadsRef.current = uploads;
  }, [uploads]);
  const fileInput = useRef<HTMLInputElement>(null);

  const photosQ = useQuery({
    queryKey: ["event-photos", eventId, filter],
    queryFn: () => getEventPhotos({ data: { eventId, filter } }),
  });
  const r2Q = useQuery({ queryKey: ["r2-status"], queryFn: () => getR2Status() });

  const photos = useMemo(
    () => (photosQ.data?.photos ?? []) as PhotoRow[],
    [photosQ.data?.photos],
  );

  const keys = useMemo(
    () => photos.map((p) => p.thumb_r2_key ?? p.r2_key).filter(Boolean) as string[],
    [photos],
  );
  const urlsQ = useQuery({
    queryKey: ["photo-urls", eventId, keys.join("|")],
    queryFn: () => signPhotoUrls({ data: { keys } }),
    enabled: keys.length > 0,
  });
  const urls = urlsQ.data?.urls ?? {};

  const bulkMut = useMutation({
    mutationFn: (action: "feature" | "unfeature" | "hide" | "unhide" | "delete") =>
      bulkPhotoAction({
        data: { eventId, photoIds: Array.from(selected), action },
      }),
    onSuccess: () => {
      setSelected(new Set());
      qc.invalidateQueries({ queryKey: ["event-photos", eventId] });
      qc.invalidateQueries({ queryKey: ["event-detail", eventId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const checkDupFn = useServerFn(checkPhotoDuplicate);
  const getUploadUrlFn = useServerFn(getPhotoUploadUrl);
  const finalizeFn = useServerFn(finalizeEventPhoto);
  const uploadProxyFn = useServerFn(uploadEventPhoto);
  const pendingFn = useServerFn(listPendingPhotos);
  const reindexFn = useServerFn(reindexPendingForEvent);

  const onPickFiles = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      if (!r2Q.data?.configured) {
        toast.error("Connect R2 storage in Settings first.");
        return;
      }

      const arr = Array.from(files).slice(0, 50);
      const MAX_BYTES = 10 * 1024 * 1024;
      const items = arr.map((f) => ({
        id: crypto.randomUUID(),
        name: f.name,
        status: "queued" as const,
      }));
      setUploads((u) => [...items, ...u].slice(0, 80));

      // Process in small parallel batches.
      const concurrency = 3;
      let idx = 0;
      const next = async (): Promise<void> => {
        const i = idx++;
        if (i >= arr.length) return;
        const file = arr[i];
        const item = items[i];
        try {
          if (file.size > MAX_BYTES) {
            throw new Error(
              `File too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Max 10 MB.`,
            );
          }
          if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
            throw new Error("Only JPG, PNG, and WebP photos can be uploaded.");
          }
          // Read dimensions only — face detection happens server-side.
          let dims = { width: 0, height: 0 };
          try {
            dims = await readImageDims(file);
          } catch {
            /* dims optional */
          }

          // Hash first so we can short-circuit BEFORE any R2/Rekognition work.
          const buf = new Uint8Array(await file.arrayBuffer());
          const hashBuf = await crypto.subtle.digest("SHA-256", buf);
          const fileHash = Array.from(new Uint8Array(hashBuf))
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("");

          // 1) Ask the server if we already have these bytes for this event.
          const dup = await checkDupFn({
            data: { eventId, fileHash },
          });
          if (dup.duplicate) {
            setUploads((u) =>
              u.map((x) =>
                x.id === item.id ? { ...x, status: "duplicate" } : x,
              ),
            );
            return;
          }

          // 2) PRIMARY: presigned PUT directly to R2 + finalize.
          //    FALLBACK: if direct PUT fails (typically CORS/network), proxy
          //    the bytes through the server.
          const ct = (file.type || "image/jpeg") as
            | "image/jpeg"
            | "image/png"
            | "image/webp";
          setUploads((u) =>
            u.map((x) => (x.id === item.id ? { ...x, status: "uploading" } : x)),
          );

          let usedFallback = false;
          let finResult: { id: string; duplicate: boolean } | null = null;

          try {
            const { url, key, token } = await getUploadUrlFn({
              data: { eventId, filename: file.name, contentType: ct, size: file.size },
            });

            const putRes = await fetch(url, {
              method: "PUT",
              headers: { "Content-Type": ct },
              body: file,
            });
            if (!putRes.ok) {
              throw new Error(`R2 PUT failed (${putRes.status})`);
            }

            setUploads((u) =>
              u.map((x) => (x.id === item.id ? { ...x, status: "saving" } : x)),
            );
            const fin = await finalizeFn({
              data: {
                eventId,
                r2Key: key,
                fileHash,
                uploadToken: token,
                contentType: ct,
                width: dims.width || undefined,
                height: dims.height || undefined,
              },
            });
            finResult = { id: fin.id, duplicate: !!fin.duplicate };
          } catch (directErr) {
            // Fallback: base64 proxy (works without bucket CORS).
            console.warn("[upload] direct R2 PUT failed, using proxy fallback", directErr);
            usedFallback = true;
            setUploads((u) =>
              u.map((x) => (x.id === item.id ? { ...x, status: "saving" } : x)),
            );
            let bin = "";
            for (let j = 0; j < buf.length; j++) bin += String.fromCharCode(buf[j]);
            const contentBase64 = btoa(bin);
            const fin = await uploadProxyFn({
              data: {
                eventId,
                filename: file.name,
                contentType: ct,
                contentBase64,
                fileHash,
                width: dims.width || undefined,
                height: dims.height || undefined,
              },
            });
            finResult = { id: fin.id, duplicate: !!fin.duplicate };
          }

          setUploads((u) =>
            u.map((x) =>
              x.id === item.id
                ? {
                    ...x,
                    status: finResult!.duplicate ? "duplicate" : "done",
                    error: usedFallback ? "Uploaded via fallback" : undefined,
                  }
                : x,
            ),
          );
        } catch (e) {
          const raw = e instanceof Error ? e.message : String(e);
          const msg = /failed to fetch/i.test(raw)
            ? "Upload could not reach the server. Check your connection and try again."
            : raw;
          setUploads((u) =>
            u.map((x) =>
              x.id === item.id ? { ...x, status: "error", error: msg } : x,
            ),
          );
        } finally {
          await next();
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(concurrency, arr.length) }, () => next()),
      );

      qc.invalidateQueries({ queryKey: ["event-photos", eventId] });
      qc.invalidateQueries({ queryKey: ["event-detail", eventId] });
      qc.invalidateQueries({ queryKey: ["pending-photos", eventId] });
      const failed = items.filter((it) => {
        const cur = (uploadsRef.current ?? []).find(
          (x: UploadItem) => x.id === it.id,
        );
        return cur?.status === "error";
      }).length;
      const dups = items.filter((it) => {
        const cur = (uploadsRef.current ?? []).find(
          (x: UploadItem) => x.id === it.id,
        );
        return cur?.status === "duplicate";
      }).length;
      const ok = items.length - failed - dups;
      if (failed > 0) {
        toast.error(
          `${failed} of ${items.length} failed. ${ok} uploaded — see the list above for details.`,
        );
      } else if (dups > 0 && ok === 0) {
        toast.info(`${dups} already uploaded — skipped.`);
      } else if (dups > 0) {
        toast.success(`Uploaded ${ok} — ${dups} already on file.`);
      } else {
        toast.success(`Uploaded ${ok} photo${ok === 1 ? "" : "s"}.`);
      }
    },
    [eventId, checkDupFn, getUploadUrlFn, finalizeFn, qc, r2Q.data?.configured],
  );

  // Pending = photos whose Rekognition indexing is pending or failed. The
  // "Re-index" action runs AWS Rekognition server-side for all of them.
  const pendingQ = useQuery({
    queryKey: ["pending-photos", eventId],
    queryFn: () => pendingFn({ data: { eventId } }),
    refetchInterval: 30_000,
  });
  const [retrying, setRetrying] = useState(false);
  const retryPending = useCallback(async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      const res = await reindexFn({ data: { eventId } });
      toast.success(
        `Re-indexed ${res.processed} — ${res.completed} matched, ${res.noFaces} no-face${res.failed ? `, ${res.failed} failed` : ""}.`,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setRetrying(false);
      qc.invalidateQueries({ queryKey: ["pending-photos", eventId] });
      qc.invalidateQueries({ queryKey: ["event-photos", eventId] });
    }
  }, [eventId, qc, reindexFn, retrying]);

  function toggle(id: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  const counts = photosQ.data?.counts ?? {
    all: photosQ.data?.photos?.length ?? 0,
    featured: photos.filter((p) => p.featured).length,
    hidden: photos.filter((p) => p.hidden).length,
  };
  const inProgress = uploads.filter(
    (u) => !["done", "error", "duplicate"].includes(u.status),
  ).length;

  return (
    <div className="space-y-4">
      <Card className="flex flex-col gap-3 border-border/70 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(["all", "featured", "hidden"] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium capitalize transition-colors ${
                filter === f
                  ? "bg-foreground text-background"
                  : "bg-secondary text-muted-foreground hover:text-foreground"
              }`}
            >
              {f} ({counts[f]})
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {!r2Q.data?.configured && r2Q.data && (
            <span className="text-xs text-amber-600">Connect R2 in Settings →</span>
          )}
          <input
            ref={fileInput}
            type="file"
            multiple
            accept="image/*"
            className="hidden"
            onChange={(e) => onPickFiles(e.target.files)}
          />
          <Button
            onClick={() => fileInput.current?.click()}
            disabled={!r2Q.data?.configured}
            className="h-10 gap-1.5 rounded-xl bg-foreground text-background hover:bg-foreground/90"
          >
            <Upload className="h-4 w-4" /> Upload photos
          </Button>
        </div>
      </Card>

      {uploads.length > 0 && (
        <Card className="border-border/70 p-4">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-medium">
              {inProgress > 0
                ? `Processing ${inProgress} of ${uploads.length}…`
                : `${uploads.length} processed`}
            </span>
            {inProgress === 0 && (
              <button
                onClick={() => setUploads([])}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Clear
              </button>
            )}
          </div>
          <ul className="max-h-56 space-y-1 overflow-y-auto text-xs">
            {uploads.map((u) => (
              <li key={u.id} className="rounded-lg bg-secondary/50 px-3 py-1.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="truncate">{u.name}</span>
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    {u.status !== "done" &&
                      u.status !== "error" &&
                      u.status !== "duplicate" && (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      )}
                    {u.status === "uploading" && "Uploading…"}
                    {u.status === "saving" && "Indexing faces…"}
                    {u.status === "queued" && "Queued"}
                    {u.status === "done" && (
                      <span className="text-green-600">Done</span>
                    )}
                    {u.status === "duplicate" && (
                      <span className="text-amber-600">Already uploaded</span>
                    )}
                    {u.status === "error" && (
                      <span className="text-destructive">Failed</span>
                    )}
                  </span>
                </div>
                {u.status === "error" && u.error && (
                  <p className="mt-1 break-words text-[11px] text-destructive/80">{u.error}</p>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {(pendingQ.data?.photos.length ?? 0) > 0 && (
        <Card className="flex flex-col gap-2 border-amber-300/60 bg-amber-50/60 p-4 text-sm dark:bg-amber-950/30 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-medium text-amber-900 dark:text-amber-100">
              {pendingQ.data?.photos.length} photo
              {pendingQ.data?.photos.length === 1 ? "" : "s"} waiting for face processing
            </p>
            <p className="text-xs text-amber-800/80 dark:text-amber-200/80">
              These were uploaded but face indexing is pending or failed.
              Re-run AWS face indexing server-side to make them searchable.
            </p>
          </div>
          <Button
            onClick={retryPending}
            disabled={retrying}
            size="sm"
            variant="outline"
            className="gap-1.5 rounded-lg"
          >
            {retrying ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            {retrying ? "Processing…" : "Retry processing"}
          </Button>
        </Card>
      )}

      {selected.size > 0 && (
        <div className="sticky top-16 z-10 flex flex-col gap-2 rounded-2xl border border-border/70 bg-card/95 px-4 py-3 shadow-elevated backdrop-blur sm:flex-row sm:items-center sm:justify-between md:top-4">
          <span className="text-sm font-medium">{selected.size} selected</span>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="outline" className="flex-1 rounded-lg sm:flex-none" onClick={() => bulkMut.mutate("feature")} disabled={bulkMut.isPending}>
              <Star className="mr-1 h-4 w-4" /> Feature
            </Button>
            <Button size="sm" variant="outline" className="flex-1 rounded-lg sm:flex-none" onClick={() => bulkMut.mutate("hide")} disabled={bulkMut.isPending}>
              <EyeOff className="mr-1 h-4 w-4" /> Hide
            </Button>
            <Button size="sm" variant="outline" className="flex-1 rounded-lg text-destructive hover:text-destructive sm:flex-none" onClick={() => bulkMut.mutate("delete")} disabled={bulkMut.isPending}>
              <Trash2 className="mr-1 h-4 w-4" /> Delete
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {photos.map((p) => {
          const isSel = selected.has(p.id);
          const key = p.thumb_r2_key ?? p.r2_key;
          const url = urls[key];
          return (
            <button
              key={p.id}
              onClick={() => toggle(p.id)}
              className={`group relative overflow-hidden rounded-xl border-2 transition-all ${isSel ? "border-saffron" : "border-transparent"}`}
            >
              {url ? (
                <img src={url} alt="" loading="lazy" className="aspect-square w-full object-cover" />
              ) : (
                <div className="aspect-square w-full animate-pulse bg-muted" />
              )}
              {p.featured && (
                <span className="absolute left-1.5 top-1.5 rounded-full bg-saffron px-1.5 py-0.5 text-[10px] font-medium text-ink">★</span>
              )}
              {p.hidden && (
                <span className="absolute right-1.5 top-1.5 rounded-full bg-foreground/85 px-1.5 py-0.5 text-[10px] text-background">
                  <EyeOff className="h-3 w-3" />
                </span>
              )}
              {isSel && (
                <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-saffron text-[11px] font-bold text-ink">
                  ✓
                </span>
              )}
            </button>
          );
        })}
        {photosQ.isLoading && (
          <>
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="aspect-square w-full animate-pulse rounded-xl bg-muted" />
            ))}
          </>
        )}
        {!photosQ.isLoading && photos.length === 0 && (
          <div className="col-span-full rounded-2xl border border-dashed border-border/70 p-12 text-center text-sm text-muted-foreground">
            <Eye className="mx-auto mb-2 h-6 w-6 opacity-60" />
            No photos yet. Upload your first batch.
          </div>
        )}
      </div>
    </div>
  );
}
