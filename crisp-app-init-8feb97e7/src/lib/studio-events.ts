// Shared types & helpers for the real studio dashboard.
// All data comes from server functions; this module is presentation-only.

export type EventStatus = "upcoming" | "live" | "processing" | "completed";
export type EffectiveStatus = "upcoming" | "live" | "expired" | "processing";

export type RealStudioEvent = {
  id: string;
  name: string;
  status: EventStatus;
  event_date: string | null;
  end_date: string | null;
  starts_at: string | null;
  ends_at: string | null;
  venue: string | null;
  city: string | null;
  cover_url: string | null;
  tagline: string | null;
  client_name: string | null;
  pricing: { single: number; bundle: number; all: number };
  created_at: string;
  photoCount: number;
  guestCount: number;
  revenueInr: number;
};

/**
 * Derive a time-based event status. Prefers timestamps (starts_at/ends_at)
 * and falls back to date-only fields (event_date/end_date) when needed.
 *
 *  - upcoming: now < start
 *  - live:     start <= now <= end (or no end set yet, after start)
 *  - expired:  now > end
 */
export function getEventStatus(
  e: Pick<RealStudioEvent, "starts_at" | "ends_at" | "event_date" | "end_date" | "status">,
  now: Date = new Date(),
): EffectiveStatus {
  // Preserve "processing" as a workflow state independent of time.
  if (e.status === "processing") return "processing";

  const startIso = e.starts_at ?? (e.event_date ? `${e.event_date}T00:00:00` : null);
  const endIso =
    e.ends_at ??
    (e.end_date
      ? `${e.end_date}T23:59:59`
      : e.event_date
        ? `${e.event_date}T23:59:59`
        : null);

  const start = startIso ? new Date(startIso) : null;
  const end = endIso ? new Date(endIso) : null;
  const t = now.getTime();

  if (end && t > end.getTime()) return "expired";
  if (start && t < start.getTime()) return "upcoming";
  if (start && t >= start.getTime()) return "live";
  // No dates at all → fall back to stored status mapping.
  if (e.status === "completed") return "expired";
  return (e.status as EffectiveStatus) ?? "upcoming";
}

export function formatEventDate(iso: string | null): string {
  if (!iso) return "Date TBD";
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("en-IN", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

export function venueLine(e: { venue: string | null; city: string | null }): string {
  return [e.venue, e.city].filter(Boolean).join(", ") || "Venue TBD";
}

const FALLBACK_COVER =
  "https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1200&q=80";

export function eventCover(e: { cover_url: string | null }): string {
  return e.cover_url || FALLBACK_COVER;
}
