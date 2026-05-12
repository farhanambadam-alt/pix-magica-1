import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getContestStatus,
  getPayout,
  updateMonetization,
  finalizeWinner,
  markPrizePaid,
} from "@/backend/contest.functions";
import { getEventDetail, updateEvent } from "@/backend/studio.functions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Trophy, ImageIcon, Gift, Check, Snowflake, IndianRupee, Droplets } from "lucide-react";
import { inr } from "@/lib/inr";
import { toast } from "sonner";

export const Route = createFileRoute("/studio/events/$eventId/monetization")({
  component: MonetizationPage,
});

type Mode = "pay_per_image" | "social_contest" | "free";

function MonetizationPage() {
  const { eventId } = Route.useParams();
  const qc = useQueryClient();

  const statusQ = useQuery({
    queryKey: ["contest-status", eventId],
    queryFn: () => getContestStatus({ data: { eventId } }),
  });
  const payoutQ = useQuery({
    queryKey: ["studio", "payout", eventId],
    queryFn: () => getPayout({ data: { eventId } }),
  });
  const eventQ = useQuery({
    queryKey: ["studio", "event", eventId],
    queryFn: () => getEventDetail({ data: { eventId } }),
  });

  const status = statusQ.data?.status as
    | {
        mode: Mode;
        pool_percent: number;
        cash_pool_inr: number;
        prize_title: string | null;
        prize_image_url: string | null;
        frozen: boolean;
        frozen_at: string | null;
      }
    | undefined;

  const [mode, setMode] = useState<Mode>("pay_per_image");
  const [poolPercent, setPoolPercent] = useState(20);
  const [prizeTitle, setPrizeTitle] = useState("");
  const [prizeImageUrl, setPrizeImageUrl] = useState("");
  const [hydrated, setHydrated] = useState(false);

  const event = eventQ.data?.event as
    | { pricing: { single: number; bundle: number; all: number } | null; watermark_enabled: boolean }
    | undefined;
  const [single, setSingle] = useState(49);
  const [bundle, setBundle] = useState(299);
  const [allPrice, setAllPrice] = useState(999);
  const [watermark, setWatermark] = useState(true);
  const [evHydrated, setEvHydrated] = useState(false);

  useEffect(() => {
    if (!status || hydrated) return;
    setMode(status.mode);
    setPoolPercent(status.pool_percent ?? 20);
    setPrizeTitle(status.prize_title ?? "");
    setPrizeImageUrl(status.prize_image_url ?? "");
    setHydrated(true);
  }, [status, hydrated]);

  useEffect(() => {
    if (!event || evHydrated) return;
    const p = event.pricing ?? { single: 49, bundle: 299, all: 999 };
    setSingle(p.single); setBundle(p.bundle); setAllPrice(p.all);
    setWatermark(event.watermark_enabled ?? true);
    setEvHydrated(true);
  }, [event, evHydrated]);

  const saveM = useMutation({
    mutationFn: async () => {
      await updateMonetization({
        data: {
          eventId,
          mode,
          contestPoolPercent: mode === "social_contest" ? poolPercent : undefined,
          prizeTitle: mode === "social_contest" ? (prizeTitle.trim() || null) : null,
          prizeImageUrl:
            mode === "social_contest" && prizeImageUrl.trim() ? prizeImageUrl.trim() : null,
        },
      });
      await updateEvent({
        data: {
          eventId,
          pricing: { single, bundle, all: allPrice },
          watermarkEnabled: watermark,
        },
      });
    },
    onSuccess: () => {
      toast.success("Monetization saved");
      qc.invalidateQueries({ queryKey: ["contest-status", eventId] });
      qc.invalidateQueries({ queryKey: ["studio", "event", eventId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const finalizeM = useMutation({
    mutationFn: () => finalizeWinner({ data: { eventId } }),
    onSuccess: () => {
      toast.success("Winner finalized 🎉");
      qc.invalidateQueries({ queryKey: ["studio", "payout", eventId] });
      qc.invalidateQueries({ queryKey: ["contest-status", eventId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const paidM = useMutation({
    mutationFn: () => markPrizePaid({ data: { eventId } }),
    onSuccess: () => {
      toast.success("Marked as paid");
      qc.invalidateQueries({ queryKey: ["studio", "payout", eventId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const payout = payoutQ.data?.payout as
    | {
        status: string;
        winner_display_name: string | null;
        winner_upi_id: string | null;
        cash_amount_inr: number;
        prize_title: string | null;
        paid_at: string | null;
      }
    | null
    | undefined;

  return (
    <div className="space-y-5">
      <Card className="space-y-3 border-border/70 p-5">
        <div>
          <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Monetization mode
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Switch anytime. Mid-event changes are safe — contest standings freeze automatically.
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          <ModeCard
            value="pay_per_image"
            current={mode}
            onSelect={setMode}
            icon={<ImageIcon className="h-5 w-5" />}
            title="Pay per image"
            blurb="Guests unlock photos. You keep 100% of revenue."
          />
          <ModeCard
            value="social_contest"
            current={mode}
            onSelect={setMode}
            icon={<Trophy className="h-5 w-5" />}
            title="Social contest"
            blurb="Top liker wins a prize from a cash pool."
          />
          <ModeCard
            value="free"
            current={mode}
            onSelect={setMode}
            icon={<Gift className="h-5 w-5" />}
            title="Free"
            blurb="All photos unlocked for everyone."
          />
        </div>

        {mode === "social_contest" && (
          <div className="space-y-4 rounded-2xl border border-saffron/30 bg-saffron-soft/30 p-4">
            <div>
              <Label className="text-xs">Cash pool from each download</Label>
              <div className="mt-2 flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={50}
                  step={5}
                  value={poolPercent}
                  onChange={(e) => setPoolPercent(Number(e.target.value))}
                  className="flex-1 accent-saffron"
                />
                <div className="w-14 rounded-lg border border-border/70 bg-card px-2 py-1 text-center text-sm font-medium tabular-nums">
                  {poolPercent}%
                </div>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-xs">Prize title</Label>
                <Input
                  value={prizeTitle}
                  onChange={(e) => setPrizeTitle(e.target.value)}
                  placeholder="Polaroid camera"
                  className="h-11 rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Prize image URL</Label>
                <Input
                  value={prizeImageUrl}
                  onChange={(e) => setPrizeImageUrl(e.target.value)}
                  placeholder="https://…"
                  className="h-11 rounded-xl"
                />
              </div>
            </div>
            {status && (
              <div className="flex items-center justify-between rounded-xl bg-card/70 px-4 py-2.5 text-sm">
                <span className="text-muted-foreground">Current cash pool</span>
                <span className="font-display text-lg tabular-nums">{inr(status.cash_pool_inr)}</span>
              </div>
            )}
          </div>
        )}

        {mode !== "free" && (
          <div className="space-y-3 rounded-2xl border border-border/60 bg-secondary/30 p-4">
            <div className="text-sm font-medium">Pricing</div>
            <div className="grid gap-3 sm:grid-cols-3">
              <PriceField label="Single photo" value={single} onChange={setSingle} />
              <PriceField label="Bundle of 10" value={bundle} onChange={setBundle} />
              <PriceField label="Full gallery" value={allPrice} onChange={setAllPrice} />
            </div>
          </div>
        )}

        <div className="flex items-center justify-between rounded-2xl border border-border/60 bg-secondary/30 px-4 py-3">
          <div className="flex items-start gap-2.5">
            <Droplets className="mt-0.5 h-4 w-4 text-muted-foreground" />
            <div>
              <div className="text-sm font-medium">Watermark previews</div>
              <div className="text-xs text-muted-foreground">Adds a soft watermark to unpurchased photos.</div>
            </div>
          </div>
          <Switch checked={watermark} onCheckedChange={setWatermark} />
        </div>

        <div className="flex justify-end">
          <Button
            onClick={() => saveM.mutate()}
            disabled={saveM.isPending}
            className="h-11 rounded-xl bg-foreground text-background hover:bg-foreground/90"
          >
            {saveM.isPending ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </Card>

      {/* Contest end / payout panel */}
      {(mode === "social_contest" || status?.mode === "social_contest" || payout) && (
        <Card className="space-y-4 border-border/70 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Contest payout
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                When the event ends, finalize the winner. Standings freeze and a payout is generated.
              </p>
            </div>
            {status?.frozen && (
              <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-3 py-1 text-xs">
                <Snowflake className="h-3 w-3" /> Frozen
              </span>
            )}
          </div>

          {payout ? (
            <div className="rounded-2xl border border-border/60 bg-card p-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs uppercase tracking-wider text-muted-foreground">Winner</div>
                  <div className="mt-0.5 font-display text-xl">
                    {payout.winner_display_name ?? "—"}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs uppercase tracking-wider text-muted-foreground">Cash</div>
                  <div className="mt-0.5 font-display text-xl tabular-nums">
                    {inr(payout.cash_amount_inr)}
                  </div>
                </div>
              </div>
              {payout.prize_title && (
                <div className="mt-3 rounded-xl bg-secondary/60 px-3 py-2 text-sm">
                  🎁 {payout.prize_title}
                </div>
              )}
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <div className="rounded-xl bg-secondary/60 px-3 py-2 text-xs">
                  <div className="text-muted-foreground">UPI</div>
                  <div className="mt-0.5 font-medium">
                    {payout.winner_upi_id ?? "Awaiting from winner"}
                  </div>
                </div>
                <div className="rounded-xl bg-secondary/60 px-3 py-2 text-xs">
                  <div className="text-muted-foreground">Status</div>
                  <div className="mt-0.5 font-medium capitalize">{payout.status.replace("_", " ")}</div>
                </div>
              </div>
              {payout.status !== "paid" && payout.winner_upi_id && (
                <Button
                  className="mt-4 h-11 w-full rounded-xl bg-foreground text-background"
                  onClick={() => paidM.mutate()}
                  disabled={paidM.isPending}
                >
                  <IndianRupee className="mr-1.5 h-4 w-4" />
                  {paidM.isPending ? "Marking…" : "I've paid the winner"}
                </Button>
              )}
              {payout.status === "paid" && (
                <div className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:bg-emerald-900/20 dark:text-emerald-100">
                  <Check className="h-4 w-4" /> Paid out{" "}
                  {payout.paid_at ? `on ${new Date(payout.paid_at).toLocaleDateString()}` : ""}
                </div>
              )}
            </div>
          ) : (
            <Button
              variant="outline"
              className="h-11 w-full rounded-xl"
              onClick={() => finalizeM.mutate()}
              disabled={finalizeM.isPending}
            >
              <Trophy className="mr-1.5 h-4 w-4" />
              {finalizeM.isPending ? "Finalizing…" : "Finalize winner & freeze contest"}
            </Button>
          )}
        </Card>
      )}
    </div>
  );
}

function ModeCard({
  value,
  current,
  onSelect,
  icon,
  title,
  blurb,
}: {
  value: Mode;
  current: Mode;
  onSelect: (m: Mode) => void;
  icon: React.ReactNode;
  title: string;
  blurb: string;
}) {
  const active = current === value;
  return (
    <button
      type="button"
      onClick={() => onSelect(value)}
      className={`text-left rounded-2xl border p-4 transition ${
        active
          ? "border-saffron bg-saffron-soft/50 ring-2 ring-saffron/40"
          : "border-border/70 bg-card hover:border-foreground/20"
      }`}
    >
      <div className="flex items-start gap-3">
        <div className={`grid h-9 w-9 place-items-center rounded-xl ${active ? "bg-saffron text-ink" : "bg-secondary text-foreground"}`}>
          {icon}
        </div>
        <div className="flex-1">
          <div className="font-medium">{title}</div>
          <p className="mt-0.5 text-xs text-muted-foreground">{blurb}</p>
        </div>
      </div>
    </button>
  );
}

function PriceField({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₹</span>
        <Input type="number" value={value} onChange={(e) => onChange(Number(e.target.value) || 0)} className="h-11 rounded-xl pl-7" />
      </div>
    </div>
  );
}
