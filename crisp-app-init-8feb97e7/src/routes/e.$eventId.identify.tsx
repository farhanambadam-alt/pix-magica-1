import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { ArrowRight, Lock } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BrandedShell } from "@/components/guest/BrandedShell";
import { Button } from "@/components/ui/button";
import { useGuestSession } from "@/lib/guest-session";
import { ensureGuestSession, getCurrentGuest } from "@/backend/guest.functions";

const schema = z.object({
  name: z.string().trim().min(2, "Please enter your name").max(60, "That's a bit long"),
});

export const Route = createFileRoute("/e/$eventId/identify")({
  head: () => ({
    meta: [
      { title: "Get started — Pixmagic" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: IdentifyPage,
});

function IdentifyPage() {
  const { eventId } = Route.useParams();
  const { event } = useGuestSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | undefined>();

  // Only live events may continue into guest identification.
  useEffect(() => {
    if (event?.isUpcoming || event?.hasEnded) {
      navigate({ to: "/e/$eventId", params: { eventId }, replace: true });
    }
  }, [event?.isUpcoming, event?.hasEnded, eventId, navigate]);

  const ensureMut = useMutation({
    mutationFn: (displayName: string) =>
      ensureGuestSession({ data: { eventId, displayName } }),
    onSuccess: async () => {
      await qc.fetchQuery({
        queryKey: ["guest-session", eventId, "fresh"],
        queryFn: () => getCurrentGuest({ data: { eventId } }),
        staleTime: 0,
      });
      navigate({ to: "/e/$eventId/scan", params: { eventId } });
    },
    onError: (e: Error) => setError(e.message),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const result = schema.safeParse({ name });
    if (!result.success) {
      setError(result.error.flatten().fieldErrors.name?.[0]);
      return;
    }
    ensureMut.mutate(result.data.name);
  }

  return (
    <BrandedShell eventId={eventId} back={{ to: "/e/$eventId", label: event?.name ?? "Welcome" }}>
      <div className="pt-8 animate-fade-up">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-saffron">Step 1 of 2</p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-balance">
          Hi! What should we call you?
        </h1>
        <p className="mt-2 text-sm text-muted-foreground text-pretty">
          So your gallery feels personal. We won't share this anywhere.
        </p>

        <form onSubmit={submit} className="mt-8 space-y-5">
          <div>
            <label className="text-xs font-medium text-muted-foreground">Your name</label>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              placeholder="Priya Sharma"
              className="mt-1.5 block h-14 w-full rounded-2xl border border-border bg-card px-4 text-lg shadow-soft outline-none transition focus:border-saffron focus:ring-2 focus:ring-saffron/30"
            />
            {error && <p className="mt-1.5 text-xs text-destructive">{error}</p>}
          </div>

          <Button
            type="submit"
            size="lg"
            disabled={ensureMut.isPending}
            className="h-14 w-full rounded-full bg-foreground text-background hover:bg-foreground/90"
          >
            {ensureMut.isPending ? "Saving…" : "Continue"} <ArrowRight className="ml-1 h-4 w-4" />
          </Button>
        </form>

        <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1.5 text-xs text-muted-foreground">
          <Lock className="h-3.5 w-3.5 text-saffron" />
          Your face is processed on this device only.
        </div>
      </div>
    </BrandedShell>
  );
}
