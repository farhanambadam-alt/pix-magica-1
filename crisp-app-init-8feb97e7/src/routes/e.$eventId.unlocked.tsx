import { createFileRoute, Link } from "@tanstack/react-router";
import { Download, Instagram, MessageCircle, Sparkles, Link as LinkIcon, Images } from "lucide-react";
import { BrandedShell } from "@/components/guest/BrandedShell";
import { Button } from "@/components/ui/button";
import { Confetti } from "@/components/Confetti";
import { useGuestSession } from "@/lib/guest-session";
import { toast } from "sonner";
import { downloadMany, guestPhotoDownloadUrl } from "@/lib/download";
import { useState } from "react";

export const Route = createFileRoute("/e/$eventId/unlocked")({
  head: () => ({
    meta: [
      { title: "Unlocked! — Pixmagic" },
      { name: "description", content: "Your photos are unlocked. Download or share them." },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: UnlockedPage,
});

function UnlockedPage() {
  const { eventId } = Route.useParams();
  const { event, photos, purchases, displayName } = useGuestSession();
  const [downloading, setDownloading] = useState(false);

  const unlockedPhotos = purchases.all
    ? photos
    : photos.filter((p) => purchases.photoIds.includes(p.id));

  const shareText = `Just got my photos from ${event?.name ?? "the event"} via Pixmagic ✨`;
  const galleryUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/e/${eventId}`
      : `https://pixmagic.app/e/${eventId}`;
  const waUrl = `https://wa.me/?text=${encodeURIComponent(`${shareText} ${galleryUrl}`)}`;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(galleryUrl);
      toast.success("Gallery link copied", {
        description: "Share it with friends and family.",
      });
    } catch {
      toast.error("Couldn't copy link");
    }
  }

  return (
    <BrandedShell
      eventId={eventId}
      back={{ to: "/e/$eventId/gallery", label: "Gallery" }}
    >
      <Confetti active />
      <div className="relative pt-10 text-center animate-fade-up">
        <div className="relative mx-auto grid h-20 w-20 place-items-center rounded-full bg-gradient-warm shadow-glow animate-pulse-glow">
          <Sparkles className="h-10 w-10 text-ink" />
        </div>

        <h1 className="mt-6 font-display text-3xl font-semibold tracking-tight text-balance">
          {displayName ? `${displayName.split(" ")[0]}, ` : ""}your photos are ready ✨
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground text-pretty">
          {unlockedPhotos.length} photo{unlockedPhotos.length === 1 ? "" : "s"} unlocked
          in full HD. Yours to keep, forever.
        </p>

        <div className="mt-8 grid grid-cols-3 gap-2">
          {unlockedPhotos.slice(0, 6).map((p, i) => (
            <img
              key={p.id}
              src={p.thumbUrl}
              alt={`Unlocked photo ${i + 1}`}
              className="aspect-square w-full rounded-xl object-cover shadow-soft animate-fade-up"
              style={{ animationDelay: `${i * 80}ms`, animationFillMode: "both" }}
            />
          ))}
        </div>

        <div className="mt-8 space-y-2">
          <Button
            size="lg"
            disabled={downloading || unlockedPhotos.length === 0}
            className="h-14 w-full rounded-full bg-foreground text-background hover:bg-foreground/90"
            onClick={async () => {
              if (unlockedPhotos.length === 0) return;
              setDownloading(true);
              toast(`Preparing ${unlockedPhotos.length} photo${unlockedPhotos.length === 1 ? "" : "s"}…`);
              await downloadMany(
                unlockedPhotos.map((p) => ({
                  url: guestPhotoDownloadUrl(eventId, p.id),
                })),
              );
              setDownloading(false);
            }}
          >
            <Download className="mr-2 h-4 w-4" />
            {downloading
              ? "Downloading…"
              : `Download all ${unlockedPhotos.length} photo${unlockedPhotos.length === 1 ? "" : "s"}`}
          </Button>
          <Button
            asChild
            variant="outline"
            size="lg"
            className="h-12 w-full rounded-full border-border bg-card"
          >
            <Link to="/e/$eventId/gallery" params={{ eventId }}>
              <Images className="mr-2 h-4 w-4" /> Open my gallery
            </Link>
          </Button>

          <div className="grid grid-cols-3 gap-2">
            <Button
              asChild
              variant="outline"
              className="h-12 rounded-full border-border bg-card"
            >
              <a href={waUrl} target="_blank" rel="noreferrer" aria-label="Share on WhatsApp">
                <MessageCircle className="mr-1.5 h-4 w-4" /> WhatsApp
              </a>
            </Button>
            <Button
              variant="outline"
              className="h-12 rounded-full border-border bg-card"
              onClick={() => {
                if (navigator.share) {
                  navigator.share({ title: "My photos", text: shareText, url: galleryUrl }).catch(() => {});
                } else {
                  window.open("https://www.instagram.com", "_blank");
                }
              }}
              aria-label="Share to Instagram"
            >
              <Instagram className="mr-1.5 h-4 w-4" /> Insta
            </Button>
            <Button
              variant="outline"
              className="h-12 rounded-full border-border bg-card"
              onClick={copyLink}
              aria-label="Copy gallery link"
            >
              <LinkIcon className="mr-1.5 h-4 w-4" /> Link
            </Button>
          </div>
        </div>

        <p className="mt-8 text-[11px] text-muted-foreground">
          Available for 90 days
        </p>
      </div>
    </BrandedShell>
  );
}
