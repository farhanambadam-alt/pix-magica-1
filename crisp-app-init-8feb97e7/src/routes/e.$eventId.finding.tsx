import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Sparkles } from "lucide-react";
import { BrandedShell } from "@/components/guest/BrandedShell";
import { useGuestSession } from "@/lib/guest-session";

export const Route = createFileRoute("/e/$eventId/finding")({
  component: FindingPage,
});

function FindingPage() {
  const { eventId } = Route.useParams();
  const navigate = useNavigate();
  const { event, hasScanned, loading, galleryLoading, photos, refresh } = useGuestSession();
  const [steps, setSteps] = useState(0);
  const [hydrating, setHydrating] = useState(true);

  // Refresh session/gallery on mount so we don't bounce on stale state.
  useEffect(() => {
    let cancelled = false;
    refresh().finally(() => {
      if (!cancelled) setHydrating(false);
    });
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  // Animated progress steps for visual feedback.
  useEffect(() => {
    const t = setInterval(() => setSteps((s) => (s + 1) % 3), 700);
    return () => clearInterval(t);
  }, []);

  // Only navigate once we have a definitive answer:
  // session loaded AND (no scan → identify) OR (scan + gallery indexed → gallery)
  useEffect(() => {
    if (loading || hydrating) return;
    if (event?.isUpcoming || event?.hasEnded) {
      navigate({ to: "/e/$eventId", params: { eventId }, replace: true });
      return;
    }
    if (!hasScanned) {
      navigate({ to: "/e/$eventId/identify", params: { eventId }, replace: true });
      return;
    }
    if (galleryLoading) return;
    navigate({ to: "/e/$eventId/gallery", params: { eventId }, replace: true });
  }, [
    event?.isUpcoming,
    event?.hasEnded,
    hasScanned,
    loading,
    hydrating,
    galleryLoading,
    photos.length,
    eventId,
    navigate,
  ]);

  const labels = ["Scanning gallery…", "Matching your face…", "Loading photos…"];

  return (
    <BrandedShell eventId={eventId}>
      <div className="flex flex-col items-center pt-16 text-center">
        <div className="relative grid h-20 w-20 place-items-center rounded-full bg-gradient-warm shadow-glow animate-pulse-glow">
          <Sparkles className="h-9 w-9 text-ink" />
        </div>
        <h2 className="mt-8 font-display text-3xl font-semibold tracking-tight">
          Finding your photos
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">{labels[steps]}</p>
        <div className="mt-6 flex items-center gap-2">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className={`h-1.5 w-8 rounded-full transition-all ${
                i <= steps ? "bg-saffron" : "bg-border"
              }`}
            />
          ))}
        </div>
      </div>
    </BrandedShell>
  );
}
