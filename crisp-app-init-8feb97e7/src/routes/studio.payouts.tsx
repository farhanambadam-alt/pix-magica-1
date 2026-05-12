import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { getStudioOverview } from "@/backend/studio.functions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Wallet, Clock, IndianRupee } from "lucide-react";
import { inr } from "@/lib/inr";

export const Route = createFileRoute("/studio/payouts")({
  head: () => ({ meta: [{ title: "Payouts — Pixmagic Studio" }] }),
  component: PayoutsPage,
});

function PayoutsPage() {
  const overviewQ = useQuery({
    queryKey: ["studio", "overview"],
    queryFn: () => getStudioOverview(),
  });
  const o = (overviewQ.data?.overview ?? {}) as { revenue_inr?: number };
  const lifetime = o.revenue_inr ?? 0;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="font-display text-3xl tracking-tight">Earnings</h1>
        <p className="text-sm text-muted-foreground">
          Your balance and payout history. Cashfree payouts arrive in the next update.
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="overflow-hidden border-border/70 bg-gradient-to-br from-saffron-soft/70 to-card p-5 shadow-soft">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Wallet className="h-4 w-4" /> Available
          </div>
          <div className="mt-2 font-display text-3xl tracking-tight">{inr(0)}</div>
          <Button disabled className="mt-4 h-10 w-full rounded-xl bg-foreground/40 text-background">
            Connect bank (coming soon)
          </Button>
        </Card>
        <Card className="border-border/70 p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Clock className="h-4 w-4" /> Pending
          </div>
          <div className="mt-2 font-display text-3xl tracking-tight">{inr(lifetime)}</div>
          <div className="mt-1 text-xs text-muted-foreground">Settles after Cashfree payouts ship</div>
        </Card>
        <Card className="border-border/70 p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <IndianRupee className="h-4 w-4" /> Lifetime
          </div>
          <div className="mt-2 font-display text-3xl tracking-tight">{inr(lifetime)}</div>
          <div className="mt-1 text-xs text-muted-foreground">Across all events</div>
        </Card>
      </div>

      <Card className="border-border/70 p-8 text-center">
        <div className="font-display text-xl">Payouts launch with Cashfree</div>
        <p className="mt-1 text-sm text-muted-foreground">
          Your earnings are tracked in real time. Bank details, withdrawals, and payout
          history will appear here once payments are live.
        </p>
      </Card>
    </div>
  );
}
