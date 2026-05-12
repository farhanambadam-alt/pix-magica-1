// Drag-and-drop selfie upload (PRD §4.5).
// Client-side resize to max 1024 px on the long edge before sending to the
// server. The server forwards bytes to AWS Rekognition for matching.

import { useCallback, useRef, useState } from "react";
import { AlertTriangle, Loader2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { extractAllDescriptors } from "@/lib/face";

const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB per PRD §F17

function fileToImage(file: File): Promise<HTMLImageElement> {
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

function imageToBase64Jpeg(
  img: HTMLImageElement,
  maxSide = 1024,
  quality = 0.9,
): string {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported.");
  ctx.drawImage(img, 0, 0, cw, ch);
  const url = canvas.toDataURL("image/jpeg", quality);
  return url.slice(url.indexOf(",") + 1);
}

export function SelfieDropzone({
  busy,
  onPicked,
}: {
  busy: boolean;
  onPicked: (base64: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [pendingB64, setPendingB64] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [hover, setHover] = useState(false);
  const [faceError, setFaceError] = useState<string | null>(null);

  const processFile = useCallback(async (file: File) => {
    setFaceError(null);
    if (!ACCEPTED.includes(file.type)) {
      toast.error("Use a JPG, PNG, or WebP image.");
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error(
        `Image too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Max 10 MB.`,
      );
      return;
    }
    setWorking(true);
    try {
      const img = await fileToImage(file);
      // Multi-face protection — reject immediately in the UI.
      try {
        const faces = await extractAllDescriptors(img);
        if (faces.length > 1) {
          setPreview(img.src);
          setPendingB64(null);
          setFaceError(
            `We detected ${faces.length} faces in this photo. Please upload a selfie with only your face in the frame.`,
          );
          return;
        }
        if (faces.length === 0) {
          setPreview(img.src);
          setPendingB64(null);
          setFaceError(
            "We couldn't find a face in that photo. Try a clearer, well-lit selfie.",
          );
          return;
        }
      } catch (err) {
        // If on-device detection fails, fall through — server will still
        // enforce the multi-face rule as a safety net.
        console.warn("[selfie] face pre-check failed", err);
      }
      const b64 = imageToBase64Jpeg(img, 1024, 0.9);
      setPreview(img.src);
      setPendingB64(b64);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setHover(false);
      const file = e.dataTransfer.files?.[0];
      if (file) void processFile(file);
    },
    [processFile],
  );

  const reset = () => {
    setPreview(null);
    setPendingB64(null);
    setFaceError(null);
  };

  return (
    <div className="flex flex-col items-center">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setHover(true);
        }}
        onDragLeave={() => setHover(false)}
        onDrop={onDrop}
        onClick={() => !preview && inputRef.current?.click()}
        role={preview ? undefined : "button"}
        tabIndex={preview ? -1 : 0}
        onKeyDown={(e) => {
          if (!preview && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={`relative aspect-square w-full max-w-sm cursor-pointer overflow-hidden rounded-[2rem] border-2 border-dashed shadow-elevated transition-colors ${
          hover
            ? "border-saffron bg-saffron/5"
            : "border-border bg-card/50 hover:border-saffron/60"
        } ${preview ? "cursor-default" : ""}`}
      >
        {preview ? (
          <>
            <img
              src={preview}
              alt="Selected selfie"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <button
              onClick={(e) => {
                e.stopPropagation();
                reset();
              }}
              className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full bg-foreground/85 text-background shadow"
              aria-label="Remove selfie"
            >
              <X className="h-4 w-4" />
            </button>
          </>
        ) : (
          <div className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-muted-foreground">
            <div>
              <Upload className="mx-auto mb-2 h-7 w-7 opacity-60" />
              <p className="font-medium text-foreground">
                Drop a selfie here
              </p>
              <p className="mt-0.5 text-xs">or tap to browse</p>
              <p className="mt-3 text-[11px] opacity-80">
                JPG, PNG or WebP · up to 10 MB
              </p>
            </div>
          </div>
        )}
        {(busy || working) && (
          <div className="absolute inset-0 grid place-items-center bg-background/40 backdrop-blur-sm">
            <Loader2 className="h-8 w-8 animate-spin text-saffron" />
          </div>
        )}
      </div>

      {faceError ? (
        <div
          role="alert"
          className="mt-4 flex w-full max-w-sm items-start gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{faceError}</span>
        </div>
      ) : (
        <p className="mt-3 max-w-xs text-center text-xs text-muted-foreground">
          Use a clear, recent photo of yourself with your face well-lit and
          looking toward the camera. Only one face per photo.
        </p>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED.join(",")}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void processFile(f);
          e.target.value = "";
        }}
      />

      {preview && (faceError || pendingB64) && (
        <div className="mt-6 flex w-full max-w-xs gap-2">
          <Button
            variant="outline"
            size="lg"
            onClick={() => inputRef.current?.click()}
            disabled={busy || working}
            className="h-14 flex-1 rounded-full"
          >
            Choose another
          </Button>
          <Button
            onClick={() => pendingB64 && onPicked(pendingB64)}
            disabled={busy || working || !pendingB64}
            size="lg"
            className="h-14 flex-1 rounded-full bg-foreground text-background hover:bg-foreground/90"
          >
            {busy ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Matching…
              </>
            ) : (
              "Find my photos"
            )}
          </Button>
        </div>
      )}
    </div>
  );
}
