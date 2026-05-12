import { useState, useEffect } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getEventDetail, updateEvent } from "@/backend/studio.functions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { inr } from "@/lib/inr";

export const Route = createFileRoute("/studio/events/$eventId/")({
  component: EventOverview,
});

type Analytics = {
  photos_uploaded?: number;
  guests_scanned?: number;
  guests_matched?: number;
  unlocks?: number;
  revenue_inr?: number;
};

function EventOverview() {
  const { eventId } = Route.useParams();
  const detailQ = useQuery({
    queryKey: ["studio", "event", eventId],
    queryFn: () => getEventDetail({ data: { eventId } }),
  });
  const a = (detailQ.data?.analytics ?? {}) as Analytics;
  const scanned = a.guests_scanned ?? 0;
  const unlocks = a.unlocks ?? 0;
  const conv = scanned ? Math.round((unlocks / scanned) * 100) : 0;
  const event = detailQ.data?.event;

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="border-border/70 p-4 sm:p-5 lg:col-span-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Event details
            </div>
            <div className="mt-2 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <Detail label="Name" value={event?.name} />
              <Detail label="Start date" value={fmtDate(event?.event_date)} />
              <Detail
                label="End date"
                value={fmtDate(
                  (event as { end_date?: string | null } | undefined)?.end_date,
                )}
              />
              <Detail
                label="Venue"
                value={[event?.venue, event?.city].filter(Boolean).join(", ") || "—"}
              />
            </div>
          </div>
          {event && <EditDetailsDialog event={event} />}
        </div>
      </Card>

      <Card className="border-border/70 p-5 lg:col-span-2">
        <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Snapshot
        </div>
        <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Snap label="Photos uploaded" value={(a.photos_uploaded ?? 0).toLocaleString("en-IN")} />
          <Snap label="Guests scanned" value={scanned.toLocaleString("en-IN")} />
          <Snap label="Photos unlocked" value={unlocks.toLocaleString("en-IN")} />
          <Snap label="Revenue" value={inr(a.revenue_inr ?? 0)} />
        </div>
        <div className="mt-6 flex items-center justify-between rounded-xl bg-secondary/60 px-4 py-3 text-sm">
          <span className="text-muted-foreground">Scan → unlock conversion</span>
          <Badge className="rounded-full bg-saffron-soft text-foreground">{conv}%</Badge>
        </div>
      </Card>

      <Card className="border-border/70 p-5">
        <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Quick actions</div>
        <div className="mt-3 grid gap-2">
          <Button asChild variant="outline" className="h-11 justify-start rounded-xl">
            <Link to="/studio/events/$eventId/live" params={{ eventId }}>📡 Open live shoot view</Link>
          </Button>
          <Button asChild variant="outline" className="h-11 justify-start rounded-xl">
            <Link to="/studio/events/$eventId/photos" params={{ eventId }}>🖼 Manage photos</Link>
          </Button>
          <Button asChild variant="outline" className="h-11 justify-start rounded-xl">
            <Link to="/studio/events/$eventId/guests" params={{ eventId }}>👥 Guest list</Link>
          </Button>
          <Button asChild variant="outline" className="h-11 justify-start rounded-xl">
            <Link to="/studio/events/$eventId/analytics" params={{ eventId }}>📈 Analytics</Link>
          </Button>
        </div>
      </Card>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="truncate font-medium">{value || "—"}</div>
    </div>
  );
}

function fmtDate(d: string | null | undefined): string {
  if (!d) return "";
  try {
    return new Date(d).toLocaleDateString("en-IN", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return d;
  }
}

type EventForEdit = {
  id: string;
  name: string;
  event_date: string | null;
  venue: string | null;
  city: string | null;
  tagline: string | null;
} & { end_date?: string | null };

function EditDetailsDialog({ event }: { event: EventForEdit }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(event.name ?? "");
  const [start, setStart] = useState(event.event_date ?? "");
  const [end, setEnd] = useState(event.end_date ?? "");
  const [venue, setVenue] = useState(event.venue ?? "");
  const [city, setCity] = useState(event.city ?? "");
  const [tagline, setTagline] = useState(event.tagline ?? "");

  // Re-sync local state when the event payload changes (e.g. after another edit).
  useEffect(() => {
    if (!open) {
      setName(event.name ?? "");
      setStart(event.event_date ?? "");
      setEnd(event.end_date ?? "");
      setVenue(event.venue ?? "");
      setCity(event.city ?? "");
      setTagline(event.tagline ?? "");
    }
  }, [event, open]);

  const mut = useMutation({
    mutationFn: () =>
      updateEvent({
        data: {
          eventId: event.id,
          name: name.trim() || undefined,
          eventDate: start ? start : null,
          endDate: end ? end : null,
          venue: venue.trim() || null,
          city: city.trim() || null,
          tagline: tagline.trim() || null,
        },
      }),
    onSuccess: () => {
      toast.success("Event updated");
      qc.invalidateQueries({ queryKey: ["studio", "event", event.id] });
      qc.invalidateQueries({ queryKey: ["studio", "events"] });
      setOpen(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="h-9 gap-1.5 rounded-xl">
          <Pencil className="h-3.5 w-3.5" /> Edit details
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit event details</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Event name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} className="h-11 rounded-xl" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Start date</Label>
              <Input
                type="date"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                className="h-11 rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">End date</Label>
              <Input
                type="date"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                className="h-11 rounded-xl"
                min={start || undefined}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            You can change these dates at any time, even after the event has started.
            Guests can only scan their face on or after the start date.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Venue</Label>
              <Input value={venue} onChange={(e) => setVenue(e.target.value)} className="h-11 rounded-xl" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">City</Label>
              <Input value={city} onChange={(e) => setCity(e.target.value)} className="h-11 rounded-xl" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Tagline</Label>
            <Textarea
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              rows={2}
              className="rounded-xl"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={mut.isPending}>
            Cancel
          </Button>
          <Button
            onClick={() => mut.mutate()}
            disabled={mut.isPending || !name.trim()}
            className="rounded-xl bg-foreground text-background hover:bg-foreground/90"
          >
            {mut.isPending ? "Saving…" : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Snap({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 font-display text-xl">{value}</div>
    </div>
  );
}
