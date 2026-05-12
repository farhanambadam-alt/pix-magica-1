import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getLeaderboard,
  getContestStatus,
  getMyParticipation,
  joinContest,
  leaveContest,
  updateMyUpi,
} from "@/backend/contest.functions";
import { BrandedShell } from "@/components/guest/BrandedShell";
import { GalleryLoader } from "@/components/guest/GalleryLoader";
import { useGuestSession } from "@/lib/guest-session";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Trophy, Crown, Heart, Gift, Sparkles, ArrowLeft } from "lucide-react";
import { inr } from "@/lib/inr";
import { toast } from "sonner";

export const Route = createFileRoute("/e/$eventId/leaderboard")({
  head: () => ({ meta: [{ title: "Leaderboard — Pixmagic" }, { name: "robots", content: "noindex" }] }),
  component: LeaderboardPage,
});

function LeaderboardPage() {
  const { eventId } = Route.useParams();
  const qc = useQueryClient();
  const { sessionId, identityId, loading } = useGuestSession();
  const identityScope = identityId ?? sessionId ?? "anonymous";
  const sessionScope = sessionId ?? "anon";
  const [scope, setScope] = useState<"all" | "week">("all");
  const [optInOpen, setOptInOpen] = useState(false);
  const [confettied, setConfettied] = useState(false);

  const statusQ = useQuery({
    queryKey: ["contest-status", eventId],
    queryFn: () => getContestStatus({ data: { eventId } }),
    refetchInterval: 15000,
  });
  const meQ = useQuery({
    queryKey: ["my-participation", eventId, sessionScope, identityScope],
    queryFn: () => getMyParticipation({ data: { eventId } }),
    enabled: !!sessionId,
  });
  const lbQ = useQuery({
    queryKey: ["leaderboard", eventId, sessionScope, identityScope, scope],
    queryFn: () => getLeaderboard({ data: { eventId, scope } }),
    enabled: !!sessionId,
    refetchInterval: 8000,
  });

  const status = statusQ.data?.status as
    | {
        mode: string;
        cash_pool_inr: number;
        prize_title: string | null;
        prize_image_url: string | null;
        frozen: boolean;
      }
    | undefined;
  const entries = lbQ.data?.entries ?? [];
  const me = lbQ.data?.me ?? null;
  const top3 = entries.slice(0, 3);
  const rest = entries.slice(3, 10);

  // Confetti once if user is in top 3
  useEffect(() => {
    if (confettied || !me || me.rank > 3) return;
    setConfettied(true);
    void burstConfetti();
  }, [me, confettied]);

  if (loading || meQ.isFetching || lbQ.isFetching) return <GalleryLoader eventId={eventId} rows={2} />;

  if (status && status.mode !== "social_contest") {
    return (
      <BrandedShell eventId={eventId}>
        <div className="py-16 text-center">
          <Trophy className="mx-auto h-10 w-10 text-muted-foreground" />
          <h1 className="mt-3 font-display text-2xl">No contest for this event</h1>
          <Link to="/e/$eventId/gallery" params={{ eventId }} className="mt-4 inline-block text-sm underline">
            Back to your photos
          </Link>
        </div>
      </BrandedShell>
    );
  }

  return (
    <BrandedShell eventId={eventId}>
      <div className="space-y-5 pb-28 pt-2">
        <Link to="/e/$eventId/gallery" params={{ eventId }} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <ArrowLeft className="h-3.5 w-3.5" /> Back
        </Link>

        {/* PRIZE HERO */}
        <Card className="overflow-hidden border-saffron/30 bg-gradient-to-br from-saffron-soft/80 via-card to-card p-5 shadow-elevated">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-saffron">
            <Sparkles className="h-3.5 w-3.5" /> Top liker wins
          </div>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {status?.prize_image_url && (
              <div className="flex items-center gap-3 rounded-2xl bg-card/60 p-3">
                <img
                  src={status.prize_image_url}
                  alt={status.prize_title ?? "Prize"}
                  className="h-20 w-20 rounded-xl object-cover"
                />
                <div>
                  <div className="text-xs text-muted-foreground">Gift</div>
                  <div className="font-display text-lg leading-tight">{status.prize_title ?? "Surprise"}</div>
                </div>
              </div>
            )}
            {(status?.cash_pool_inr ?? 0) > 0 && (
              <div className="rounded-2xl bg-card/60 p-3">
                <div className="text-xs text-muted-foreground">Cash pool</div>
                <div className="font-display text-3xl tabular-nums">
                  {inr(status?.cash_pool_inr ?? 0)}
                </div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">grows with every download</div>
              </div>
            )}
          </div>
          {status?.frozen && (
            <div className="mt-3 rounded-xl bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
              ❄️ Standings are frozen — final rankings shown below.
            </div>
          )}
        </Card>

        {/* SCOPE TABS */}
        <div className="flex gap-1 rounded-xl bg-secondary/60 p-1">
          {(["all", "week"] as const).map((s) => (
            <button
              key={s}
              onClick={() => setScope(s)}
              className={`flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                scope === s ? "bg-card shadow-soft" : "text-muted-foreground"
              }`}
            >
              {s === "all" ? "All-time" : "This week"}
            </button>
          ))}
        </div>

        {/* PODIUM */}
        {top3.length > 0 ? (
          <div className="grid grid-cols-3 items-end gap-2">
            <PodiumPillar entry={top3[1]} place={2} height="h-24" />
            <PodiumPillar entry={top3[0]} place={1} height="h-32" />
            <PodiumPillar entry={top3[2]} place={3} height="h-20" />
          </div>
        ) : (
          <Card className="p-6 text-center text-sm text-muted-foreground">
            No entries yet. Be the first — share a photo to the feed!
          </Card>
        )}

        {/* RANKS 4-10 */}
        {rest.length > 0 && (
          <Card className="divide-y divide-border/60 overflow-hidden p-0">
            {rest.map((e) => (
              <div
                key={e.participantId}
                className={`flex items-center gap-3 px-4 py-3 ${e.isMe ? "bg-saffron-soft/40" : ""}`}
              >
                <div className="w-7 text-sm font-semibold tabular-nums text-muted-foreground">#{e.rank}</div>
                <div className="flex-1 truncate text-sm">
                  {e.isMe ? (
                    <span className="font-medium">You</span>
                  ) : (
                    <span className="text-muted-foreground">Guest #{e.guestSessionId.slice(0, 4).toUpperCase()}</span>
                  )}
                </div>
                <div className="flex items-center gap-1 text-sm tabular-nums">
                  <Heart className="h-3.5 w-3.5 text-rose-500" />
                  {e.likeCount}
                </div>
              </div>
            ))}
          </Card>
        )}

        {!meQ.data?.participant && (
          <Button
            onClick={() => setOptInOpen(true)}
            className="h-12 w-full rounded-2xl bg-foreground text-background"
          >
            <Trophy className="mr-2 h-4 w-4" /> Join the contest
          </Button>
        )}
      </div>

      {/* STICKY MY RANK */}
      {me && (
        <div className="fixed inset-x-0 bottom-3 z-40 mx-auto max-w-md px-4">
          <Card className="flex items-center justify-between rounded-full border-border/60 px-4 py-2.5 shadow-elevated">
            <div className="text-sm">
              <span className="font-medium">Your rank:</span> #{me.rank} ·{" "}
              <span className="text-muted-foreground">{me.likeCount} likes</span>
            </div>
            <Heart className="h-4 w-4 text-rose-500" />
          </Card>
        </div>
      )}

      <OptInSheet
        open={optInOpen}
        onClose={() => setOptInOpen(false)}
        eventId={eventId}
        needsUpi={(status?.cash_pool_inr ?? 0) > 0}
        onJoined={() => {
          qc.invalidateQueries({ queryKey: ["my-participation", eventId, identityScope] });
          qc.invalidateQueries({ queryKey: ["leaderboard", eventId, identityScope] });
          setOptInOpen(false);
        }}
      />

      {meQ.data?.participant && (
        <div className="mt-2 text-center">
          <button
            onClick={async () => {
              await leaveContest({ data: { eventId } });
              qc.invalidateQueries({ queryKey: ["my-participation", eventId, identityScope] });
              qc.invalidateQueries({ queryKey: ["leaderboard", eventId, identityScope] });
              toast("You've left the contest");
            }}
            className="text-[11px] text-muted-foreground underline"
          >
            Leave contest
          </button>
        </div>
      )}
    </BrandedShell>
  );
}

function PodiumPillar({
  entry,
  place,
  height,
}: {
  entry: { displayName: string; likeCount: number; isMe: boolean } | undefined;
  place: 1 | 2 | 3;
  height: string;
}) {
  if (!entry) return <div />;
  const colors =
    place === 1
      ? "from-amber-300 to-amber-500"
      : place === 2
      ? "from-slate-300 to-slate-400"
      : "from-orange-300 to-orange-400";
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex flex-col items-center">
        {place === 1 && <Crown className="h-5 w-5 text-amber-500" />}
        <div className="grid h-12 w-12 place-items-center rounded-full bg-gradient-warm text-base font-semibold text-ink">
          {entry.displayName.slice(0, 1).toUpperCase()}
        </div>
        <div className="mt-1 max-w-[5rem] truncate text-xs font-medium">
          {entry.isMe ? "You" : entry.displayName}
        </div>
        <div className="text-[11px] text-muted-foreground">{entry.likeCount} ♥</div>
      </div>
      <div className={`w-full rounded-t-2xl bg-gradient-to-b ${colors} ${height} grid place-items-center text-2xl font-bold text-white`}>
        {place}
      </div>
    </div>
  );
}

function OptInSheet({
  open,
  onClose,
  eventId,
  needsUpi,
  onJoined,
}: {
  open: boolean;
  onClose: () => void;
  eventId: string;
  needsUpi: boolean;
  onJoined: () => void;
}) {
  const [name, setName] = useState("");
  const [upi, setUpi] = useState("");
  const m = useMutation({
    mutationFn: () => joinContest({ data: { eventId, displayName: name.trim(), upiId: upi.trim() } }),
    onSuccess: () => {
      toast.success("You're in 🎉");
      onJoined();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="bottom" className="rounded-t-3xl">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Trophy className="h-5 w-5 text-saffron" /> Join the contest?
          </SheetTitle>
        </SheetHeader>
        <ul className="mt-3 space-y-1.5 text-sm text-muted-foreground">
          <li>• Your shared photos can earn likes</li>
          <li>• Top 3 win the prize at event end</li>
          <li>• You'll appear on the leaderboard with a display name</li>
          <li>• Leave anytime — your photos stay private otherwise</li>
        </ul>
        <div className="mt-4 space-y-3">
          <div>
            <Label className="text-xs">Display name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="e.g. Aarav K." className="h-11 rounded-xl" />
          </div>
          {needsUpi && (
            <div>
              <Label className="text-xs">UPI ID (for prize payout)</Label>
              <Input value={upi} onChange={(e) => setUpi(e.target.value)} maxLength={80} placeholder="name@bank" className="h-11 rounded-xl" />
            </div>
          )}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={onClose} className="h-11 rounded-xl">Maybe later</Button>
          <Button
            disabled={!name.trim() || m.isPending}
            onClick={() => m.mutate()}
            className="h-11 rounded-xl bg-foreground text-background"
          >
            {m.isPending ? "Joining…" : "Join contest"}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

async function burstConfetti() {
  // tiny inline confetti using DOM — no extra dep
  if (typeof window === "undefined") return;
  const root = document.createElement("div");
  root.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:60;overflow:hidden;";
  document.body.appendChild(root);
  const colors = ["#f59e0b", "#ef4444", "#10b981", "#3b82f6", "#a855f7"];
  for (let i = 0; i < 60; i++) {
    const p = document.createElement("div");
    const sz = 6 + Math.random() * 8;
    p.style.cssText = `position:absolute;left:${Math.random() * 100}%;top:-20px;width:${sz}px;height:${sz}px;background:${colors[i % colors.length]};border-radius:2px;transform:rotate(${Math.random() * 360}deg);transition:transform 2.4s ease-out, top 2.4s ease-out, opacity 2.4s;`;
    root.appendChild(p);
    requestAnimationFrame(() => {
      p.style.top = `${80 + Math.random() * 20}%`;
      p.style.transform = `translateX(${(Math.random() - 0.5) * 200}px) rotate(${Math.random() * 720}deg)`;
      p.style.opacity = "0";
    });
  }
  setTimeout(() => root.remove(), 2800);
}
