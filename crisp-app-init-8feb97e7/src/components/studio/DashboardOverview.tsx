import { useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { getStudioOverview, listStudioEvents } from "@/backend/studio.functions";
import { getStudioReadiness } from "@/backend/r2.functions";
import { inr } from "@/lib/inr";
import {
  type RealStudioEvent,
  formatEventDate,
  eventCover,
  getEventStatus,
} from "@/lib/studio-events";
import { useStudioSession } from "@/lib/studio-session";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  Copy,
  IndianRupee,
  Plus,
  QrCode,
  Radio,
  Users,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { EventDrawer } from "./EventDrawer";

export function DashboardOverview() {
  const session = useStudioSession();
  const greetingName = session.profile?.fullName?.split(" ")[0] ?? "there";

  const eventsQ = useQuery({
    queryKey: ["studio", "events"],
    queryFn: () => listStudioEvents(),
  });
  const overviewQ = useQuery({
    queryKey: ["studio", "overview"],
    queryFn: () => getStudioOverview(),
  });
  const readinessQ = useQuery({
    queryKey: ["studio", "readiness"],
    queryFn: () => getStudioReadiness(),
  });

  const [drawerEvent, setDrawerEvent] = useState<RealStudioEvent | null>(null);
  const [filter, setFilter] = useState<string>("");

  const allEvents = (eventsQ.data?.events ?? []) as RealStudioEvent[];
  const overview = (overviewQ.data?.overview ?? {}) as {
    events_total?: number;
    events_live?: number;
    guests_total?: number;
    revenue_inr?: number;
  };

  const withDerived = useMemo(
    () => allEvents.map((e) => ({ event: e, derived: getEventStatus(e) })),
    [allEvents],
  );

  const upcoming = useMemo(
    () =>
      withDerived
        .filter(({ derived }) => derived === "upcoming" || derived === "live")
        .map(({ event }) => event)
        .filter(
          (e) =>
            !filter ||
            e.name.toLowerCase().includes(filter.toLowerCase()) ||
            (e.city ?? "").toLowerCase().includes(filter.toLowerCase()) ||
            (e.event_date ?? "").includes(filter),
        ),
    [withDerived, filter],
  );
  const live = withDerived.filter(({ derived }) => derived === "live").map(({ event }) => event);
  const recent = withDerived
    .filter(({ derived }) => derived === "expired" || derived === "processing")
    .map(({ event }) => event);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Hero greeting bento */}
      <header className="relative overflow-hidden rounded-3xl border border-border/70 bg-gradient-to-br from-saffron-soft/70 via-card to-card p-6 shadow-soft sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-saffron/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 -left-10 h-48 w-48 rounded-full bg-rose/20 blur-3xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-foreground/5 px-2.5 py-1 text-[11px] font-medium uppercase tracking-[0.18em] text-foreground/70">
              <Sparkles className="h-3 w-3" /> Studio
            </div>
            <h1 className="mt-3 font-display text-3xl tracking-tight text-foreground sm:text-4xl">
              Hello, {greetingName}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Here's what's happening across your studio today.
            </p>
          </div>
          <Button
            asChild
            className="h-11 rounded-xl bg-foreground text-background hover:bg-foreground/90"
          >
            <Link to="/studio/events/new">
              <Plus className="mr-1 h-4 w-4" /> New event
            </Link>
          </Button>
        </div>
      </header>

      {readinessQ.data && !readinessQ.data.ready && (
        <Card className="flex flex-col gap-3 border-saffron/40 bg-saffron-soft/40 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-saffron text-ink">
              <ShieldAlert className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-medium">Finish studio setup to start creating events</div>
              <div className="text-xs text-muted-foreground">
                Add your Cloudflare R2 storage and run a successful test. Until then, event creation is disabled.
              </div>
            </div>
          </div>
          <Button asChild className="h-10 rounded-xl bg-foreground text-background hover:bg-foreground/90">
            <Link to="/studio/settings">Open Settings</Link>
          </Button>
        </Card>
      )}

      {/* Bento stats grid */}
      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <BentoStat
          label="Live now"
          value={String(overview.events_live ?? 0)}
          hint={live[0] ? live[0].name : "No live events"}
          icon={<Radio className="h-4 w-4" />}
          tone="hero"
        />
        <BentoStat
          label="Guests reached"
          value={(overview.guests_total ?? 0).toLocaleString("en-IN")}
          hint="Across all events"
          icon={<Users className="h-4 w-4" />}
        />
        <BentoStat
          label="Revenue"
          value={inr(overview.revenue_inr ?? 0)}
          hint="Lifetime earnings"
          icon={<IndianRupee className="h-4 w-4" />}
          tone="ink"
        />
        <BentoStat
          label="Events"
          value={String(overview.events_total ?? 0)}
          hint="Total in your studio"
          icon={<CalendarDays className="h-4 w-4" />}
        />
      </section>

      {/* Bento featured row: live event spotlight + quick actions */}
      <section className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {live[0] ? (
            <SpotlightCard event={live[0]} onOpen={() => setDrawerEvent(live[0])} />
          ) : (
            <EmptySpotlight />
          )}
        </div>
        <div className="grid gap-4">
          <QuickAction
            to="/studio/events/new"
            title="Create event"
            blurb="Spin up a QR in under a minute."
            icon={<Plus className="h-4 w-4" />}
            tone="saffron"
          />
          <QuickAction
            to="/studio/payouts"
            title="Payouts"
            blurb="Track earnings & withdrawals."
            icon={<TrendingUp className="h-4 w-4" />}
          />
        </div>
      </section>

      {/* Upcoming events */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-xl">Live & upcoming</h2>
            <p className="text-xs text-muted-foreground">
              Tap an event to see details, photos, guests and analytics.
            </p>
          </div>
          <div className="flex gap-2">
            <Input
              type="search"
              placeholder="Search events…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="h-10 rounded-xl sm:w-72"
            />
            <Button asChild variant="outline" className="h-10 rounded-xl">
              <Link to="/studio/events">All events</Link>
            </Button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {eventsQ.isLoading && (
            <Card className="col-span-full border-dashed border-border/70 p-8 text-center text-sm text-muted-foreground">
              Loading…
            </Card>
          )}
          {!eventsQ.isLoading && upcoming.length === 0 && allEvents.length === 0 && (
            <Card className="col-span-full border-dashed border-border/70 p-10 text-center">
              <p className="font-display text-lg">No events yet</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Create your first event to share a guest QR.
              </p>
              <Button
                asChild
                className="mt-4 h-11 rounded-xl bg-foreground text-background hover:bg-foreground/90"
              >
                <Link to="/studio/events/new">
                  <Plus className="mr-1 h-4 w-4" /> New event
                </Link>
              </Button>
            </Card>
          )}
          {upcoming.map((e) => (
            <EventCard key={e.id} event={e} onOpen={() => setDrawerEvent(e)} />
          ))}
          {!eventsQ.isLoading && upcoming.length === 0 && allEvents.length > 0 && (
            <Card className="col-span-full border-dashed border-border/70 p-8 text-center text-sm text-muted-foreground">
              No upcoming events match.
            </Card>
          )}
        </div>
      </section>

      {recent.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-xl">Recent</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {recent.map((e) => (
              <EventCard key={e.id} event={e} onOpen={() => setDrawerEvent(e)} />
            ))}
          </div>
        </section>
      )}

      <EventDrawer event={drawerEvent} onOpenChange={(o) => !o && setDrawerEvent(null)} />
    </div>
  );
}

function BentoStat({
  label,
  value,
  hint,
  icon,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  icon: ReactNode;
  tone?: "hero" | "ink";
}) {
  const isHero = tone === "hero";
  const isInk = tone === "ink";
  return (
    <Card
      className={`relative overflow-hidden border-border/70 p-4 shadow-soft transition-transform hover:-translate-y-0.5 ${
        isHero ? "bg-gradient-to-br from-saffron-soft/70 to-card" : ""
      } ${isInk ? "bg-foreground text-background" : ""}`}
    >
      {isHero && (
        <div className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-saffron/30 blur-2xl" />
      )}
      <div className="relative flex items-center justify-between">
        <span className={`text-xs font-medium ${isInk ? "text-background/70" : "text-muted-foreground"}`}>
          {label}
        </span>
        <span
          className={`flex h-7 w-7 items-center justify-center rounded-lg ${
            isHero
              ? "bg-saffron text-ink"
              : isInk
                ? "bg-background/10 text-background"
                : "bg-secondary text-muted-foreground"
          }`}
        >
          {icon}
        </span>
      </div>
      <div className="relative mt-3 font-display text-2xl tracking-tight sm:text-3xl">{value}</div>
      <div className={`relative mt-1 text-xs ${isInk ? "text-background/60" : "text-muted-foreground"}`}>
        {hint}
      </div>
    </Card>
  );
}

function SpotlightCard({ event, onOpen }: { event: RealStudioEvent; onOpen: () => void }) {
  return (
    <button
      onClick={onOpen}
      className="group relative flex h-full w-full flex-col overflow-hidden rounded-2xl border border-border/70 text-left shadow-soft transition-all hover:-translate-y-0.5 hover:shadow-elevated"
    >
      <div className="relative aspect-[16/9] w-full overflow-hidden">
        <img
          src={eventCover(event)}
          alt={event.name}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          loading="lazy"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
        <div className="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-rose px-2.5 py-1 text-[11px] font-medium text-white shadow-soft">
          <span className="relative flex h-1.5 w-1.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-70" />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-white" />
          </span>
          Live now
        </div>
        <div className="absolute bottom-4 left-4 right-4 text-white">
          <div className="text-[11px] uppercase tracking-[0.18em] opacity-80">Featured event</div>
          <div className="mt-1 font-display text-2xl leading-tight sm:text-3xl">{event.name}</div>
          <div className="text-xs opacity-90">
            {formatEventDate(event.event_date)} · {event.city ?? "—"}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 p-3 text-xs">
        <Mini label="Guests" value={event.guestCount.toLocaleString("en-IN")} />
        <Mini label="Photos" value={event.photoCount.toLocaleString("en-IN")} />
        <Mini label="Revenue" value={inr(event.revenueInr)} />
      </div>
    </button>
  );
}

function EmptySpotlight() {
  return (
    <Card className="flex h-full min-h-[260px] flex-col items-start justify-between gap-4 overflow-hidden border-dashed border-border/70 bg-gradient-to-br from-card to-saffron-soft/40 p-6">
      <div>
        <div className="inline-flex items-center gap-1.5 rounded-full bg-foreground/5 px-2.5 py-1 text-[11px] font-medium uppercase tracking-[0.18em] text-foreground/70">
          <Radio className="h-3 w-3" /> No live events
        </div>
        <h3 className="mt-3 font-display text-2xl tracking-tight">Go live in minutes</h3>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">
          Create an event, share the QR, and watch guests find their photos in real time.
        </p>
      </div>
      <Button asChild className="h-11 rounded-xl bg-foreground text-background hover:bg-foreground/90">
        <Link to="/studio/events/new">
          <Plus className="mr-1 h-4 w-4" /> Create event
        </Link>
      </Button>
    </Card>
  );
}

function QuickAction({
  to,
  title,
  blurb,
  icon,
  tone,
}: {
  to: string;
  title: string;
  blurb: string;
  icon: ReactNode;
  tone?: "saffron";
}) {
  const isSaffron = tone === "saffron";
  return (
    <Link
      to={to as any}
      className={`group relative flex items-center justify-between gap-3 overflow-hidden rounded-2xl border p-4 shadow-soft transition-all hover:-translate-y-0.5 hover:shadow-elevated ${
        isSaffron
          ? "border-saffron/40 bg-gradient-to-br from-saffron-soft/70 to-card"
          : "border-border/70 bg-card"
      }`}
    >
      <div className="flex items-center gap-3">
        <div
          className={`grid h-10 w-10 place-items-center rounded-xl ${
            isSaffron ? "bg-saffron text-ink" : "bg-secondary text-foreground"
          }`}
        >
          {icon}
        </div>
        <div>
          <div className="text-sm font-medium">{title}</div>
          <div className="text-xs text-muted-foreground">{blurb}</div>
        </div>
      </div>
      <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
    </Link>
  );
}

export function EventCard({
  event,
  onOpen,
}: {
  event: RealStudioEvent;
  onOpen: () => void;
}) {
  const navigate = useNavigate();
  const derived = getEventStatus(event);
  return (
    <div
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      className="group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-border/70 bg-card text-left shadow-soft transition-all hover:-translate-y-0.5 hover:shadow-elevated focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground"
    >
      <div className="relative aspect-[16/10] overflow-hidden">
        <img
          src={eventCover(event)}
          alt={event.name}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          loading="lazy"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/0 to-black/0" />
        <div className="absolute right-3 top-3 z-10">
          <StatusPill status={derived} />
        </div>
        <div className="absolute bottom-3 left-3 right-3 text-white">
          <div className="font-display text-lg leading-tight">{event.name}</div>
          <div className="text-xs opacity-90">
            {formatEventDate(event.event_date)} · {event.city ?? "—"}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 p-3 text-xs">
        <Mini label="Guests" value={event.guestCount.toLocaleString("en-IN")} />
        <Mini label="Photos" value={event.photoCount.toLocaleString("en-IN")} />
        <Mini label="Revenue" value={inr(event.revenueInr)} />
      </div>
      <QuickActionsRow eventId={event.id} eventName={event.name} />
      {derived === "live" && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            navigate({ to: "/studio/events/$eventId/live", params: { eventId: event.id } });
          }}
          className="absolute left-3 top-3 z-10 inline-flex items-center gap-1 rounded-full bg-rose px-2.5 py-1 text-[11px] font-medium text-white shadow-soft"
        >
          <span className="relative flex h-1.5 w-1.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-70" />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-white" />
          </span>
          Open live
          <ArrowUpRight className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

function QuickActionsRow({ eventId, eventName }: { eventId: string; eventName: string }) {
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const guestUrl =
    typeof window !== "undefined" ? `${window.location.origin}/e/${eventId}` : "";

  async function copyLink(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(guestUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      /* ignore */
    }
  }

  async function downloadQR(e: React.MouseEvent) {
    e.stopPropagation();
    setDownloading(true);
    try {
      const { downloadQrForUrl } = await import("@/lib/qr");
      const safe = eventName.replace(/[^\w-]+/g, "-").toLowerCase() || "event";
      await downloadQrForUrl(guestUrl, `${safe}-qr.png`);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="flex items-stretch gap-2 border-t border-border/60 bg-secondary/30 p-2">
      <button
        type="button"
        onClick={copyLink}
        className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border/70 bg-card px-2 py-2 text-xs font-medium text-foreground transition hover:border-foreground/30 hover:bg-card/80"
      >
        {copied ? (
          <>
            <Check className="h-3.5 w-3.5 text-green-600" /> Copied
          </>
        ) : (
          <>
            <Copy className="h-3.5 w-3.5" /> Copy guest link
          </>
        )}
      </button>
      <button
        type="button"
        onClick={downloadQR}
        disabled={downloading}
        className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border/70 bg-card px-2 py-2 text-xs font-medium text-foreground transition hover:border-foreground/30 hover:bg-card/80 disabled:opacity-60"
      >
        <QrCode className="h-3.5 w-3.5" />
        {downloading ? "Preparing…" : "Download QR"}
      </button>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-secondary/60 px-2 py-1.5">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="text-sm font-semibold text-foreground">{value}</div>
    </div>
  );
}

type AnyEventStatus = RealStudioEvent["status"] | "expired";

export function StatusPill({ status }: { status: AnyEventStatus }) {
  const map: Record<AnyEventStatus, { label: string; cls: string }> = {
    // Green: actively running
    live: { label: "Live", cls: "bg-emerald-500 text-white" },
    // Blue: scheduled
    upcoming: { label: "Upcoming", cls: "bg-blue-500 text-white" },
    // Amber: still processing photos
    processing: { label: "Processing", cls: "bg-marigold text-ink" },
    // Gray: ended
    expired: { label: "Expired", cls: "bg-muted text-muted-foreground" },
    completed: { label: "Expired", cls: "bg-muted text-muted-foreground" },
  };
  const m = map[status];
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium shadow-soft ${m.cls}`}>
      {m.label}
    </span>
  );
}
