import { createFileRoute, Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { getEventDetail } from "@/backend/studio.functions";
import { ArrowLeft } from "lucide-react";
import { StatusPill } from "@/components/studio/DashboardOverview";
import { formatEventDate, venueLine, eventCover, getEventStatus } from "@/lib/studio-events";

export const Route = createFileRoute("/studio/events/$eventId")({
  component: EventLayout,
});

const tabs = [
  { to: "/studio/events/$eventId", label: "Overview", exact: true },
  { to: "/studio/events/$eventId/live", label: "Live" },
  { to: "/studio/events/$eventId/analytics", label: "Analytics" },
  { to: "/studio/events/$eventId/photos", label: "Photos" },
  { to: "/studio/events/$eventId/guests", label: "Guests" },
  { to: "/studio/events/$eventId/monetization", label: "Monetization" },
];

function EventLayout() {
  const { eventId } = Route.useParams();
  const navigate = useNavigate();
  const loc = useLocation();

  const detailQ = useQuery({
    queryKey: ["studio", "event", eventId],
    queryFn: () => getEventDetail({ data: { eventId } }),
  });

  const event = detailQ.data?.event;

  if (detailQ.isLoading) {
    return (
      <div className="mx-auto max-w-2xl py-16 text-center text-sm text-muted-foreground">
        Loading event…
      </div>
    );
  }

  if (!event) {
    return (
      <div className="mx-auto max-w-2xl py-16 text-center">
        <h1 className="font-display text-2xl">Event not found</h1>
        <p className="mt-2 text-sm text-muted-foreground">It may have been removed.</p>
        <Link to="/studio/events" className="mt-4 inline-block text-sm font-medium underline">
          Back to events
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <button
        onClick={() => navigate({ to: "/studio/events" })}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> All events
      </button>

      <div className="overflow-hidden rounded-3xl border border-border/70 bg-card shadow-soft">
        <div className="relative h-32 sm:h-44">
          <img src={eventCover(event)} alt="" className="h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-card via-card/60 to-transparent" />
        </div>
        <div className="flex flex-col gap-1 px-5 pb-5 pt-3 sm:px-6">
          <div className="flex items-center gap-2">
            <StatusPill status={getEventStatus(event)} />
            <span className="text-xs text-muted-foreground">
              {formatEventDate(event.event_date)} · {venueLine(event)}
            </span>
          </div>
          <h1 className="font-display text-2xl tracking-tight sm:text-3xl">{event.name}</h1>
        </div>
      </div>

      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <div className="flex w-max gap-1 rounded-xl bg-secondary/60 p-1 sm:w-auto">
          {tabs.map((t) => {
            const href = t.to.replace("$eventId", eventId);
            const isActive = t.exact ? loc.pathname === href : loc.pathname.startsWith(href);
            return (
              <Link
                key={t.label}
                to={t.to as any}
                params={{ eventId } as any}
                className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors ${
                  isActive ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t.label}
              </Link>
            );
          })}
        </div>
      </div>

      <Outlet />
    </div>
  );
}
