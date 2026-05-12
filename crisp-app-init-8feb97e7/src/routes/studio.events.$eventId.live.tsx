import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getEventDetail, getEventPhotos, signPhotoUrls } from "@/backend/studio.functions";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/studio/events/$eventId/live")({
  component: LiveEventView,
});

type Analytics = {
  photos_uploaded?: number;
  guests_scanned?: number;
  guests_matched?: number;
};

function LiveEventView() {
  const { eventId } = Route.useParams();
  const qc = useQueryClient();

  const detailQ = useQuery({
    queryKey: ["studio", "event", eventId],
    queryFn: () => getEventDetail({ data: { eventId } }),
    refetchInterval: 8000,
  });
  const photosQ = useQuery({
    queryKey: ["studio", "event-photos", eventId, "recent"],
    queryFn: () => getEventPhotos({ data: { eventId } }),
    refetchInterval: 6000,
  });

  const a = (detailQ.data?.analytics ?? {}) as Analytics;
  const photos = (photosQ.data?.photos ?? []).slice(0, 36);

  // Sign URLs for thumbs/full keys.
  const keys = useMemo(
    () => photos.map((p) => p.thumb_r2_key || p.r2_key).filter(Boolean) as string[],
    [photos],
  );
  const urlsQ = useQuery({
    queryKey: ["studio", "photo-urls", eventId, keys.join("|")],
    enabled: keys.length > 0,
    queryFn: () => signPhotoUrls({ data: { keys } }),
  });
  const urlMap = urlsQ.data?.urls ?? {};

  const [feed, setFeed] = useState<string[]>([]);

  // Live realtime subscription on event_photos and guest_face_matches for this event.
  useEffect(() => {
    const ch = supabase
      .channel(`live-${eventId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "event_photos", filter: `event_id=eq.${eventId}` },
        () => {
          setFeed((f) => ["📷 New photo uploaded", ...f].slice(0, 6));
          qc.invalidateQueries({ queryKey: ["studio", "event-photos", eventId, "recent"] });
          qc.invalidateQueries({ queryKey: ["studio", "event", eventId] });
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "guest_face_matches", filter: `event_id=eq.${eventId}` },
        () => {
          setFeed((f) => ["✨ Face matched", ...f].slice(0, 6));
          qc.invalidateQueries({ queryKey: ["studio", "event", eventId] });
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "guest_sessions", filter: `event_id=eq.${eventId}` },
        () => {
          setFeed((f) => ["👤 New guest joined", ...f].slice(0, 6));
          qc.invalidateQueries({ queryKey: ["studio", "event", eventId] });
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [eventId, qc]);

  const matchRate =
    (a.guests_scanned ?? 0) > 0
      ? Math.round(((a.guests_matched ?? 0) / (a.guests_scanned ?? 1)) * 100)
      : 0;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="relative overflow-hidden border-border/70 bg-gradient-to-br from-rose/15 to-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Streaming</span>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-rose" />
              </span>
              LIVE
            </span>
          </div>
          <div className="mt-2 font-display text-3xl">{a.photos_uploaded ?? 0}</div>
          <div className="text-xs text-muted-foreground">photos uploaded</div>
        </Card>
        <Card className="border-border/70 p-4">
          <span className="text-xs font-medium text-muted-foreground">Guests joined</span>
          <div className="mt-2 font-display text-3xl">{a.guests_scanned ?? 0}</div>
          <div className="text-xs text-muted-foreground">live count</div>
        </Card>
        <Card className="border-border/70 p-4">
          <span className="text-xs font-medium text-muted-foreground">Faces matched</span>
          <div className="mt-2 font-display text-3xl">{a.guests_matched ?? 0}</div>
          <div className="text-xs text-muted-foreground">{matchRate}% match rate</div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
        <Card className="border-border/70 p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <div className="text-sm font-medium">Live feed</div>
              <div className="text-xs text-muted-foreground">New shots appear here as you upload.</div>
            </div>
            <Badge variant="secondary" className="rounded-full">{photos.length} recent</Badge>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
            {photos.map((p, idx) => {
              const key = p.thumb_r2_key || p.r2_key;
              const url = urlMap[key];
              return (
                <div
                  key={p.id}
                  className="relative overflow-hidden rounded-xl bg-muted animate-scale-in"
                  style={{ animationDelay: `${Math.min(idx, 8) * 30}ms` }}
                >
                  {url ? (
                    <img src={url} alt="" loading="lazy" className="aspect-square h-full w-full object-cover" />
                  ) : (
                    <div className="aspect-square w-full bg-muted" />
                  )}
                  {idx < 3 && (
                    <span className="absolute left-1.5 top-1.5 rounded-full bg-rose px-1.5 py-0.5 text-[10px] font-medium text-white">
                      new
                    </span>
                  )}
                </div>
              );
            })}
            {photos.length === 0 && (
              <div className="col-span-full rounded-xl border border-dashed border-border/70 p-8 text-center text-sm text-muted-foreground">
                Waiting for first upload…
              </div>
            )}
          </div>
        </Card>

        <Card className="border-border/70 p-4">
          <div className="text-sm font-medium">Activity</div>
          <ul className="mt-3 space-y-2.5 text-sm">
            {feed.length === 0 && (
              <li className="rounded-lg bg-secondary/50 px-3 py-2 text-xs text-muted-foreground">
                Waiting for activity…
              </li>
            )}
            {feed.map((f, i) => (
              <li key={i} className="flex items-start gap-2 rounded-lg bg-secondary/50 px-3 py-2 text-xs">
                <span>{f}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
