import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Calendar, Clock, ImageIcon, MapPin, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useGuestSession } from "@/lib/guest-session";
import { PoweredBy } from "@/components/PoweredBy";
import { StudioPortfolioSheet } from "@/components/guest/StudioPortfolioSheet";

export const Route = createFileRoute("/e/$eventId/")({
  head: () => ({
    meta: [
      { title: "Welcome — Pixmagic" },
      { name: "description", content: "Find your photos from the event with a quick face scan." },
    ],
  }),
  component: WelcomePage,
});

function WelcomePage() {
  const { eventId } = Route.useParams();
  const { event, studio, totalPhotos, hasScanned, loading } = useGuestSession();
  const navigate = useNavigate();
  const [coverFailed, setCoverFailed] = useState(false);

  useEffect(() => {
    if (!loading && event && hasScanned && !event.isUpcoming && !event.hasEnded) {
      navigate({ to: "/e/$eventId/gallery", params: { eventId }, replace: true });
    }
  }, [loading, event, hasScanned, eventId, navigate]);

  if (loading || !event) {
    return (
      <div className="grid min-h-[100dvh] place-items-center bg-ink text-background">
        <div className="text-sm opacity-70">Loading event…</div>
      </div>
    );
  }

  const dateStr = event.date
    ? new Date(event.date).toLocaleDateString("en-IN", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";
  const location = [event.venue, event.city].filter(Boolean).join(", ");
  const isUpcoming = event.isUpcoming;
  const hasEnded = event.hasEnded;
  const studioInitials = (studio?.name ?? "ST")
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

  return (
    <div className="relative min-h-[100dvh] overflow-hidden bg-ink text-background">
      {/* Full-bleed cover */}
      <div className="absolute inset-0">
        {event.coverUrl && !coverFailed ? (
          <img
            src={event.coverUrl}
            alt={event.name}
            className="h-full w-full object-cover"
            loading="eager"
            onError={() => setCoverFailed(true)}
            referrerPolicy="no-referrer"
            crossOrigin="anonymous"
          />
        ) : (
          <div className="h-full w-full bg-gradient-warm" />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-ink/40 via-ink/30 to-ink/95" />
      </div>

      {/* Studio chip */}
      <header className="relative z-10 flex items-center justify-between px-5 pt-[max(env(safe-area-inset-top),1.25rem)]">
        <div className="inline-flex items-center gap-2 rounded-full bg-background/15 px-3 py-1.5 text-xs font-medium backdrop-blur-md">
          {studio?.logoUrl ? (
            <img src={studio.logoUrl} alt="" className="h-5 w-5 rounded-full object-cover" />
          ) : (
            <span className="grid h-5 w-5 place-items-center rounded-full bg-gradient-warm text-[9px] font-bold text-ink">
              {studioInitials}
            </span>
          )}
          <span className="opacity-90">{studio?.name ?? "Studio"}</span>
        </div>
        {studio?.id && (
          <StudioPortfolioSheet studioId={studio.id} studioName={studio?.name ?? "Studio"} />
        )}
      </header>

      {/* Bottom content panel */}
      <div className="relative z-10 mx-auto flex min-h-[calc(100dvh-4rem)] max-w-md flex-col justify-end px-5 pb-[max(env(safe-area-inset-bottom),1.5rem)] pt-12">
        {totalPhotos > 0 && (
          <div className="mb-5 inline-flex w-fit items-center gap-1.5 rounded-full bg-background/15 px-3 py-1.5 text-xs font-medium backdrop-blur-md animate-fade-up">
            <ImageIcon className="h-3.5 w-3.5" />
            {totalPhotos.toLocaleString("en-IN")} photos
          </div>
        )}

        <h1 className="font-display text-5xl font-semibold leading-[1.05] tracking-tight animate-fade-up">
          {event.name}
        </h1>

        {event.tagline && (
          <p className="mt-2 text-sm opacity-80 animate-fade-up">{event.tagline}</p>
        )}

        <div className="mt-5 space-y-1.5 text-sm opacity-90 animate-fade-up">
          {dateStr && (
            <div className="inline-flex items-center gap-2">
              <Calendar className="h-4 w-4 opacity-70" /> {dateStr}
            </div>
          )}
          {location && (
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 opacity-70" /> {location}
            </div>
          )}
        </div>

        {isUpcoming ? (
          <div className="mt-7 rounded-2xl border border-background/15 bg-background/10 p-4 backdrop-blur-md animate-fade-up">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-saffron">
              <Clock className="h-3.5 w-3.5" /> Save the date
            </div>
            <p className="mt-2 text-sm opacity-90">
              Photos will be available {dateStr ? `on ${dateStr}` : "once the event begins"}.
              Bookmark this page and come back then.
            </p>
            <Button
              size="lg"
              disabled
              className="mt-4 h-14 w-full rounded-full bg-background/30 text-background"
            >
              Available on event day
            </Button>
          </div>
        ) : hasEnded ? (
          <div className="mt-7 rounded-2xl border border-background/15 bg-background/10 p-4 backdrop-blur-md animate-fade-up">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-rose">
              <Clock className="h-3.5 w-3.5" /> Event ended
            </div>
            <p className="mt-2 text-sm opacity-90">
              This event has finished and photo sharing is closed.
              Reach out to the studio if you still need access.
            </p>
            <Button
              size="lg"
              disabled
              className="mt-4 h-14 w-full rounded-full bg-background/30 text-background"
            >
              Event expired
            </Button>
          </div>
        ) : (
          <Button
            asChild
            size="lg"
            className="mt-7 h-14 w-full rounded-full bg-gradient-to-r from-saffron via-marigold to-rose text-ink font-semibold text-base shadow-glow hover:opacity-95 animate-fade-up"
          >
            <Link to="/e/$eventId/identify" params={{ eventId }}>
              Find My Photos <ArrowRight className="ml-1 h-5 w-5" />
            </Link>
          </Button>
        )}

        <p className="mt-4 text-center text-[11px] opacity-60">
          <Sparkles className="mr-1 inline h-3 w-3" />
          By continuing you agree to event-only face matching.
        </p>
      </div>

      <PoweredBy />
    </div>
  );
}
