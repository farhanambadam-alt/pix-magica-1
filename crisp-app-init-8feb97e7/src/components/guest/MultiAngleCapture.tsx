// Multi-angle face capture (Front → Left → Right) using MediaPipe
// FaceLandmarker for pose detection only. Face MATCHING happens server-side
// via AWS Rekognition — this component only computes yaw to guide the user
// through three poses. PRD §4.4.

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

type Pose = "front" | "left" | "right";
const POSES: Pose[] = ["front", "left", "right"];

const POSE_PROMPT: Record<Pose, string> = {
  front: "Look straight ahead 👀",
  left: "Slowly turn your head to your LEFT ⬅️",
  right: "Slowly turn your head to your RIGHT ➡️",
};

const POSE_LABEL: Record<Pose, string> = {
  front: "Front",
  left: "Left",
  right: "Right",
};

const HOLD_FRAMES = 8; // PRD §F11
const FRONT_YAW = 0.12;
const SIDE_YAW = 0.25;

// Capture a frame from the video element as base64 JPEG.
function videoToBase64Jpeg(
  video: HTMLVideoElement,
  maxSide = 1280,
  quality = 0.9,
): string {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h) throw new Error("Camera not ready.");
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const cw = Math.round(w * scale);
  const ch = Math.round(h * scale);
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported.");
  ctx.drawImage(video, 0, 0, cw, ch);
  const url = canvas.toDataURL("image/jpeg", quality);
  return url;
}

// MediaPipe FaceLandmarker — model is fetched from CDN at runtime so we
// don't bundle the WASM.
type FaceLandmarkerModule = typeof import("@mediapipe/tasks-vision");
type FaceLandmarkerInstance = Awaited<
  ReturnType<FaceLandmarkerModule["FaceLandmarker"]["createFromOptions"]>
>;

let landmarkerPromise: Promise<FaceLandmarkerInstance> | null = null;
async function getLandmarker(): Promise<FaceLandmarkerInstance> {
  if (landmarkerPromise) return landmarkerPromise;
  landmarkerPromise = (async () => {
    const vision = await import("@mediapipe/tasks-vision");
    const fileset = await vision.FilesetResolver.forVisionTasks(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm",
    );
    return vision.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath:
          "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
        delegate: "GPU",
      },
      runningMode: "VIDEO",
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: true,
      // Detect up to 2 so we can REJECT frames with multiple people in view.
      numFaces: 2,
    });
  })();
  return landmarkerPromise;
}

export function MultiAngleCapture({
  busy,
  onComplete,
}: {
  busy: boolean;
  onComplete: (front: string, left: string, right: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const holdRef = useRef<number>(0);
  const stepRef = useRef<number>(0);
  const capturesRef = useRef<Partial<Record<Pose, string>>>({});

  const [phase, setPhase] = useState<
    "idle" | "starting" | "loading-model" | "active" | "snapping" | "done" | "error"
  >("idle");
  const [error, setError] = useState<string | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [holdProgress, setHoldProgress] = useState(0);
  const [captures, setCaptures] = useState<Partial<Record<Pose, string>>>({});
  const [multiFace, setMultiFace] = useState(false);

  const cleanup = useCallback(() => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => () => cleanup(), [cleanup]);

  // Auto-start camera on mount — no manual "Start camera" tap needed.
  // The browser permission prompt is the only friction.
  useEffect(() => {
    const t = setTimeout(() => {
      if (phase === "idle") startCamera();
    }, 200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startCamera = () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser doesn't support camera access.");
      setPhase("error");
      return;
    }
    setError(null);
    setPhase("starting");
    setStepIndex(0);
    stepRef.current = 0;
    holdRef.current = 0;
    capturesRef.current = {};
    setHoldProgress(0);
    setCaptures({});

    navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 720 },
          height: { ideal: 720 },
        },
        audio: false,
      })
      .then(async (stream) => {
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          try {
            await videoRef.current.play();
          } catch {
            /* iOS autoplay; playsInline+muted handles it */
          }
        }
        setPhase("loading-model");
        try {
          await getLandmarker();
          setPhase("active");
          loop();
        } catch (e) {
          setError(
            "Couldn't load the face guidance model. Check your internet and try again.",
          );
          setPhase("error");
          cleanup();
          console.error(e);
        }
      })
      .catch((e: unknown) => {
        const err = e as { name?: string; message?: string };
        let msg = err?.message || "Could not start the camera.";
        if (err?.name === "NotAllowedError" || err?.name === "SecurityError") {
          msg =
            "Camera permission denied. Allow Camera access and try again.";
        } else if (err?.name === "NotFoundError") {
          msg = "No front camera found on this device.";
        } else if (err?.name === "NotReadableError") {
          msg = "Camera in use by another app. Close it and retry.";
        }
        setError(msg);
        setPhase("error");
      });
  };

  const loop = () => {
    const tick = async () => {
      const video = videoRef.current;
      if (!video || !streamRef.current) return;
      if (video.readyState < 2) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }
      try {
        const lm = await getLandmarker();
        const ts = performance.now();
        const result = lm.detectForVideo(video, ts);
        const matrices = result.facialTransformationMatrixes ?? [];
        // Multi-face protection: never capture while >1 face is in frame.
        if (matrices.length > 1) {
          setMultiFace(true);
          holdRef.current = 0;
          setHoldProgress(0);
        } else {
          if (matrices.length <= 1) setMultiFace(false);
          const matrix = matrices[0]?.data ?? null;
          if (!matrix) {
            // No face — reset hold counter, keep looping.
            holdRef.current = 0;
            setHoldProgress(0);
          } else {
            // Yaw from rotation matrix: atan2(m[2], m[0]).
            // The video preview is mirrored (-scale-x-100), so the user's
            // LEFT shows on the right of the screen. Invert the sign so
            // "turn left" matches the user's actual left.
            const yawRaw = Math.atan2(matrix[2], matrix[0]);
            const yaw = -yawRaw;
            const target = POSES[stepRef.current];
            const ok =
              target === "front"
                ? Math.abs(yaw) < FRONT_YAW
                : target === "left"
                  ? yaw > SIDE_YAW
                  : yaw < -SIDE_YAW;
            if (ok) {
              holdRef.current = Math.min(HOLD_FRAMES, holdRef.current + 1);
              setHoldProgress(holdRef.current / HOLD_FRAMES);
              if (holdRef.current >= HOLD_FRAMES) {
                await snapCurrent();
                return;
              }
            } else {
              holdRef.current = 0;
              setHoldProgress(0);
            }
          }
        }
      } catch (e) {
        console.error("[multiangle] tick failed", e);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const snapCurrent = async () => {
    const video = videoRef.current;
    if (!video) return;
    const target = POSES[stepRef.current];
    setPhase("snapping");
    try {
      const b64 = videoToBase64Jpeg(video, 720, 0.85);
      const nextCaptures = { ...capturesRef.current, [target]: b64 };
      capturesRef.current = nextCaptures;
      setCaptures(nextCaptures);
      const nextStep = stepRef.current + 1;
      stepRef.current = nextStep;
      setStepIndex(nextStep);
      holdRef.current = 0;
      setHoldProgress(0);

      if (nextStep >= POSES.length) {
        // All three captured.
        cleanup();
        setPhase("done");
        if (nextCaptures.front && nextCaptures.left && nextCaptures.right) {
          onComplete(nextCaptures.front, nextCaptures.left, nextCaptures.right);
        }
      } else {
        setPhase("active");
        loop();
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      toast.error(msg);
      setPhase("active");
      loop();
    }
  };

  const target = POSES[Math.min(stepIndex, POSES.length - 1)];
  const promptText =
    phase === "starting"
      ? "Starting camera…"
      : phase === "loading-model"
        ? "Preparing face guidance…"
        : phase === "snapping"
          ? "Captured!"
          : phase === "done"
            ? "All set — finding your photos…"
            : phase === "active"
              ? multiFace
                ? "Multiple faces detected — only you in frame, please"
                : POSE_PROMPT[target]
              : phase === "error"
                ? "Camera unavailable"
                : "Tap below to start the camera";

  const capturedCount = POSES.filter((p) => !!captures[p]).length;
  const totalProgress = Math.min(
    1,
    (capturedCount + (phase === "active" ? holdProgress : 0)) / POSES.length,
  );
  // SVG ring math
  const RING_SIZE = 320;
  const RING_R = 150;
  const RING_C = 2 * Math.PI * RING_R;

  return (
    <div className="flex flex-col items-center">
      {/* Camera viewport with circular progress ring */}
      <div className="relative w-full max-w-[18rem] sm:max-w-sm">
        {/* progress ring */}
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
          viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
          aria-hidden
        >
          <circle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RING_R}
            fill="none"
            stroke="var(--saffron)"
            strokeOpacity={0.18}
            strokeWidth={6}
          />
          <circle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RING_R}
            fill="none"
            stroke="var(--saffron)"
            strokeWidth={6}
            strokeLinecap="round"
            strokeDasharray={RING_C}
            strokeDashoffset={RING_C * (1 - totalProgress)}
            className="transition-[stroke-dashoffset] duration-200 ease-out"
          />
        </svg>

        <div className="relative aspect-square w-full overflow-hidden rounded-[2rem] bg-ink shadow-elevated">
          <video
            ref={videoRef}
            playsInline
            muted
            className="absolute inset-0 h-full w-full -scale-x-100 object-cover"
          />
          {/* Ghost silhouette overlay guiding head turn */}
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div
              className={`relative h-[78%] w-[64%] rounded-[50%] ring-2 transition-all duration-300 ${
                phase === "active" && !multiFace
                  ? "ring-saffron/80"
                  : "ring-white/40"
              }`}
              style={{ boxShadow: "0 0 0 9999px oklch(0 0 0 / 0.55)" }}
            >
              {/* Direction hint chevron — points to the side the user should turn */}
              {phase === "active" && !multiFace && target !== "front" && (
                <div
                  className={`absolute top-1/2 -translate-y-1/2 ${
                    target === "left" ? "-left-3" : "-right-3"
                  } animate-fade-in`}
                  aria-hidden
                >
                  <span className="text-3xl text-saffron drop-shadow">
                    {target === "left" ? "⬅️" : "➡️"}
                  </span>
                </div>
              )}
              {/* Inner hold-progress ring */}
              {holdProgress > 0 && phase === "active" && (
                <div
                  className="pointer-events-none absolute inset-0 rounded-[50%] ring-4 ring-saffron transition-opacity"
                  style={{ opacity: 0.3 + 0.7 * holdProgress }}
                />
              )}
              {phase === "snapping" && (
                <div className="absolute inset-0 grid place-items-center">
                  <div className="grid h-16 w-16 place-items-center rounded-full bg-saffron text-ink animate-scale-in">
                    <Check className="h-8 w-8" strokeWidth={3} />
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-background/20 px-2.5 py-1 text-[11px] font-medium text-background backdrop-blur">
            <Camera className="h-3 w-3" /> Front camera
          </div>
          {/* Step counter chip */}
          <div className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-background/20 px-2.5 py-1 text-[11px] font-semibold text-background backdrop-blur">
            {capturedCount}/{POSES.length}
          </div>
          <div className="absolute inset-x-0 bottom-3 flex justify-center px-3">
            <div
              className={`max-w-full truncate rounded-full px-3 py-1.5 text-center text-xs font-medium backdrop-blur sm:text-sm ${
                multiFace && phase === "active"
                  ? "bg-destructive/90 text-destructive-foreground"
                  : "bg-background/25 text-background"
              }`}
            >
              {promptText}
            </div>
          </div>
        </div>
      </div>

      {/* 3-step progress */}
      <div className="mt-4 flex w-full max-w-sm items-center gap-2">
        {POSES.map((p, i) => {
          const captured = !!captures[p];
          const isActive = i === stepIndex && phase === "active";
          return (
            <div key={p} className="flex flex-1 flex-col items-center gap-1.5">
              <div
                className={`relative h-12 w-12 overflow-hidden rounded-xl border-2 transition-all ${
                  captured
                    ? "border-saffron"
                    : isActive
                      ? "border-saffron/60"
                      : "border-border"
                }`}
              >
                {captured ? (
                  <img
                    src={captures[p]}
                    alt={POSE_LABEL[p]}
                    className="h-full w-full -scale-x-100 object-cover"
                  />
                ) : (
                  <div className="grid h-full w-full place-items-center text-xs font-medium text-muted-foreground">
                    {i + 1}
                  </div>
                )}
                {captured && (
                  <span className="absolute right-0.5 top-0.5 grid h-4 w-4 place-items-center rounded-full bg-saffron text-ink">
                    <Check className="h-2.5 w-2.5" strokeWidth={4} />
                  </span>
                )}
              </div>
              <span
                className={`text-[11px] font-medium ${
                  captured || isActive
                    ? "text-foreground"
                    : "text-muted-foreground"
                }`}
              >
                {POSE_LABEL[p]}
              </span>
            </div>
          );
        })}
      </div>

      {error && (
        <p className="mt-3 max-w-xs text-center text-xs text-destructive">
          {error}
        </p>
      )}

      {phase === "error" ? (
        <Button
          onClick={startCamera}
          disabled={busy}
          size="lg"
          className="mt-6 h-14 w-full max-w-xs rounded-full bg-foreground text-background hover:bg-foreground/90"
        >
          <Camera className="mr-2 h-4 w-4" /> Try again
        </Button>
      ) : phase === "idle" ? (
        <p className="mt-6 max-w-xs text-center text-xs text-muted-foreground">
          Allow camera access to begin…
        </p>
      ) : phase === "done" ? (
        <Button
          disabled
          size="lg"
          className="mt-6 h-14 w-full max-w-xs rounded-full bg-foreground text-background disabled:opacity-90"
        >
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Matching…
        </Button>
      ) : (
        <p className="mt-6 max-w-xs text-center text-xs text-muted-foreground">
          Hold each pose for a moment — we'll snap automatically.
        </p>
      )}
    </div>
  );
}
