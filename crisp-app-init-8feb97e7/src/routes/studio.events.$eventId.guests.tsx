import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getEventDetail, getEventGuests } from "@/backend/studio.functions";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Download } from "lucide-react";
import { inr } from "@/lib/inr";

export const Route = createFileRoute("/studio/events/$eventId/guests")({
  component: GuestsList,
});

function GuestsList() {
  const { eventId } = Route.useParams();
  const [q, setQ] = useState("");

  const guestsQ = useQuery({
    queryKey: ["studio", "event-guests", eventId],
    queryFn: () => getEventGuests({ data: { eventId } }),
  });
  const detailQ = useQuery({
    queryKey: ["studio", "event", eventId],
    queryFn: () => getEventDetail({ data: { eventId } }),
  });

  const guests = guestsQ.data?.guests ?? [];
  const a = (detailQ.data?.analytics ?? {}) as { unlocks?: number; revenue_inr?: number };

  const list = useMemo(
    () => guests.filter((g) => !q || g.name.toLowerCase().includes(q.toLowerCase())),
    [guests, q],
  );

  function downloadCsv() {
    const rows = [
      ["Name", "Joined", "Photos matched", "Unlocked", "Plan", "Spend (INR)"],
      ...guests.map((g) => [
        g.name,
        new Date(g.joinedAt).toISOString(),
        String(g.photoCount),
        String(g.unlocked),
        g.plan,
        String(g.spend),
      ]),
    ];
    const csv = rows
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `guests-${eventId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <Card className="flex flex-col gap-3 border-border/70 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="font-display text-xl">{guests.length} guests</div>
          <div className="text-xs text-muted-foreground">
            {a.unlocks ?? 0} unlocked · {inr(a.revenue_inr ?? 0)} earned
          </div>
        </div>
        <div className="flex gap-2">
          <Input
            type="search"
            placeholder="Search by name"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="h-10 rounded-xl sm:w-72"
          />
          <button
            onClick={downloadCsv}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border/70 bg-card px-3.5 text-sm font-medium hover:bg-secondary"
          >
            <Download className="h-4 w-4" /> CSV
          </button>
        </div>
      </Card>

      <Card className="hidden overflow-hidden border-border/70 md:block">
        <table className="w-full text-sm">
          <thead className="bg-secondary/40 text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-5 py-3 text-left font-medium">Guest</th>
              <th className="px-5 py-3 text-left font-medium">Joined</th>
              <th className="px-5 py-3 text-right font-medium">Photos</th>
              <th className="px-5 py-3 text-right font-medium">Unlocked</th>
              <th className="px-5 py-3 text-left font-medium">Plan</th>
              <th className="px-5 py-3 text-right font-medium">Spend</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {list.map((g) => (
              <tr key={g.id} className="hover:bg-secondary/30">
                <td className="px-5 py-3">
                  <div className="flex items-center gap-2.5">
                    <Avatar className="h-8 w-8">
                      <AvatarFallback>{g.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                    </Avatar>
                    <span className="font-medium">{g.name}</span>
                  </div>
                </td>
                <td className="px-5 py-3 text-muted-foreground">
                  {new Date(g.joinedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                </td>
                <td className="px-5 py-3 text-right tabular-nums">{g.photoCount}</td>
                <td className="px-5 py-3 text-right tabular-nums">{g.unlocked}</td>
                <td className="px-5 py-3"><PlanBadge plan={g.plan} /></td>
                <td className="px-5 py-3 text-right tabular-nums font-medium">{inr(g.spend)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length === 0 && !guestsQ.isLoading && (
          <div className="p-10 text-center text-sm text-muted-foreground">No guests yet.</div>
        )}
      </Card>

      <div className="space-y-2 md:hidden">
        {list.map((g) => (
          <Card key={g.id} className="flex items-center gap-3 border-border/70 p-3">
            <Avatar className="h-10 w-10">
              <AvatarFallback>{g.name.slice(0, 2).toUpperCase()}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{g.name}</div>
              <div className="truncate text-xs text-muted-foreground">{g.photoCount} photos matched</div>
            </div>
            <div className="text-right">
              <PlanBadge plan={g.plan} />
              <div className="mt-0.5 text-xs font-medium tabular-nums">{inr(g.spend)}</div>
            </div>
          </Card>
        ))}
        {list.length === 0 && !guestsQ.isLoading && (
          <div className="rounded-2xl border border-dashed border-border/70 p-10 text-center text-sm text-muted-foreground">
            No guests yet.
          </div>
        )}
      </div>
    </div>
  );
}

function PlanBadge({ plan }: { plan: string }) {
  const map: Record<string, string> = {
    single: "bg-saffron-soft text-foreground",
    bundle: "bg-marigold/30 text-foreground",
    all: "bg-rose/20 text-foreground",
    "—": "bg-secondary text-muted-foreground",
  };
  return (
    <Badge variant="secondary" className={`rounded-full ${map[plan] ?? map["—"]}`}>
      {plan === "all" ? "Full" : plan === "—" ? "Browsing" : plan}
    </Badge>
  );
}
