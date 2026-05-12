import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Camera, Upload, Lock } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BrandedShell } from "@/components/guest/BrandedShell";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Slider } from "@/components/ui/slider";
import { searchByFace } from "@/backend/faces.functions";
import { getCurrentGuest, getGuestGallery } from "@/backend/guest.functions";

import { MultiAngleCapture } from "@/components/guest/MultiAngleCapture";
import { SelfieDropzone } from "@/components/guest/SelfieDropzone";
import { useGuestSession } from "@/lib/guest-session";
import { toast } from "sonner";

export const Route = createFileRoute("/e/$eventId/scan")({
  head: () => ({
    meta: [
      { title: "Scan your face — Pixmagic" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: ScanPage,
});

function ScanPage() {
  const { eventId } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { event } = useGuestSession();
  const [tab, setTab] = useState<"live" | "upload">("live");
  // PRD §4.6 — strictness 70..99, default 90.
  const [strictness, setStrictness] = useState<number>(90);
  const searchFn = useServerFn(searchByFace);

  // Hard-block deep links into the scan page unless the event is live.
  useEffect(() => {
    if (event?.isUpcoming || event?.hasEnded) {
      navigate({ to: "/e/$eventId", params: { eventId }, replace: true });
    }
  }, [event?.isUpcoming, event?.hasEnded, eventId, navigate]);

  const search = async (imageBase64: string) =>
    searchFn({
      data: { eventId, imageBase64, threshold: strictness },
    });

  const matchMut = useMutation({
    // For multi-angle: try front first, then fall back through side captures
    // if the front returned 0 matches (PRD §F14).
    mutationFn: async (imgs: string[]) => {
      let last = await search(imgs[0]);
      if (last.restoredIdentity) return last;
      if (last.matchCount > 0 || last.noFaceInQuery === false) {
        if (last.matchCount > 0) return last;
      }
      for (let i = 1; i < imgs.length; i++) {
        const next = await search(imgs[i]);
        if (next.restoredIdentity || next.matchCount > 0) return next;
        last = next;
      }
      return last;
    },
    onSuccess: async (res) => {
      if (res.noFaceInQuery && res.matchCount === 0) {
        toast.error(
          "We couldn't find a face in that photo. Try better lighting or a clearer shot.",
        );
        return;
      }
      // Hand off identity-restore details to the gallery page so it can show
      // the name decision card. We use sessionStorage rather than route state
      // so it survives a full reload of the gallery route.
      if (res.restoredIdentity && typeof window !== "undefined") {
        try {
          sessionStorage.setItem(
            `pixmagic.identity.${eventId}`,
            JSON.stringify({
              storedName: res.storedName ?? null,
              typedName: res.typedName ?? null,
              at: Date.now(),
            }),
          );
        } catch {
          // Non-fatal — UI just won't show the decision card.
        }
      }
      // CRITICAL: refetch (not just invalidate) the session + gallery BEFORE
      // navigating so the next page never renders with the previous guest's
      // name or photo count. invalidate-only is async and races the nav.
      const guest = await qc.fetchQuery({
        queryKey: ["guest-session", eventId, "fresh"],
        queryFn: () => getCurrentGuest({ data: { eventId } }),
        staleTime: 0,
      });
      const sessionScope = guest.session?.id ?? "anon";
      const identityScope = guest.session?.identityId ?? guest.session?.id ?? "anonymous";
      if (guest.session?.hasScanned) {
        await qc.fetchQuery({
          queryKey: ["guest-gallery", eventId, sessionScope, identityScope],
          queryFn: () => getGuestGallery({ data: { eventId } }),
          staleTime: 0,
        });
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["guest-session", eventId] }),
        qc.invalidateQueries({ queryKey: ["guest-gallery", eventId] }),
        qc.refetchQueries({ queryKey: ["guest-session", eventId] }),
        qc.refetchQueries({ queryKey: ["guest-gallery", eventId] }),
        qc.refetchQueries({ queryKey: ["my-shares", eventId] }),
        qc.refetchQueries({ queryKey: ["my-participation", eventId] }),
        qc.refetchQueries({ queryKey: ["event-feed", eventId] }),
        qc.refetchQueries({ queryKey: ["contest-status", eventId] }),
        qc.refetchQueries({ queryKey: ["leaderboard", eventId] }),
      ]);
      navigate({ to: "/e/$eventId/finding", params: { eventId } });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <BrandedShell
      eventId={eventId}
      back={{ to: "/e/$eventId/identify", label: "Back" }}
    >
      <div className="pt-6 animate-fade-up">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-saffron">
          Step 2 of 2 · Find your photos
        </p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-balance">
          Let's find your face.
        </h1>
        <p className="mt-2 text-sm text-muted-foreground text-pretty">
          Take a quick 3-angle scan or upload a recent selfie. We match it
          against the event gallery in seconds.
        </p>

        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as "live" | "upload")}
          className="mt-6"
        >
          <TabsList className="grid w-full grid-cols-2 rounded-full">
            <TabsTrigger value="live" className="rounded-full gap-1.5">
              <Camera className="h-4 w-4" /> Live face scan
            </TabsTrigger>
            <TabsTrigger value="upload" className="rounded-full gap-1.5">
              <Upload className="h-4 w-4" /> Upload a selfie
            </TabsTrigger>
          </TabsList>

          <TabsContent value="live" className="mt-6">
            <MultiAngleCapture
              busy={matchMut.isPending}
              onComplete={(front, left, right) =>
                matchMut.mutate([front, left, right])
              }
            />
          </TabsContent>

          <TabsContent value="upload" className="mt-6">
            <SelfieDropzone
              busy={matchMut.isPending}
              onPicked={(b64) => matchMut.mutate([b64])}
            />
          </TabsContent>
        </Tabs>

        {/* Strictness control — PRD §4.6 */}
        <div className="mt-8 rounded-2xl border border-border/70 bg-card/70 p-4">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">Match strictness</span>
            <span className="font-mono tabular-nums text-saffron">
              {strictness}%
            </span>
          </div>
          <Slider
            value={[strictness]}
            min={70}
            max={99}
            step={1}
            onValueChange={(v) => setStrictness(v[0] ?? 90)}
            className="mt-3"
            disabled={matchMut.isPending}
          />
          <p className="mt-2 text-xs text-muted-foreground">
            Lower = more results (may include lookalikes). Higher = stricter,
            fewer false matches.
          </p>
        </div>

        <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1.5 text-xs text-muted-foreground backdrop-blur">
          <Lock className="h-3.5 w-3.5 text-saffron" />
          Your selfie is used only to find your photos at this event.
        </div>
      </div>
    </BrandedShell>
  );
}
