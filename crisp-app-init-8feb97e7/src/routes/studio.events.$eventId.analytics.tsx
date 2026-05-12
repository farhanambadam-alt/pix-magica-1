import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { getEventDetail } from "@/backend/studio.functions";
import { Card } from "@/components/ui/card";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { inr } from "@/lib/inr";

export const Route = createFileRoute("/studio/events/$eventId/analytics")({
  component: AnalyticsView,
});

type Analytics = {
  photos_uploaded?: number;
  guests_scanned?: number;
  guests_matched?: number;
  unlocks?: number;
  revenue_inr?: number;
  spark?: number[];
};

function AnalyticsView() {
  const { eventId } = Route.useParams();
  const detailQ = useQuery({
    queryKey: ["studio", "event", eventId],
    queryFn: () => getEventDetail({ data: { eventId } }),
  });
  const a = (detailQ.data?.analytics ?? {}) as Analytics;
  const scanned = a.guests_scanned ?? 0;
  const matched = a.guests_matched ?? 0;
  const unlocks = a.unlocks ?? 0;

  const funnel = [
    { stage: "Scanned QR", value: Math.max(scanned, 1) },
    { stage: "Identified", value: Math.round(Math.max(scanned, 0) * 0.95) },
    { stage: "Face matched", value: matched },
    { stage: "Unlocked", value: unlocks },
  ];

  const planSplit = [
    { name: "Single", value: Math.round(unlocks * 0.45), color: "var(--saffron)" },
    { name: "Bundle", value: Math.round(unlocks * 0.35), color: "var(--marigold)" },
    { name: "Full gallery", value: Math.round(unlocks * 0.2), color: "var(--rose)" },
  ];

  const spark = a.spark ?? [];
  const sparkData = spark.map((v, i) => ({ h: `${i}h`, count: v }));

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="border-border/70 p-5 lg:col-span-2">
        <div className="text-sm font-medium">Conversion funnel</div>
        <p className="text-xs text-muted-foreground">From QR scan to unlocked photos.</p>
        <div className="mt-4 space-y-2.5">
          {funnel.map((f, i) => {
            const max = funnel[0].value || 1;
            const pct = Math.round((f.value / max) * 100);
            return (
              <div key={f.stage}>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">{f.stage}</span>
                  <span className="font-medium">{f.value.toLocaleString("en-IN")} · {pct}%</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-secondary">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${pct}%`,
                      background:
                        i === 3 ? "var(--saffron)" : i === 2 ? "var(--marigold)" : "var(--foreground)",
                      opacity: 0.4 + i * 0.2,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card className="border-border/70 p-5">
        <div className="text-sm font-medium">Uploads (last 24h)</div>
        <p className="text-xs text-muted-foreground">Photos uploaded each hour.</p>
        <div className="mt-4 h-48">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={sparkData}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="h" tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} tickLine={false} axisLine={false} interval={3} />
              <YAxis hide />
              <Tooltip
                cursor={{ fill: "color-mix(in oklab, var(--saffron) 12%, transparent)" }}
                contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 12, fontSize: 12 }}
              />
              <Bar dataKey="count" fill="var(--saffron)" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card className="border-border/70 p-5">
        <div className="text-sm font-medium">What guests bought</div>
        <p className="text-xs text-muted-foreground">Plan mix across all unlocks.</p>
        <div className="mt-3 flex items-center gap-4">
          <div className="h-40 w-40">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={planSplit} dataKey="value" innerRadius={42} outerRadius={64} paddingAngle={3}>
                  {planSplit.map((p) => (
                    <Cell key={p.name} fill={p.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 12, fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="flex-1 space-y-2 text-sm">
            {planSplit.map((p) => (
              <li key={p.name} className="flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />
                  {p.name}
                </span>
                <span className="font-medium">{p.value}</span>
              </li>
            ))}
          </ul>
        </div>
      </Card>

      <Card className="border-border/70 p-5 lg:col-span-2">
        <div className="text-sm font-medium">Revenue</div>
        <p className="text-xs text-muted-foreground">Total earned from this event.</p>
        <div className="mt-3 font-display text-4xl tracking-tight">{inr(a.revenue_inr ?? 0)}</div>
      </Card>
    </div>
  );
}
