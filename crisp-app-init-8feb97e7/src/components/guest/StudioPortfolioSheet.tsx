import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ChevronRight, Images, Loader2, X } from "lucide-react";
import { getPublicStudioPortfolio } from "@/backend/studio.functions";

type Album = {
  id: string;
  title: string;
  eventDate: string | null;
  coverUrl: string | null;
  images: { id: string; imageUrl: string }[];
};

export function StudioPortfolioSheet({
  studioId,
  studioName,
}: {
  studioId: string;
  studioName: string;
}) {
  const [open, setOpen] = useState(false);
  const fetchPortfolio = useServerFn(getPublicStudioPortfolio);
  const q = useQuery({
    queryKey: ["studio-portfolio", studioId],
    queryFn: () => fetchPortfolio({ data: { studioId } }),
    enabled: open,
  });
  const [activeAlbum, setActiveAlbum] = useState<Album | null>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);

  const data = q.data as { albums?: Album[]; studio?: { tagline?: string | null } | null } | undefined;
  const albums = (data?.albums ?? []) as Album[];
  const tagline = data?.studio?.tagline ?? null;

  return (
    <>
      <Sheet open={open} onOpenChange={(v) => { setOpen(v); if (!v) setActiveAlbum(null); }}>
        <SheetTrigger asChild>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-full bg-background/10 px-3 py-1.5 text-[11px] font-medium text-background/90 backdrop-blur-md transition hover:bg-background/20"
          >
            <Images className="h-3 w-3" />
            About this studio
          </button>
        </SheetTrigger>
        <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-2xl bg-background p-0 text-foreground">
          <SheetHeader className="border-b border-border/60 px-5 py-4 text-left">
            <SheetTitle className="text-base font-semibold">
              {activeAlbum ? activeAlbum.title : studioName}
            </SheetTitle>
            {!activeAlbum && tagline && (
              <p className="text-xs text-muted-foreground">{tagline}</p>
            )}
            {activeAlbum && (
              <button
                type="button"
                onClick={() => setActiveAlbum(null)}
                className="mt-1 w-fit text-xs text-muted-foreground hover:text-foreground"
              >
                ← Back to all events
              </button>
            )}
          </SheetHeader>

          <div className="p-5">
            {q.isLoading ? (
              <div className="grid place-items-center py-12 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : !activeAlbum ? (
              albums.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  This studio hasn't shared any past work yet.
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  {albums.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setActiveAlbum(a)}
                      className="group overflow-hidden rounded-xl border border-border/60 bg-secondary text-left transition hover:border-foreground/30"
                    >
                      <div className="aspect-[4/3] overflow-hidden bg-secondary">
                        {(a.coverUrl ?? a.images[0]?.imageUrl) && (
                          <img
                            src={a.coverUrl ?? a.images[0].imageUrl}
                            alt={a.title}
                            className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                            loading="lazy"
                          />
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-1 p-3">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{a.title}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {a.eventDate
                              ? new Date(a.eventDate).toLocaleDateString("en-IN", { month: "short", year: "numeric" })
                              : `${a.images.length} photos`}
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                      </div>
                    </button>
                  ))}
                </div>
              )
            ) : (
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                {activeAlbum.images.map((img) => (
                  <button
                    type="button"
                    key={img.id}
                    onClick={() => setLightbox(img.imageUrl)}
                    className="aspect-square overflow-hidden rounded-md bg-secondary"
                  >
                    <img src={img.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover transition hover:opacity-90" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>

      {lightbox && (
        <div
          className="fixed inset-0 z-[60] grid place-items-center bg-black/90 p-4"
          onClick={() => setLightbox(null)}
        >
          <button
            type="button"
            aria-label="Close"
            className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white"
          >
            <X className="h-4 w-4" />
          </button>
          <img src={lightbox} alt="" className="max-h-full max-w-full rounded-lg object-contain" />
        </div>
      )}
    </>
  );
}
