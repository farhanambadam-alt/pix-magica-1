import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getPublicStudioPortfolio } from "@/backend/studio.functions";
import { Loader2, X, Calendar, Play } from "lucide-react";

export const Route = createFileRoute("/showcase/$studioId")({
  head: ({ params }) => ({ meta: [{ title: `Studio Showcase` }, { name: "description", content: `Past work from studio ${params.studioId}` }] }),
  component: ShowcasePage,
});

type Img = { id: string; imageUrl: string; mediaType: string; metadata: { [k: string]: unknown } };
type Album = { id: string; title: string; eventDate: string | null; coverUrl: string | null; description: string | null; images: Img[] };

function ShowcasePage() {
  const { studioId } = Route.useParams();
  const fetchPortfolio = useServerFn(getPublicStudioPortfolio);
  const q = useQuery({
    queryKey: ["public-showcase", studioId],
    queryFn: () => fetchPortfolio({ data: { studioId } }),
  });
  const [activeAlbum, setActiveAlbum] = useState<Album | null>(null);
  const [activeImg, setActiveImg] = useState<Img | null>(null);

  const data = q.data as { studio?: { name: string; tagline: string | null; logoUrl: string | null; brandColor: string | null } | null; albums?: Album[] } | undefined;
  const studio = data?.studio;
  const albums = (data?.albums ?? []) as Album[];
  const accent = studio?.brandColor && /^#[0-9a-fA-F]{6}$/.test(studio.brandColor) ? studio.brandColor : "#0F172A";

  useEffect(() => {
    document.documentElement.style.setProperty("--brand-accent", accent);
  }, [accent]);

  if (q.isLoading) {
    return <div className="grid min-h-[60vh] place-items-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  return (
    <div className="min-h-[100dvh] bg-background text-foreground">
      <header className="relative overflow-hidden border-b border-border/60">
        <div className="absolute inset-0 opacity-90" style={{ background: `linear-gradient(135deg, ${accent}, ${accent}cc)` }} />
        <div className="relative mx-auto flex max-w-5xl flex-col items-start gap-3 px-6 py-16 text-white">
          {studio?.logoUrl && <img src={studio.logoUrl} alt="" className="h-12 w-12 rounded-full bg-white/20 object-contain p-1" />}
          <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">{studio?.name ?? "Studio Showcase"}</h1>
          {studio?.tagline && <p className="max-w-xl text-base opacity-90">{studio.tagline}</p>}
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        {albums.length === 0 ? (
          <div className="py-20 text-center text-sm text-muted-foreground">No portfolio events published yet.</div>
        ) : !activeAlbum ? (
          <section className="columns-1 gap-3 sm:columns-2 lg:columns-3 [&>*]:mb-3">
            {albums.map((a) => {
              const cover = a.coverUrl ?? a.images.find((i) => i.mediaType !== "video")?.imageUrl ?? a.images[0]?.imageUrl;
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setActiveAlbum(a)}
                  className="group block w-full break-inside-avoid overflow-hidden rounded-2xl bg-secondary text-left transition hover:opacity-95"
                >
                  {cover && <img src={cover} alt={a.title} loading="lazy" className="w-full object-cover transition duration-700 group-hover:scale-[1.02]" />}
                  <div className="p-4">
                    <div className="text-base font-semibold">{a.title}</div>
                    <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                      {a.eventDate && (<><Calendar className="h-3 w-3" /> {new Date(a.eventDate).toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</>)}
                      <span className="ml-auto" style={{ color: accent }}>{a.images.length} items →</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </section>
        ) : (
          <section className="space-y-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <button type="button" onClick={() => setActiveAlbum(null)} className="mb-2 text-xs text-muted-foreground hover:text-foreground">← All events</button>
                <h2 className="font-display text-3xl font-semibold tracking-tight">{activeAlbum.title}</h2>
                {activeAlbum.eventDate && <div className="mt-1 text-sm text-muted-foreground">{new Date(activeAlbum.eventDate).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</div>}
                {activeAlbum.description && <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">{activeAlbum.description}</p>}
              </div>
            </div>
            <div className="columns-2 gap-2 sm:columns-3 lg:columns-4 [&>*]:mb-2">
              {activeAlbum.images.map((im) => (
                <button
                  key={im.id}
                  type="button"
                  onClick={() => setActiveImg(im)}
                  className="relative block w-full break-inside-avoid overflow-hidden rounded-lg bg-secondary"
                >
                  {im.mediaType === "video" ? (
                    <div className="relative">
                      <video src={im.imageUrl} preload="metadata" className="w-full" muted />
                      <div className="absolute inset-0 grid place-items-center bg-black/30"><Play className="h-8 w-8 text-white" /></div>
                    </div>
                  ) : (
                    <img src={im.imageUrl} alt="" loading="lazy" className="w-full object-cover transition duration-500 hover:opacity-90" />
                  )}
                </button>
              ))}
            </div>
          </section>
        )}
      </main>

      {activeImg && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/95 p-4" onClick={() => setActiveImg(null)}>
          <button type="button" aria-label="Close" className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white"><X className="h-5 w-5" /></button>
          {activeImg.mediaType === "video" ? (
            <video src={activeImg.imageUrl} controls autoPlay className="max-h-full max-w-full rounded-lg" onClick={(e) => e.stopPropagation()} />
          ) : (
            <img src={activeImg.imageUrl} alt="" className="max-h-full max-w-full rounded-lg object-contain" />
          )}
        </div>
      )}
    </div>
  );
}
