import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { listStudioEvents } from "@/backend/studio.functions";
import { type RealStudioEvent, getEventStatus } from "@/lib/studio-events";
import { EventCard } from "@/components/studio/DashboardOverview";
import { EventDrawer } from "@/components/studio/EventDrawer";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";

export const Route = createFileRoute("/studio/events/")({
  head: () => ({
    meta: [{ title: "Events — Pixmagic Studio" }],
  }),
  component: EventsListPage,
});

const filters = ["All", "Live", "Upcoming", "Processing", "Expired"] as const;
type Filter = (typeof filters)[number];

function EventsListPage() {
  const [active, setActive] = useState<Filter>("All");
  const [q, setQ] = useState("");
  const [drawer, setDrawer] = useState<RealStudioEvent | null>(null);

  const eventsQ = useQuery({
    queryKey: ["studio", "events"],
    queryFn: () => listStudioEvents(),
  });
  const all = (eventsQ.data?.events ?? []) as RealStudioEvent[];

  const list = useMemo(() => {
    return all.filter((e) => {
      const derived = getEventStatus(e);
      if (active !== "All" && derived !== active.toLowerCase()) return false;
      if (q && !`${e.name} ${e.city ?? ""} ${e.venue ?? ""}`.toLowerCase().includes(q.toLowerCase())) return false;
      return true;
    });
  }, [all, active, q]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl tracking-tight">Events</h1>
          <p className="text-sm text-muted-foreground">All your events, past and upcoming.</p>
        </div>
        <Button asChild className="hidden h-11 rounded-xl bg-foreground text-background hover:bg-foreground/90 sm:inline-flex">
          <Link to="/studio/events/new"><Plus className="mr-1 h-4 w-4" /> New event</Link>
        </Button>
      </header>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {filters.map((f) => (
            <button
              key={f}
              onClick={() => setActive(f)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                active === f
                  ? "bg-foreground text-background"
                  : "bg-secondary text-muted-foreground hover:text-foreground"
              }`}
            >
              {f}
            </button>
          ))}
        </div>
        <Input
          type="search"
          placeholder="Search by name, city or venue"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="h-10 rounded-xl sm:w-72"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {eventsQ.isLoading && (
          <div className="col-span-full rounded-2xl border border-dashed border-border/70 p-10 text-center text-sm text-muted-foreground">
            Loading…
          </div>
        )}
        {list.map((e) => (
          <EventCard key={e.id} event={e} onOpen={() => setDrawer(e)} />
        ))}
        {!eventsQ.isLoading && list.length === 0 && (
          <div className="col-span-full rounded-2xl border border-dashed border-border/70 p-10 text-center text-sm text-muted-foreground">
            No events found.
          </div>
        )}
      </div>

      <EventDrawer event={drawer} onOpenChange={(o) => !o && setDrawer(null)} />
    </div>
  );
}
