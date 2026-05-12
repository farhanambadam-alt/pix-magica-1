import { useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getEventFeed,
  toggleLike,
  unshareFromFeed,
  getContestStatus,
  getLeaderboard,
} from "@/backend/contest.functions";
import { BrandedShell } from "@/components/guest/BrandedShell";
import { BottomNav } from "@/components/guest/BottomNav";
import { GalleryLoader } from "@/components/guest/GalleryLoader";
import { useGuestSession } from "@/lib/guest-session";
import { Heart, Crown, Sparkles, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export const Route = createFileRoute("/e/$eventId/feed")({
  head: () => ({
    meta: [
      { title: "Moments — Pixmagic" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: FeedPage,
});

function FeedPage() {
  const { eventId } = Route.useParams();
  const [removingIds, setRemovingIds] = useState<Set<string>>(new Set());
  const qc = useQueryClient();
  const { sessionId, identityId, loading } = useGuestSession();
  const identityScope = identityId ?? sessionId ?? "anonymous";
  const sessionScope = sessionId ?? "anon";

  const feedQ = useQuery({
    queryKey: ["event-feed", eventId, sessionScope, identityScope],
    queryFn: () => getEventFeed({ data: { eventId } }),
    enabled: !!sessionId,
  });
  const statusQ = useQuery({
    queryKey: ["contest-status", eventId],
    queryFn: () => getContestStatus({ data: { eventId } }),
  });
  const lbQ = useQuery({
    queryKey: ["leaderboard", eventId, sessionScope, identityScope, "all"],
    queryFn: () => getLeaderboard({ data: { eventId, scope: "all" } }),
    enabled: !!sessionId,
  });

  useEffect(() => {
    const channel = supabase
      .channel(`feed-${eventId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "photo_likes", filter: `event_id=eq.${eventId}` }, () => {
        qc.invalidateQueries({ queryKey: ["event-feed", eventId, sessionScope, identityScope] });
        qc.invalidateQueries({ queryKey: ["leaderboard", eventId, sessionScope, identityScope, "all"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "shared_photos", filter: `event_id=eq.${eventId}` }, () => {
        qc.invalidateQueries({ queryKey: ["event-feed", eventId, sessionScope, identityScope] });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [eventId, sessionScope, identityScope, qc]);

  const likeM = useMutation({
    mutationFn: (sharedPhotoId: string) => toggleLike({ data: { eventId, sharedPhotoId } }),
    onMutate: async (sharedPhotoId) => {
      await qc.cancelQueries({ queryKey: ["event-feed", eventId, sessionScope, identityScope] });
      const prev = qc.getQueryData<any>(["event-feed", eventId, sessionScope, identityScope]);
      qc.setQueryData(["event-feed", eventId, sessionScope, identityScope], (old: any) => {
        if (!old) return old;
        return {
          items: old.items.map((it: any) =>
            it.id === sharedPhotoId
              ? { ...it, likedByMe: !it.likedByMe, likeCount: it.likeCount + (it.likedByMe ? -1 : 1) }
              : it,
          ),
        };
      });
      return { prev };
    },
    onError: (e: Error, _id, ctx) => {
      if (ctx?.prev) qc.setQueryData(["event-feed", eventId, sessionScope, identityScope], ctx.prev);
      toast.error(e.message);
    },
  });

  const unshareM = useMutation({
    mutationFn: (photoId: string) => unshareFromFeed({ data: { eventId, photoId } }),
    onMutate: async (photoId) => {
      await qc.cancelQueries({ queryKey: ["event-feed", eventId, sessionScope, identityScope] });
      const prev = qc.getQueryData<any>(["event-feed", eventId, sessionScope, identityScope]);
      // Mark for fade-out animation, then filter from cache after the animation runs.
      setRemovingIds((s) => new Set(s).add(photoId));
      setTimeout(() => {
        qc.setQueryData(["event-feed", eventId, sessionScope, identityScope], (old: any) => {
          if (!old) return old;
          return { ...old, items: old.items.filter((it: any) => it.photoId !== photoId) };
        });
        setRemovingIds((s) => {
          const next = new Set(s);
          next.delete(photoId);
          return next;
        });
      }, 280);
      return { prev };
    },
    onSuccess: () => {
      toast("Removed from feed");
      qc.invalidateQueries({ queryKey: ["event-feed", eventId, sessionScope, identityScope] });
      qc.invalidateQueries({ queryKey: ["my-shares", eventId, sessionScope, identityScope] });
    },
    onError: (e: Error, _id, ctx) => {
      if (ctx?.prev) qc.setQueryData(["event-feed", eventId, sessionScope, identityScope], ctx.prev);
      toast.error(e.message);
    },
  });

  const items = feedQ.data?.items ?? [];
  const status = statusQ.data?.status as { mode?: string } | undefined;
  const isContest = status?.mode === "social_contest";
  const topLikers = (lbQ.data?.entries ?? []).slice(0, 10);

  if (loading || (feedQ.isLoading && !feedQ.data) || (lbQ.isLoading && !lbQ.data)) return <GalleryLoader eventId={eventId} rows={3} />;

  return (
    <BrandedShell eventId={eventId}>
      <div className="space-y-4 pb-28 pt-2">
        <header>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Moments</h1>
          <p className="text-xs text-muted-foreground">Shared by guests at this event</p>
        </header>

        {/* Top Moments — Instagram story-bubble rail */}
        {topLikers.length > 0 && (
          <div className="-mx-4 overflow-x-auto px-4 pt-5">
            <div className="flex items-end gap-4 pb-1">
              <p className="mr-1 self-center text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                Top
              </p>
              {topLikers.map((p, i) => {
                const initials = p.displayName.slice(0, 2).toUpperCase();
                const isGold = i === 0;
                const isSilver = i === 1;
                return (
                  <div
                    key={p.participantId}
                    className="relative flex w-16 shrink-0 flex-col items-center gap-1"
                    aria-label={isGold ? "#1" : isSilver ? "#2" : undefined}
                  >
                    {isGold && (
                      <Crown
                        className="absolute -top-2 right-0 z-10 h-5 w-5 rotate-12 fill-amber-400 text-amber-500 drop-shadow"
                        strokeWidth={1.5}
                      />
                    )}
                    {isSilver && (
                      <Crown
                        className="absolute -top-2 right-0 z-10 h-5 w-5 rotate-12 fill-slate-300 text-slate-400 drop-shadow"
                        strokeWidth={1.5}
                      />
                    )}
                    <div
                      className={`rounded-full p-[2px] ${
                        isGold
                          ? "bg-gradient-to-tr from-amber-300 via-saffron to-rose ring-2 ring-amber-400 ring-offset-2 ring-offset-background"
                          : isSilver
                            ? "bg-gradient-to-tr from-slate-200 via-slate-300 to-slate-400 ring-2 ring-slate-300 ring-offset-2 ring-offset-background"
                            : "bg-gradient-to-tr from-saffron via-marigold to-rose"
                      }`}
                    >
                      <div className="rounded-full bg-background p-[2px]">
                        <div className="grid h-14 w-14 place-items-center rounded-full bg-gradient-warm text-sm font-bold text-ink">
                          {initials}
                        </div>
                      </div>
                    </div>
                    <span className="w-full truncate text-center text-[11px] font-semibold">
                      {p.displayName.split(" ")[0]}
                    </span>
                    <span className="text-[10px] text-muted-foreground">{p.likeCount} ❤</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {feedQ.isLoading ? (
          <div className="space-y-4">
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="aspect-square animate-pulse rounded-2xl bg-muted" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-3xl border border-border/60 bg-card p-8 text-center shadow-soft">
            <Sparkles className="mx-auto h-8 w-8 text-saffron" />
            <p className="mt-3 font-display text-lg">Nothing shared yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Open My Photos and add some to Moments.
            </p>
          </div>
        ) : (
          <div className="-mx-4 space-y-6">
            {items.map((item: any) => (
              <FeedPost
                key={item.id}
                item={item}
                isRemoving={removingIds.has(item.photoId)}
                onLike={() => likeM.mutate(item.id)}
                onUnshare={() => unshareM.mutate(item.photoId)}
              />
            ))}
          </div>
        )}
      </div>
      <BottomNav eventId={eventId} />
    </BrandedShell>
  );
}

function FeedPost({
  item,
  isRemoving,
  onLike,
  onUnshare,
}: {
  item: {
    id: string;
    photoId: string;
    sharerName: string;
    url: string;
    thumbUrl: string;
    ratio: number;
    likeCount: number;
    likedByMe: boolean;
    isMine: boolean;
  };
  isRemoving?: boolean;
  onLike: () => void;
  onUnshare: () => void;
}) {
  const lastTap = useRef<number>(0);
  const [burst, setBurst] = useState(false);

  const handleTap = () => {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      // double tap
      if (!item.isMine && !item.likedByMe) onLike();
      setBurst(true);
      setTimeout(() => setBurst(false), 700);
    }
    lastTap.current = now;
  };

  const trimmedName = (item.sharerName ?? "").trim();
  const displayName = item.isMine ? "You" : trimmedName.length > 0 ? trimmedName : "Guest";
  const initials = displayName.slice(0, 2).toUpperCase();

  return (
    <article
      className={`overflow-hidden rounded-2xl border border-border/60 bg-card shadow-soft transition-all duration-300 ease-out ${
        isRemoving ? "scale-95 opacity-0" : "opacity-100"
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <div className="rounded-full bg-gradient-to-tr from-saffron via-marigold to-rose p-[2px]">
            <div className="grid h-8 w-8 place-items-center rounded-full bg-card text-[11px] font-bold">
              {initials}
            </div>
          </div>
          <span className="text-sm font-semibold">{displayName}</span>
        </div>
        {item.isMine && (
          <button
            onClick={onUnshare}
            aria-label="Remove from feed"
            className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Image with double-tap heart */}
      <div
        onClick={handleTap}
        className="relative w-full select-none bg-muted"
        style={{ aspectRatio: item.ratio ? `1 / ${item.ratio}` : "1 / 1" }}
      >
        <img
          src={item.thumbUrl || item.url}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover"
          draggable={false}
        />
        {burst && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <Heart
              className="h-32 w-32 fill-rose text-rose drop-shadow-2xl animate-scale-in"
              strokeWidth={1.5}
            />
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="flex items-center gap-3 px-3 py-2.5">
        <button
          onClick={onLike}
          disabled={item.isMine}
          aria-pressed={item.likedByMe}
          aria-label={item.likedByMe ? "Unlike" : "Like"}
          className={`transition active:scale-90 ${item.isMine ? "opacity-40" : ""}`}
        >
          <Heart
            className={`h-7 w-7 transition ${
              item.likedByMe ? "fill-rose text-rose" : "text-foreground"
            }`}
            strokeWidth={item.likedByMe ? 0 : 2}
          />
        </button>
        <span className="text-sm font-semibold tabular-nums">
          {item.likeCount} {item.likeCount === 1 ? "like" : "likes"}
        </span>
      </div>
    </article>
  );
}
