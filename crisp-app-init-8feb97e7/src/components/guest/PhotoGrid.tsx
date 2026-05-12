import { Check, Share2, Lock, Heart } from "lucide-react";
import { useGuestSession, type GuestPhoto } from "@/lib/guest-session";

export function PhotoGrid({
  photos,
  onOpen,
  selectionMode = false,
  shareMode = false,
  sharedPhotoIds,
  onShareTap,
}: {
  photos: GuestPhoto[];
  onOpen: (index: number) => void;
  /** When true, single tap toggles selection instead of opening preview. */
  selectionMode?: boolean;
  shareMode?: boolean;
  sharedPhotoIds?: Set<string>;
  onShareTap?: (photoId: string) => void;
}) {
  const { isInCart, toggleCart, isUnlocked, event, studio } = useGuestSession();
  const watermarkEnabled = event?.watermarkEnabled ?? true;
  const watermarkText = `Pixmagic · ${studio?.name ?? "Studio"}`;

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="list">
      {photos.map((p, i) => {
        const selected = isInCart(p.id);
        const isShared = sharedPhotoIds?.has(p.id) ?? false;
        const unlocked = isUnlocked(p.id);
        const showWatermark = !unlocked && watermarkEnabled;
        const lockedForShare = shareMode && !unlocked;
        const blockedShared = shareMode && isShared;
        const disabledTap = lockedForShare || blockedShared;
        return (
          <button
            key={p.id}
            type="button"
            role="listitem"
            aria-label={
              shareMode
                ? isShared
                  ? `Photo ${i + 1} already shared`
                  : `Photo ${i + 1}. Tap to share to feed.`
                : selected
                  ? `Photo ${i + 1} selected. Tap to deselect.`
                  : `Photo ${i + 1}. Tap to select.`
            }
            onClick={() => {
              if (shareMode) {
                if (disabledTap) return;
                onShareTap?.(p.id);
              } else if (selectionMode) {
                toggleCart(p.id);
              } else {
                onOpen(i);
              }
            }}
            disabled={disabledTap}
            aria-disabled={disabledTap}
            className={`group relative aspect-[3/4] w-full overflow-hidden rounded-2xl bg-muted shadow-soft outline-none transition-transform animate-fade-up active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-saffron focus-visible:ring-offset-2 focus-visible:ring-offset-background ${blockedShared ? "opacity-50 grayscale" : ""}`}
            style={{ animationDelay: `${Math.min(i, 18) * 35}ms`, animationFillMode: "both" }}
          >
            {p.thumbUrl ? (
              <img
                src={p.thumbUrl}
                alt={`Event photo ${i + 1}`}
                loading="lazy"
                className={`h-full w-full object-cover transition-all duration-500 ${
                  selected ? "scale-95" : "group-hover:scale-105"
                }`}
              />
            ) : (
              <div className="h-full w-full animate-pulse bg-muted" />
            )}

            {/* Persistent "Shared" badge — visible whenever the photo is in Moments. */}
            {isShared && (
              <div
                className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-foreground/85 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-background shadow-soft backdrop-blur"
                aria-label="Already shared to Moments"
                title="Shared to Moments"
              >
                <Heart className="h-2.5 w-2.5 fill-current" strokeWidth={0} /> Shared
              </div>
            )}

            {/* Diagonal watermark overlay (preview-only) */}
            {showWatermark && (
              <div
                className="pointer-events-none absolute inset-0 overflow-hidden"
                aria-hidden
              >
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="-rotate-[30deg] select-none whitespace-nowrap text-[10px] font-semibold uppercase tracking-[0.3em] text-white/55 drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)] sm:text-xs">
                    {watermarkText}
                  </span>
                </div>
              </div>
            )}

            {/* Share chip in share mode */}
            {shareMode && !isShared && !lockedForShare && (
              <div className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-saffron px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-ink shadow-soft">
                <Share2 className="h-3 w-3" strokeWidth={2.5} /> Tap to share
              </div>
            )}

            {/* Locked chip in share mode for unpurchased photos */}
            {lockedForShare && (
              <div className="absolute inset-0 grid place-items-center bg-ink/40">
                <div className="inline-flex items-center gap-1 rounded-full bg-ink/80 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-background shadow-soft">
                  <Lock className="h-3 w-3" strokeWidth={2.5} /> Unlock to share
                </div>
              </div>
            )}

            <div
              className={`pointer-events-none absolute inset-0 rounded-2xl ring-2 transition-all ${
                selected
                  ? "ring-saffron ring-offset-2 ring-offset-background"
                  : "ring-transparent"
              }`}
            />
            {selected && !shareMode && (
              <div className="absolute left-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-saffron text-ink shadow-soft animate-scale-in">
                <Check className="h-4 w-4" strokeWidth={3} aria-hidden />
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
}
