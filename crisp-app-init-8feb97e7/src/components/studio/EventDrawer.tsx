import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import QRCode from "qrcode";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  ExternalLink,
  Copy,
  Check,
  Pencil,
  Share2,
  Image as ImageIcon,
  Users,
  TrendingUp,
} from "lucide-react";
import { inr } from "@/lib/inr";
import {
  type RealStudioEvent,
  formatEventDate,
  eventCover,
  venueLine,
  getEventStatus,
} from "@/lib/studio-events";
import { StatusPill } from "./DashboardOverview";

export function EventDrawer({
  event,
  onOpenChange,
}: {
  event: RealStudioEvent | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState<string>("");

  const guestUrl = useMemo(
    () =>
      event
        ? `${typeof window !== "undefined" ? window.location.origin : ""}/e/${event.id}`
        : "",
    [event],
  );

  useEffect(() => {
    if (!event) return;
    QRCode.toDataURL(guestUrl, {
      width: 480,
      margin: 2,
      color: { dark: "#1a1612", light: "#ffffff" },
    }).then(setQr);
  }, [event, guestUrl]);

  const open = !!event;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto p-0 sm:max-w-2xl"
      >
        {event && (
          <div>
            <div className="relative h-44 overflow-hidden sm:h-56">
              <img src={eventCover(event)} alt={event.name} className="h-full w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-background via-background/40 to-transparent" />
              <div className="absolute bottom-4 left-5 right-5">
                <div className="flex items-center gap-2">
                  <StatusPill status={getEventStatus(event)} />
                  <span className="text-xs text-muted-foreground">
                    {formatEventDate(event.event_date)} · {venueLine(event)}
                  </span>
                </div>
              </div>
            </div>

            <div className="px-5 pb-10 pt-4 sm:px-7">
              <SheetHeader className="px-0">
                <SheetTitle className="font-display text-2xl tracking-tight">
                  {event.name}
                </SheetTitle>
              </SheetHeader>

              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat icon={<Users className="h-4 w-4" />} label="Guests" value={event.guestCount.toLocaleString("en-IN")} />
                <Stat icon={<ImageIcon className="h-4 w-4" />} label="Photos" value={event.photoCount.toLocaleString("en-IN")} />
                <Stat icon={<TrendingUp className="h-4 w-4" />} label="Status" value={getEventStatus(event)} />
                <Stat icon={<span className="font-display">₹</span>} label="Revenue" value={inr(event.revenueInr)} />
              </div>

              <Tabs defaultValue="overview" className="mt-6">
                <TabsList className="grid w-full grid-cols-3 rounded-xl">
                  <TabsTrigger value="overview" className="rounded-lg">Overview</TabsTrigger>
                  <TabsTrigger value="share" className="rounded-lg">Share</TabsTrigger>
                  <TabsTrigger value="pricing" className="rounded-lg">Pricing</TabsTrigger>
                </TabsList>

                <TabsContent value="overview" className="mt-4 space-y-3">
                  <Row label="Client" value={event.client_name ?? "—"} />
                  <Row label="Date" value={formatEventDate(event.event_date)} />
                  <Row label="Venue" value={venueLine(event)} />
                  <Row label="Status" value={<StatusPill status={getEventStatus(event)} />} />
                </TabsContent>

                <TabsContent value="share" className="mt-4">
                  <Card className="flex flex-col items-center gap-4 border-border/70 p-6">
                    {qr ? (
                      <img src={qr} alt="Event QR" className="h-44 w-44 rounded-xl bg-white p-2" />
                    ) : (
                      <div className="h-44 w-44 animate-pulse rounded-xl bg-muted" />
                    )}
                    <div className="w-full">
                      <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Guest link
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <code className="flex-1 truncate rounded-lg border border-border/70 bg-secondary/60 px-3 py-2 text-xs">
                          {guestUrl}
                        </code>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-9 gap-1.5 rounded-lg"
                          onClick={async () => {
                            await navigator.clipboard.writeText(guestUrl);
                            setCopied(true);
                            setTimeout(() => setCopied(false), 1400);
                          }}
                        >
                          {copied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
                          {copied ? "Copied" : "Copy"}
                        </Button>
                      </div>
                    </div>
                    <div className="grid w-full grid-cols-2 gap-2">
                      <Button variant="outline" className="h-10 gap-2 rounded-xl" asChild>
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(`Find your photos from ${event.name}: ${guestUrl}`)}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Share2 className="h-4 w-4" /> Share to WhatsApp
                        </a>
                      </Button>
                      <Button variant="outline" className="h-10 gap-2 rounded-xl" asChild>
                        <a href={qr} download={`${event.id}-qr.png`}>
                          Download QR
                        </a>
                      </Button>
                    </div>
                  </Card>
                </TabsContent>

                <TabsContent value="pricing" className="mt-4 space-y-2">
                  <PriceRow label="Single photo" value={event.pricing?.single ?? 0} />
                  <PriceRow label="Bundle of 10" value={event.pricing?.bundle ?? 0} />
                  <PriceRow label="Full gallery" value={event.pricing?.all ?? 0} />
                </TabsContent>
              </Tabs>

              <div className="sticky bottom-0 mt-7 -mx-5 grid grid-cols-2 gap-2 border-t border-border/60 bg-background/95 px-5 py-4 backdrop-blur sm:-mx-7 sm:grid-cols-4 sm:px-7">
                <Button asChild variant="outline" className="h-11 rounded-xl">
                  <Link to="/studio/events/$eventId" params={{ eventId: event.id }}>
                    <Pencil className="mr-1.5 h-4 w-4" /> Manage
                  </Link>
                </Button>
                <Button asChild variant="outline" className="h-11 rounded-xl">
                  <Link to="/studio/events/$eventId/live" params={{ eventId: event.id }}>
                    Live view
                  </Link>
                </Button>
                <Button asChild variant="outline" className="h-11 rounded-xl">
                  <Link to="/studio/events/$eventId/guests" params={{ eventId: event.id }}>
                    Guests
                  </Link>
                </Button>
                <Button asChild className="h-11 rounded-xl bg-foreground text-background hover:bg-foreground/90">
                  <a href={guestUrl} target="_blank" rel="noreferrer">
                    Open <ExternalLink className="ml-1.5 h-4 w-4" />
                  </a>
                </Button>
              </div>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border/70 bg-card p-3">
      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
        <span className="text-muted-foreground">{icon}</span>
        {label}
      </div>
      <div className="mt-1 font-display text-lg">{value}</div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-border/70 bg-card px-4 py-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium text-foreground">{value}</span>
    </div>
  );
}

function PriceRow({ label, value }: { label: string; value: number }) {
  return (
    <Row label={label} value={value > 0 ? <Badge variant="secondary" className="rounded-full">{inr(value)}</Badge> : <span className="text-muted-foreground">Not set</span>} />
  );
}
