import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  RefreshCw,
  Sparkles,
  ImageOff,
  Trophy,
  Share2,
  X,
  Download,
  Heart,
  UserCog,
} from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getContestStatus,
  getMyShares,
  shareToFeed,
  getMyParticipation,
} from "@/backend/contest.functions";
import {
  clearGuestSession,
  disownIdentity,
  updateIdentityName,
} from "@/backend/guest.functions";
import { BrandedShell } from "@/components/guest/BrandedShell";
import { PhotoGrid } from "@/components/guest/PhotoGrid";
import { PhotoViewer } from "@/components/guest/PhotoViewer";
import { CartBar } from "@/components/guest/CartBar";
import { BottomNav } from "@/components/guest/BottomNav";
import { GalleryLoader } from "@/components/guest/GalleryLoader";
import { StateShell } from "@/components/StateShell";
import { useGuestSession } from "@/lib/guest-session";
import { Button } from "@/components/ui/button";
import { guestPhotoDownloadUrl } from "@/lib/download";
import { downloadPhotosZip } from "@/lib/zip-download";
// Identity decision is shown as a non-blocking toast-style card (see below).
import { toast } from "sonner";

type GallerySearch = { share?: 1; contest?: 1 };

export const Route = createFileRoute("/e/$eventId/gallery")({
  validateSearch: (s: Record<string, unknown>): GallerySearch => ({
    share: s.share === 1 || s.share === "1" ? 1 : undefined,
    contest: s.contest === 1 || s.contest === "1" ? 1 : undefined,
  }),
  head: ({ params }) => ({
    meta: [
      { title: `Your photos — Pixmagic` },
      {
        name: "description",
        content: `Your private gallery from event ${params.eventId}.`,
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: GalleryPage,
});

function GalleryPage() {
  const { eventId } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const {
    event,
    studio,
    sessionId,
    identityId,
    identityStoredName,
    identityOwnerSessionId,
    displayName,
    hasScanned,
    photos,
    purchases,
    cart,
    clearCart,
    setCartIds,
    loading,
    galleryLoading,
  } = useGuestSession();
  const identityScope = identityId ?? sessionId ?? "anonymous";
  const sessionScope = sessionId ?? "anon";

  const statusQ = useQuery({
    queryKey: ["contest-status", eventId],
    queryFn: () => getContestStatus({ data: { eventId } }),
  });
  const status = statusQ.data?.status as { mode?: string } | undefined;
  const pricingAllZero =
    (event?.pricing?.all ?? 0) === 0 &&
    (event?.pricing?.single ?? 0) === 0 &&
    (event?.pricing?.bundle ?? 0) === 0;
  const isFree = status?.mode === "free" || pricingAllZero;
  const isContest = status?.mode === "social_contest";

  const sharesQ = useQuery({
    queryKey: ["my-shares", eventId, sessionScope, identityScope],
    queryFn: () => getMyShares({ data: { eventId } }),
    enabled: !!sessionId,
  });
  const sharedSet = useMemo(
    () => new Set(sharesQ.data?.photoIds ?? []),
    [sharesQ.data],
  );

  const participationQ = useQuery({
    queryKey: ["my-participation", eventId, sessionScope, identityScope],
    queryFn: () => getMyParticipation({ data: { eventId } }),
    enabled: isContest && !!sessionId,
  });
  const isParticipant = !!participationQ.data?.participant;

  const shareMode = search.share === 1;
  const contestMode = search.contest === 1;
  const inSelectionFlow = shareMode || contestMode;

  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [isZipping, setIsZipping] = useState(false);

  // Bounce back to welcome if no scan yet (after data loads).
  // MUST run in an effect — calling navigate during render breaks routing.
  useEffect(() => {
    if (!loading && (event?.isUpcoming || event?.hasEnded || !hasScanned)) {
      navigate({ to: "/e/$eventId", params: { eventId }, replace: true });
    }
  }, [loading, event?.isUpcoming, event?.hasEnded, hasScanned, eventId, navigate]);

  const unlockedCount = purchases.all
    ? photos.length
    : photos.filter((p) => purchases.photoIds.includes(p.id)).length;
  void unlockedCount;

  const allPrice = event?.pricing?.all ?? 999;
  const singlePrice = event?.pricing?.single ?? 49;

  const shareM = useMutation({
    mutationFn: async (ids: string[]) => {
      for (const id of ids) {
        await shareToFeed({ data: { eventId, photoId: id } });
      }
      return ids.length;
    },
    onSuccess: (n) => {
      toast.success(`Shared ${n} photo${n === 1 ? "" : "s"} to the feed 🎉`);
      qc.invalidateQueries({ queryKey: ["my-shares", eventId, sessionScope, identityScope] });
      qc.invalidateQueries({ queryKey: ["event-feed", eventId, sessionScope, identityScope] });
      setPendingIds([]);
      setConfirmOpen(false);
      clearCart();
      navigate({
        to: "/e/$eventId/feed",
        params: { eventId },
      });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // "Switch guest" — clears the device cookie + cached queries, then sends
  // the user to the identify (name) screen for a fresh start. We navigate
  // to /identify directly so the index page doesn't auto-redirect them
  // back to /gallery via the hasScanned check.
  const switchM = useMutation({
    mutationFn: () => clearGuestSession(),
    onSuccess: () => {
      qc.clear();
      navigate({
        to: "/e/$eventId/identify",
        params: { eventId },
        replace: true,
      });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // ── Identity decision card ──────────────────────────────────────
  // Card derives directly from session data — appears whenever this device's
  // typed name differs from the identity's canonical stored name. Persists
  // across reloads. Dismissal is keyed by identityId so it sticks per identity.
  const dismissedKey = identityId
    ? `pixmagic.identity.dismissed.${identityId}`
    : null;
  const [dismissedTick, setDismissedTick] = useState(0);
  const isDismissed =
    typeof window !== "undefined" && dismissedKey
      ? !!sessionStorage.getItem(dismissedKey)
      : false;
  void dismissedTick;

  const storedNameTrim = (identityStoredName ?? "").trim();
  const typedNameTrim = (displayName ?? "").trim();
  const showIdentityCard =
    !!identityId &&
    !!storedNameTrim &&
    !!typedNameTrim &&
    storedNameTrim.toLowerCase() !== typedNameTrim.toLowerCase() &&
    sessionId !== identityOwnerSessionId &&
    !isDismissed;

  // One-time welcome toast right after a successful restore (handoff from /scan).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const key = `pixmagic.identity.${eventId}`;
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    sessionStorage.removeItem(key);
    if (storedNameTrim) toast.success(`We recognized you as ${storedNameTrim}`);
    else toast.success("We recognized you");
  }, [eventId, storedNameTrim]);

  const dismissIdentityCard = () => {
    if (typeof window !== "undefined" && dismissedKey) {
      sessionStorage.setItem(dismissedKey, "1");
    }
    setDismissedTick((t) => t + 1);
  };

  const updateNameFn = useServerFn(updateIdentityName);
  const disownFn = useServerFn(disownIdentity);

  const adoptStoredNameM = useMutation({
    mutationFn: () =>
      updateNameFn({
        data: { eventId, name: storedNameTrim, scope: "device" },
      }),
    onSuccess: () => {
      toast.success(`Welcome back, ${storedNameTrim}`);
      qc.invalidateQueries({ queryKey: ["guest-session", eventId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateGloballyM = useMutation({
    mutationFn: () =>
      updateNameFn({
        data: { eventId, name: typedNameTrim, scope: "all" },
      }),
    onSuccess: (res) => {
      toast.success(
        `Updated to "${typedNameTrim}" on all your devices (${res.updatedCount})`,
      );
      qc.invalidateQueries({ queryKey: ["guest-session", eventId] });
      qc.invalidateQueries({ queryKey: ["guest-gallery", eventId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const disownM = useMutation({
    mutationFn: () => disownFn({ data: { eventId } }),
    onSuccess: () => {
      qc.clear();
      navigate({
        to: "/e/$eventId/identify",
        params: { eventId },
        replace: true,
      });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const keepDeviceName = () => {
    toast(`Got it, we'll call you "${typedNameTrim}" here`);
    dismissIdentityCard();
  };

  const exitMode = () =>
    navigate({ to: "/e/$eventId/gallery", params: { eventId }, search: {} });

  if (loading || galleryLoading || (sharesQ.isLoading && !sharesQ.data) || (participationQ.isLoading && !participationQ.data && isContest)) {
    return <GalleryLoader eventId={eventId} />;
  }

  // Tap-to-toggle in share/contest mode
  const togglePending = (id: string) => {
    if (sharedSet.has(id)) {
      toast("Already shared to feed");
      return;
    }
    setPendingIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  return (
    <BrandedShell eventId={eventId} hideHelp>
      <div className="pt-2">
        {/* Mode banner */}
        {inSelectionFlow && (
          <div
            role="region"
            aria-label={contestMode ? "Contest selection" : "Share selection"}
            className="fixed inset-x-0 top-3 z-40 mx-auto flex w-full max-w-md justify-center px-3 animate-fade-in"
          >
            <div className="flex w-full items-center gap-3 rounded-full border border-border/60 bg-card/95 px-3 py-2 shadow-elevated backdrop-blur">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-warm text-ink">
                {contestMode ? <Trophy className="h-4 w-4" /> : <Share2 className="h-4 w-4" />}
              </div>
              <div className="min-w-0 flex-1 text-center">
                <p className="truncate text-sm font-semibold">
                  {contestMode ? "Pick photos to enter contest" : "Pick photos to share"}
                </p>
                <p className="truncate text-[11px] text-muted-foreground">
                  Tap any photo to {contestMode ? "enter" : "share"}
                </p>
              </div>
              <button
                onClick={exitMode}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-secondary text-foreground transition hover:bg-secondary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
                aria-label="Exit selection mode"
              >
                <X className="h-5 w-5" strokeWidth={2.5} />
              </button>
            </div>
          </div>
        )}
        {inSelectionFlow && <div className="h-14" aria-hidden />}

        {/* Personalized header */}
        <div className="flex items-center gap-3 rounded-2xl border border-border/60 bg-card p-3 shadow-soft">
          <div className="relative">
            {studio?.logoUrl ? (
              <img
                src={studio.logoUrl}
                alt=""
                className="h-12 w-12 rounded-full object-cover ring-2 ring-saffron"
              />
            ) : (
              <div className="grid h-12 w-12 place-items-center rounded-full bg-gradient-warm text-sm font-bold text-ink ring-2 ring-saffron">
                {(studio?.name ?? "ST").slice(0, 2).toUpperCase()}
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Album by {studio?.name ?? "Studio"}
            </p>
            <p className="truncate font-display text-base font-semibold">
              Hello,{" "}
              <span className="text-saffron">
                {displayName?.split(" ")[0] ?? "guest"}
              </span>
            </p>
            <p className="text-xs text-muted-foreground">
              You have {photos.length} photos 🖼️
            </p>
          </div>
          <button
            type="button"
            onClick={() => switchM.mutate()}
            disabled={switchM.isPending}
            aria-label="Switch guest"
            title="Not you? Switch guest"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border/60 bg-background px-3 py-1.5 text-[11px] font-semibold text-muted-foreground transition hover:text-foreground hover:border-foreground/40 disabled:opacity-60"
          >
            <UserCog className="h-3.5 w-3.5" />
            {switchM.isPending ? "Switching…" : "Switch guest"}
          </button>
        </div>

        {/* Identity decision modal — see Dialog below the layout. */}

        {/* Switch guest moved to Profile screen */}

        {!purchases.all && !isFree && photos.length > 0 && !inSelectionFlow && (
          <button
            onClick={() => navigate({ to: "/e/$eventId/checkout", params: { eventId } })}
            className="mt-4 flex w-full items-center gap-3 rounded-2xl border border-border/60 bg-card px-4 py-3 text-left shadow-soft transition hover:border-saffron/60 hover:bg-saffron-soft/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-saffron focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-warm text-ink">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">
                Unlock all {photos.length} photos
              </div>
              <div className="truncate text-[11px] text-muted-foreground">
                HD · watermark-free · forever
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-foreground px-3 py-1 text-xs font-bold text-background">
              ₹{allPrice}
            </span>
          </button>
        )}

        {/* Bottom navigation now provides cross-screen access */}

        {photos.length === 0 && galleryLoading ? (
          <div className="mt-8">
            <StateShell
              tone="warm"
              icon={<RefreshCw className="h-6 w-6 text-saffron animate-spin" />}
              title="Indexing your gallery…"
              description="We're matching your face against every photo. This usually takes just a few seconds."
            />
          </div>
        ) : photos.length === 0 ? (
          <div className="mt-8">
            <StateShell
              tone="warm"
              icon={<ImageOff className="h-6 w-6 text-saffron" />}
              title="No photos matched yet"
              description="The photographer is still uploading. Come back in a few minutes — we'll text you the moment your gallery is ready."
              action={
                <Button
                  variant="outline"
                  className="rounded-full"
                  onClick={() => window.location.reload()}
                >
                  <RefreshCw className="mr-1.5 h-4 w-4" />
                  Check again
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <div className="mt-5 flex items-center justify-between gap-2">
              <p className="text-sm font-semibold">
                {inSelectionFlow
                  ? `${pendingIds.length} selected`
                  : selectionMode
                    ? `${cart.length} selected`
                    : "All photos"}
              </p>
              {!inSelectionFlow && photos.length > 0 ? (
                <div className="flex items-center gap-2">
                  {selectionMode && (
                    <button
                      type="button"
                      onClick={() =>
                        cart.length === photos.length
                          ? clearCart()
                          : setCartIds(photos.map((p) => p.id))
                      }
                      className="rounded-full border border-border/60 bg-background px-3 py-1 text-[11px] font-semibold text-muted-foreground transition hover:text-foreground hover:border-foreground/40"
                    >
                      {cart.length === photos.length ? "Clear all" : "Select all"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (selectionMode) clearCart();
                      setSelectionMode((m) => !m);
                    }}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                      selectionMode
                        ? "bg-foreground text-background"
                        : "border border-border/60 bg-background text-muted-foreground hover:text-foreground hover:border-foreground/40"
                    }`}
                  >
                    {selectionMode ? "Done" : "Select"}
                  </button>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {inSelectionFlow ? "Tap photos to share" : "Tap to preview"}
                </p>
              )}
            </div>

            <div className="mt-3">
              <PhotoGrid
                photos={photos}
                onOpen={(i) => setOpenIndex(i)}
                selectionMode={selectionMode}
                shareMode={inSelectionFlow}
                sharedPhotoIds={sharedSet}
                onShareTap={togglePending}
              />
            </div>
          </>
        )}

        <p className="mt-8 text-center text-[11px] text-muted-foreground">
          Delivered by Pixmagic
        </p>
      </div>

      {openIndex !== null && !inSelectionFlow && (
        <PhotoViewer
          photos={photos}
          startIndex={openIndex}
          onClose={() => setOpenIndex(null)}
          singlePrice={singlePrice}
        />
      )}

      {/* Floating share/contest action bar */}
      {inSelectionFlow && pendingIds.length > 0 && (
        <div className="fixed inset-x-3 bottom-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-full border border-border/60 bg-card px-4 py-2.5 shadow-elevated">
          <span className="text-sm font-semibold">
            {pendingIds.length} ready to {contestMode ? "enter" : "share"}
          </span>
          <Button
            onClick={() => setConfirmOpen(true)}
            className="h-10 rounded-full bg-foreground text-background hover:bg-foreground/90"
          >
            {contestMode ? <Trophy className="mr-1.5 h-4 w-4" /> : <Share2 className="mr-1.5 h-4 w-4" />}
            {contestMode ? "Enter contest" : "Share to feed"}
          </Button>
        </div>
      )}

      {/* Sticky bottom action bar — Download / Add to Moments. Stays visible
          during selection so users can act on selected photos directly. */}
      {!inSelectionFlow && photos.length > 0 && openIndex === null && (
        <div
          className="fixed inset-x-0 z-30 px-3"
          style={{
            bottom: `calc(${cart.length > 0 ? "8rem" : "4rem"} + env(safe-area-inset-bottom, 0px))`,
          }}
        >
          <div className="mx-auto flex max-w-2xl items-center gap-2 rounded-full border border-border/60 bg-card/95 px-2 py-2 shadow-elevated backdrop-blur animate-fade-in">
            <Button
              variant="ghost"
              className="h-10 min-w-0 flex-1 rounded-full px-2 text-xs font-semibold sm:px-3 sm:text-sm"
              disabled={isZipping}
              onClick={async () => {
                let list = photos;
                if (cart.length > 0) {
                  list = photos.filter((p) => cart.includes(p.id));
                } else {
                  const unlocked = photos.filter(
                    (p) => purchases.all || purchases.photoIds.includes(p.id),
                  );
                  list = unlocked.length > 0 ? unlocked : photos;
                }
                if (list.length === 0) return;
                setIsZipping(true);
                try {
                  await downloadPhotosZip(
                    list.map((p, i) => ({
                      url: guestPhotoDownloadUrl(eventId, p.id),
                      name: `photo-${String(i + 1).padStart(3, "0")}`,
                    })),
                    event?.name ?? studio?.name ?? "Event",
                  );
                } finally {
                  setIsZipping(false);
                }
              }}
            >
              <Download className="mr-1.5 h-4 w-4 shrink-0" />
              <span className="truncate">
                {isZipping
                  ? "Processing…"
                  : cart.length > 0
                    ? `Download (${cart.length})`
                    : "Download all"}
              </span>
            </Button>
            <Button
              className="h-10 min-w-0 flex-1 rounded-full bg-foreground px-2 text-xs font-semibold text-background hover:bg-foreground/90 sm:px-3 sm:text-sm"
              onClick={() => {
                if (cart.length > 0) {
                  const eligible = cart.filter((id) => !sharedSet.has(id));
                  if (eligible.length === 0) {
                    toast("All selected photos are already shared");
                    return;
                  }
                  if (eligible.length < cart.length) {
                    toast(
                      `Skipping ${cart.length - eligible.length} already shared`,
                    );
                  }
                  setPendingIds(eligible);
                  setConfirmOpen(true);
                } else {
                  navigate({
                    to: "/e/$eventId/gallery",
                    params: { eventId },
                    search: { share: 1 },
                  });
                }
              }}
            >
              <Heart className="mr-1.5 h-4 w-4 shrink-0" />
              <span className="truncate">
                {cart.length > 0 ? (
                  <>
                    <span className="sm:hidden">Add ({cart.length})</span>
                    <span className="hidden sm:inline">Add ({cart.length}) to Moments</span>
                  </>
                ) : (
                  <>
                    <span className="sm:hidden">To Moments</span>
                    <span className="hidden sm:inline">Add to Moments</span>
                  </>
                )}
              </span>
            </Button>
          </div>
        </div>
      )}

      {/* Confirm sheet */}
      {confirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[80] flex items-end justify-center bg-ink/60 p-4 backdrop-blur-sm sm:items-center"
          onClick={() => setConfirmOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-card p-5 shadow-elevated animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display text-xl tracking-tight">
              {contestMode ? "Enter these in the contest?" : "Share these to the feed?"}
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {pendingIds.length} photo{pendingIds.length === 1 ? "" : "s"} will appear in the
              event feed. Other guests can like them.
            </p>
            <div className="mt-5 flex gap-2">
              <Button
                variant="outline"
                className="h-11 flex-1 rounded-full"
                onClick={() => setConfirmOpen(false)}
                disabled={shareM.isPending}
              >
                Cancel
              </Button>
              <Button
                className="h-11 flex-1 rounded-full bg-foreground text-background hover:bg-foreground/90"
                onClick={() => shareM.mutate(pendingIds)}
                disabled={shareM.isPending}
              >
                {shareM.isPending ? "Sharing…" : "Yes, share"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {cart.length > 0 && !inSelectionFlow && <div className="h-32" />}
      {!inSelectionFlow && <CartBar eventId={eventId} />}
      {!inSelectionFlow && <BottomNav eventId={eventId} />}

      {/* Identity decision — non-blocking toast-style card under the header.
          Photos remain fully interactive. Auto-dismisses after action. */}
      {showIdentityCard && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 top-14 z-50 mx-auto flex max-w-md justify-center px-3 animate-fade-in"
        >
          <div className="w-full rounded-2xl border border-border/60 bg-card/95 p-4 shadow-elevated backdrop-blur animate-scale-in">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold">
                  We recognized you as{" "}
                  <span className="text-saffron">"{storedNameTrim}"</span>
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  You entered "{typedNameTrim}". What should we use?
                </p>
              </div>
              <button
                onClick={keepDeviceName}
                aria-label="Dismiss"
                className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-secondary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                size="sm"
                className="h-8 rounded-full text-xs"
                onClick={() => adoptStoredNameM.mutate()}
                disabled={adoptStoredNameM.isPending || updateGloballyM.isPending}
              >
                Keep {storedNameTrim}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8 rounded-full text-xs"
                onClick={() => updateGloballyM.mutate()}
                disabled={adoptStoredNameM.isPending || updateGloballyM.isPending}
              >
                {updateGloballyM.isPending ? "Updating…" : `Update to ${typedNameTrim}`}
              </Button>
              <button
                onClick={() => disownM.mutate()}
                disabled={disownM.isPending}
                className="ml-auto self-center text-[11px] text-destructive underline-offset-2 hover:underline disabled:opacity-60"
              >
                Not me?
              </button>
            </div>
          </div>
        </div>
      )}
    </BrandedShell>
  );
}
