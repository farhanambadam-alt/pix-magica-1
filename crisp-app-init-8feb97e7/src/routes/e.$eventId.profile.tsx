import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useGuestSession } from "@/lib/guest-session";
import { BrandedShell } from "@/components/guest/BrandedShell";
import { BottomNav } from "@/components/guest/BottomNav";
import { GalleryLoader } from "@/components/guest/GalleryLoader";
import { Camera, Download, ChevronRight, LogOut } from "lucide-react";
import { clearGuestSession } from "@/backend/guest.functions";
import { getMyShares, getLeaderboard } from "@/backend/contest.functions";
import { toast } from "sonner";

export const Route = createFileRoute("/e/$eventId/profile")({
  head: () => ({
    meta: [
      { title: "Profile — Pixmagic" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ProfilePage,
});

function ProfilePage() {
  const { eventId } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const {
    studio,
    displayName,
    photos,
    sessionId,
    identityId,
    loading,
  } = useGuestSession();
  const identityScope = identityId ?? sessionId ?? "anonymous";

  const sharesQ = useQuery({
    queryKey: ["my-shares", eventId, identityScope],
    queryFn: () => getMyShares({ data: { eventId } }),
    enabled: !!sessionId,
  });
  const lbQ = useQuery({
    queryKey: ["leaderboard", eventId, identityScope, "all"],
    queryFn: () => getLeaderboard({ data: { eventId, scope: "all" } }),
    enabled: !!sessionId,
  });

  const switchM = useMutation({
    mutationFn: () => clearGuestSession(),
    onSuccess: () => {
      qc.clear();
      navigate({ to: "/e/$eventId/identify", params: { eventId }, replace: true });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (loading || sharesQ.isFetching || lbQ.isFetching) return <GalleryLoader eventId={eventId} rows={2} />;

  const sharedCount = sharesQ.data?.photoIds?.length ?? 0;
  const likes = lbQ.data?.me?.likeCount ?? 0;
  const initials = (displayName ?? "G").slice(0, 2).toUpperCase();

  const downloadAll = async () => {
    const unlocked = photos.filter((p) => p.url);
    if (unlocked.length === 0) {
      toast("No photos available to download yet");
      return;
    }
    const { downloadPhotosZip } = await import("@/lib/zip-download");
    const { guestPhotoDownloadUrl } = await import("@/lib/download");
    await downloadPhotosZip(
      unlocked.map((p, i) => ({
        url: guestPhotoDownloadUrl(eventId, p.id),
        name: `photo-${String(i + 1).padStart(3, "0")}`,
      })),
      studio?.name ?? "Event",
    );
  };

  return (
    <BrandedShell eventId={eventId}>
      <div className="space-y-6 pb-32 pt-4">
        {/* Header */}
        <header className="flex flex-col items-center gap-3 text-center">
          <div className="rounded-full bg-gradient-to-tr from-saffron via-marigold to-rose p-[3px]">
            <div className="grid h-20 w-20 place-items-center rounded-full bg-background">
              <div className="grid h-[72px] w-[72px] place-items-center rounded-full bg-gradient-to-tr from-saffron to-rose text-xl font-bold text-ink">
                {initials}
              </div>
            </div>
          </div>
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight">
              {displayName ?? "Guest"}
            </h1>
            <p className="text-sm text-muted-foreground">
              Guest at {studio?.name ?? "Studio"}
            </p>
          </div>
        </header>

        {/* Stats */}
        <section className="grid grid-cols-3 divide-x divide-border/60 rounded-2xl border border-border/60 bg-card py-4 shadow-soft">
          <Stat label="Photos" value={photos.length} />
          <Stat label="Shared" value={sharedCount} />
          <Stat label="Likes" value={likes} />
        </section>

        {/* Menu */}
        <section className="overflow-hidden rounded-2xl border border-border/60 bg-card shadow-soft">
          <Link
            to="/e/$eventId/scan"
            params={{ eventId }}
            className="flex items-center gap-3 px-4 py-3.5 transition hover:bg-secondary/50"
          >
            <Camera className="h-5 w-5 text-foreground" />
            <span className="flex-1 text-sm font-medium">Re-scan my face</span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </Link>
          <button
            type="button"
            onClick={downloadAll}
            className="flex w-full items-center gap-3 border-t border-border/60 px-4 py-3.5 text-left transition hover:bg-secondary/50"
          >
            <Download className="h-5 w-5 text-foreground" />
            <span className="flex-1 text-sm font-medium">Download all my photos</span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>
        </section>

        {/* Switch guest — destructive */}
        <button
          onClick={() => switchM.mutate()}
          disabled={switchM.isPending}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-border/60 bg-card px-4 py-3.5 text-sm font-semibold text-destructive shadow-soft transition hover:bg-destructive/5 disabled:opacity-60"
        >
          <LogOut className="h-4 w-4" />
          {switchM.isPending ? "Switching…" : "Switch guest"}
        </button>
      </div>
      <BottomNav eventId={eventId} />
    </BrandedShell>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col items-center justify-center px-2">
      <div className="font-display text-2xl font-bold tabular-nums">{value}</div>
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
    </div>
  );
}
