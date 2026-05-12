import { useEffect, useState } from "react";
import { X, ChevronLeft, ChevronRight, Download, Check, Heart, Lock } from "lucide-react";
import { useGuestSession, type GuestPhoto } from "@/lib/guest-session";
import { Button } from "@/components/ui/button";
import { useParams } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getMyShares, shareToFeed, unshareFromFeed } from "@/backend/contest.functions";
import { toast } from "sonner";
import { downloadFile, guestPhotoDownloadUrl } from "@/lib/download";

export function PhotoViewer({
  photos,
  startIndex,
  onClose,
  singlePrice,
}: {
  photos: GuestPhoto[];
  startIndex: number;
  onClose: () => void;
  singlePrice: number;
}) {
  const { eventId } = useParams({ strict: false }) as { eventId: string };
  const qc = useQueryClient();
  const [index, setIndex] = useState(startIndex);
  const [zoomed, setZoomed] = useState(false);
  const { isUnlocked, toggleCart, sessionId, identityId, event, studio } = useGuestSession();
  const watermarkEnabled = event?.watermarkEnabled ?? true;
  const watermarkText = `Pixmagic · ${studio?.name ?? "Studio"}`;
  const identityScope = identityId ?? sessionId ?? "anonymous";

  const sharesQ = useQuery({
    queryKey: ["my-shares", eventId, identityScope],
    queryFn: () => getMyShares({ data: { eventId } }),
    enabled: !!eventId && !!sessionId,
  });
  const sharedSet = new Set(sharesQ.isFetching ? [] : sharesQ.data?.photoIds ?? []);

  const shareM = useMutation({
    mutationFn: (photoId: string) => shareToFeed({ data: { eventId, photoId } }),
    onSuccess: () => {
      toast.success("Shared to feed 🎉");
      qc.invalidateQueries({ queryKey: ["my-shares", eventId, identityScope] });
      qc.invalidateQueries({ queryKey: ["event-feed", eventId, identityScope] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const unshareM = useMutation({
    mutationFn: (photoId: string) => unshareFromFeed({ data: { eventId, photoId } }),
    onSuccess: () => {
      toast("Removed from feed");
      qc.invalidateQueries({ queryKey: ["my-shares", eventId, identityScope] });
      qc.invalidateQueries({ queryKey: ["event-feed", eventId, identityScope] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const photo = photos[index];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") setIndex((i) => Math.min(photos.length - 1, i + 1));
      if (e.key === "ArrowLeft") setIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, photos.length]);

  // touch swipe
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const onTouchStart = (e: React.TouchEvent) => setTouchStart(e.touches[0].clientX);
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStart == null) return;
    const dx = e.changedTouches[0].clientX - touchStart;
    if (Math.abs(dx) > 50) {
      if (dx < 0) setIndex((i) => Math.min(photos.length - 1, i + 1));
      else setIndex((i) => Math.max(0, i - 1));
    }
    setTouchStart(null);
  };

  if (!photo || sharesQ.isFetching) return null;
  const unlocked = isUnlocked(photo.id);
  const isShared = sharedSet.has(photo.id);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-ink text-background animate-fade-in">
      <div className="flex items-center justify-between px-4 pt-[max(env(safe-area-inset-top),1rem)] pb-3">
        <button
          onClick={onClose}
          className="grid h-10 w-10 place-items-center rounded-full bg-background/10 backdrop-blur hover:bg-background/20"
          aria-label="Close"
        >
          <X className="h-5 w-5" />
        </button>
        <div className="text-sm font-medium opacity-80">
          {index + 1} / {photos.length}
        </div>
        <div className="w-10" />
      </div>

      <div
        className="relative flex flex-1 items-center justify-center overflow-hidden"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <img
          src={photo.url || photo.thumbUrl}
          alt=""
          onClick={() => setZoomed((z) => !z)}
          className={`max-h-[90vh] max-w-full select-none object-contain transition-transform duration-300 ${
            zoomed ? "scale-150 cursor-zoom-out" : "cursor-zoom-in"
          }`}
        />

        {!unlocked && watermarkEnabled && (
          <div
            className="pointer-events-none absolute inset-0 overflow-hidden"
            aria-hidden
          >
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-12">
              {[0, 1, 2, 3, 4].map((row) => (
                <span
                  key={row}
                  className="-rotate-[30deg] select-none whitespace-nowrap text-base font-semibold uppercase tracking-[0.4em] text-white/30 drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)] sm:text-xl"
                >
                  {watermarkText}&nbsp;&nbsp;·&nbsp;&nbsp;{watermarkText}&nbsp;&nbsp;·&nbsp;&nbsp;{watermarkText}
                </span>
              ))}
            </div>
          </div>
        )}

        <button
          onClick={() => setIndex((i) => Math.max(0, i - 1))}
          disabled={index === 0}
          className="absolute left-2 top-1/2 hidden -translate-y-1/2 items-center justify-center rounded-full bg-background/10 p-2 backdrop-blur hover:bg-background/20 disabled:opacity-30 sm:inline-flex"
          aria-label="Previous"
        >
          <ChevronLeft className="h-6 w-6" />
        </button>
        <button
          onClick={() => setIndex((i) => Math.min(photos.length - 1, i + 1))}
          disabled={index === photos.length - 1}
          className="absolute right-2 top-1/2 hidden -translate-y-1/2 items-center justify-center rounded-full bg-background/10 p-2 backdrop-blur hover:bg-background/20 disabled:opacity-30 sm:inline-flex"
          aria-label="Next"
        >
          <ChevronRight className="h-6 w-6" />
        </button>
      </div>

      <div className="border-t border-background/10 bg-ink/60 px-4 py-3 backdrop-blur pb-[max(env(safe-area-inset-bottom),0.75rem)]">
        {unlocked ? (
          <div className="flex flex-col gap-2">
            <Button
              size="lg"
              className="w-full rounded-full bg-saffron text-ink hover:bg-saffron/90"
              onClick={() => downloadFile(guestPhotoDownloadUrl(eventId, photo.id))}
            >
              <Download className="mr-2 h-4 w-4" /> Download
            </Button>
            <Button
              size="lg"
              variant="outline"
              disabled={shareM.isPending || unshareM.isPending}
              onClick={() => {
                if (isShared) unshareM.mutate(photo.id);
                else shareM.mutate(photo.id);
              }}
              className="w-full rounded-full border-background/20 bg-background/10 text-background hover:bg-background/20 hover:text-background"
            >
              {isShared ? (
                <>
                  <Check className="mr-2 h-4 w-4" /> In Moments — Remove
                </>
              ) : (
                <>
                  <Heart className="mr-2 h-4 w-4" /> Add to Moments
                </>
              )}
            </Button>
          </div>
        ) : (
          <Button
            onClick={() => toggleCart(photo.id)}
            size="lg"
            className="w-full rounded-full bg-saffron text-ink hover:bg-saffron/90"
          >
            <Lock className="mr-2 h-4 w-4" /> Unlock · ₹{singlePrice}
          </Button>
        )}
      </div>
    </div>
  );
}
