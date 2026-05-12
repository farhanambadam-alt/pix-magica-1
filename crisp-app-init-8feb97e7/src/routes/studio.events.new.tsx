import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createEvent } from "@/backend/studio.functions";
import { updateMonetization } from "@/backend/contest.functions";
import { getStudioReadiness } from "@/backend/r2.functions";
import { supabase } from "@/integrations/supabase/client";
import { useStudioSession } from "@/lib/studio-session";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Sparkles,
  Trophy,
  ImageIcon,
  Gift,
  ShieldAlert,
  ChevronDown,
  Upload,
  Loader2,
  X,
} from "lucide-react";
import { inr } from "@/lib/inr";
import { toast } from "sonner";

export const Route = createFileRoute("/studio/events/new")({
  head: () => ({ meta: [{ title: "New event — Pixmagic Studio" }] }),
  component: NewEventPage,
});

type Mode = "pay_per_image" | "social_contest" | "free";
type RewardType = "announcement" | "physical" | "cash_pool";

function NewEventPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { profile } = useStudioSession();
  const readinessQ = useQuery({
    queryKey: ["studio", "readiness"],
    queryFn: () => getStudioReadiness(),
  });
  const [step, setStep] = useState<"details" | "monetization" | "ready">("details");

  // Step 1
  const [name, setName] = useState("");
  const [startsAt, setStartsAt] = useState(""); // datetime-local
  const [endsAt, setEndsAt] = useState(""); // datetime-local
  const [venue, setVenue] = useState("");
  const [city, setCity] = useState("");
  const [tagline, setTagline] = useState("");

  // Step 2 — pricing/watermark
  const [single, setSingle] = useState(49);
  const [bundle, setBundle] = useState(299);
  const [all, setAll] = useState(999);
  const [watermark, setWatermark] = useState(true);

  // Step 2 — monetization
  const [mode, setMode] = useState<Mode>("pay_per_image");
  const [poolPercent, setPoolPercent] = useState(20);
  const [prizeTitle, setPrizeTitle] = useState("");
  const [prizeImageUrl, setPrizeImageUrl] = useState("");
  const [uploadingPrize, setUploadingPrize] = useState(false);
  const [rewardType, setRewardType] = useState<RewardType>("physical");
  const prizeFileRef = useRef<HTMLInputElement>(null);

  const [eventId, setEventId] = useState("");
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);

  const guestUrl =
    typeof window !== "undefined" && eventId
      ? `${window.location.origin}/e/${eventId}`
      : "";

  useEffect(() => {
    if (step === "ready" && guestUrl) {
      QRCode.toDataURL(guestUrl, {
        width: 480,
        margin: 2,
        color: { dark: "#1a1612", light: "#ffffff" },
      }).then(setQr);
    }
  }, [step, guestUrl]);

  function toIsoOrEmpty(local: string): string {
    if (!local) return "";
    const d = new Date(local);
    if (isNaN(d.getTime())) return "";
    return d.toISOString();
  }

  const createM = useMutation({
    mutationFn: async () => {
      const startsIso = toIsoOrEmpty(startsAt);
      const endsIso = toIsoOrEmpty(endsAt);
      if (startsIso && endsIso && new Date(endsIso) < new Date(startsIso)) {
        throw new Error("End time must be on or after start time.");
      }
      const res = await createEvent({
        data: {
          name: name.trim(),
          eventDate: startsAt ? startsAt.slice(0, 10) : "",
          endDate: endsAt ? endsAt.slice(0, 10) : "",
          startsAt: startsIso,
          endsAt: endsIso,
          venue: venue.trim(),
          city: city.trim(),
          tagline: tagline.trim(),
          coverUrl: "",
          pricing: { single, bundle, all },
          watermarkEnabled: watermark,
        },
      });
      await updateMonetization({
        data: {
          eventId: res.id,
          mode,
          contestPoolPercent:
            mode === "social_contest" && rewardType === "cash_pool" ? poolPercent : 0,
          prizeTitle:
            mode === "social_contest" && rewardType === "physical"
              ? prizeTitle.trim() || null
              : null,
          prizeImageUrl:
            mode === "social_contest" && rewardType === "physical" && prizeImageUrl.trim()
              ? prizeImageUrl.trim()
              : null,
        },
      });
      return res;
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["studio", "events"] });
      qc.invalidateQueries({ queryKey: ["studio", "overview"] });
      setEventId(res.id);
      setStep("ready");
    },
    onError: (e: Error) => toast.error(e.message || "Couldn't create event"),
  });

  function goToMonetization(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return toast.error("Event name is required");
    if (!startsAt) return toast.error("Start date & time is required");
    if (!endsAt) return toast.error("End date & time is required");
    if (new Date(endsAt) < new Date(startsAt)) {
      return toast.error("End must be on or after start time");
    }
    setStep("monetization");
  }

  async function onUploadPrize(file: File) {
    if (!file.type.startsWith("image/")) {
      toast.error("Pick an image file");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image must be under 5 MB");
      return;
    }
    setUploadingPrize(true);
    try {
      const studioId = profile?.studioId ?? "anon";
      const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
      const path = `${studioId}/prize-${Date.now()}.${ext}`;
      const { error } = await supabase.storage
        .from("prize-images")
        .upload(path, file, { upsert: true, contentType: file.type });
      if (error) throw error;
      const { data } = supabase.storage.from("prize-images").getPublicUrl(path);
      setPrizeImageUrl(data.publicUrl);
      toast.success("Prize image uploaded");
    } catch (err) {
      toast.error("Upload failed", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setUploadingPrize(false);
    }
  }

  if (readinessQ.isLoading) {
    return (
      <div className="mx-auto max-w-md py-16 text-center text-sm text-muted-foreground">
        Checking studio setup…
      </div>
    );
  }

  if (readinessQ.data && !readinessQ.data.ready) {
    const { r2Configured, r2Verified } = readinessQ.data;
    return (
      <div className="mx-auto max-w-xl space-y-5">
        <Link
          to="/studio/events"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to events
        </Link>
        <Card className="space-y-4 border-saffron/40 bg-saffron-soft/30 p-6">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-saffron text-ink">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <div className="font-display text-xl">Finish studio setup first</div>
              <div className="text-xs text-muted-foreground">
                Events upload guest photos straight to your storage, so we need it ready before you start.
              </div>
            </div>
          </div>
          <ul className="space-y-2 text-sm">
            <li className="flex items-center gap-2">
              <span
                className={`grid h-5 w-5 place-items-center rounded-full ${
                  r2Configured ? "bg-green-100 text-green-700" : "bg-secondary text-muted-foreground"
                }`}
              >
                {r2Configured ? <Check className="h-3 w-3" /> : "1"}
              </span>
              Add Cloudflare R2 credentials
            </li>
            <li className="flex items-center gap-2">
              <span
                className={`grid h-5 w-5 place-items-center rounded-full ${
                  r2Verified ? "bg-green-100 text-green-700" : "bg-secondary text-muted-foreground"
                }`}
              >
                {r2Verified ? <Check className="h-3 w-3" /> : "2"}
              </span>
              Run a successful connection test
            </li>
          </ul>
          <div className="flex justify-end">
            <Button
              onClick={() => navigate({ to: "/studio/settings" })}
              className="h-11 rounded-xl bg-foreground text-background hover:bg-foreground/90"
            >
              Open Settings
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (step === "ready") {
    return (
      <div className="mx-auto max-w-xl space-y-6">
        <div className="text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-saffron-soft text-saffron">
            <Sparkles className="h-6 w-6" />
          </div>
          <h1 className="font-display text-3xl tracking-tight">Your event is ready</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Share this QR code at the venue or send the link on WhatsApp.
          </p>
        </div>

        <Card className="flex flex-col items-center gap-5 border-border/70 p-6 shadow-elevated">
          {qr ? (
            <img src={qr} alt="Event QR" className="h-56 w-56 rounded-2xl bg-white p-2" />
          ) : (
            <div className="h-56 w-56 animate-pulse rounded-2xl bg-muted" />
          )}
          <div className="w-full">
            <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Guest link
            </div>
            <div className="mt-1.5 flex items-center gap-2">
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
            <Button variant="outline" className="h-11 rounded-xl" asChild>
              <a href={qr} download={`${eventId}-qr.png`}>Download QR</a>
            </Button>
            <Button
              className="h-11 rounded-xl bg-foreground text-background hover:bg-foreground/90"
              onClick={() => navigate({ to: "/studio/events/$eventId", params: { eventId } })}
            >
              Manage event
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (step === "monetization") {
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <button
          onClick={() => setStep("details")}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to details
        </button>

        <header>
          <div className="text-xs font-semibold uppercase tracking-[0.18em] text-saffron">Step 2 of 2</div>
          <h1 className="mt-1 font-display text-3xl tracking-tight">How will guests get their photos?</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Pick a mode — its specific settings appear below. You can change everything later.
          </p>
        </header>

        <div className="grid gap-3">
          <ModeAccordion
            value="pay_per_image"
            current={mode}
            onSelect={setMode}
            icon={<ImageIcon className="h-5 w-5" />}
            title="Pay per image"
            blurb="Guests unlock photos individually or as a bundle. You keep 100% of revenue."
          >
            <div className="space-y-3">
              <div className="flex items-end justify-between gap-3">
                <div>
                <div className="text-sm font-medium">Pricing tiers</div>
                <p className="text-xs text-muted-foreground">Shown to guests instantly when they unlock.</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-lg text-xs"
                  onClick={() => {
                    setSingle(0);
                    setBundle(0);
                    setAll(0);
                    toast.success("All tiers set to ₹0");
                  }}
                >
                  Set all to Free/Zero
                </Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <PriceField label="Single photo" value={single} onChange={setSingle} />
                <PriceField label="Bundle of 10" value={bundle} onChange={setBundle} />
                <PriceField label="Full gallery" value={all} onChange={setAll} />
              </div>
              <div className="flex items-center justify-between rounded-xl bg-card/70 px-4 py-2.5 text-xs">
                <span className="text-muted-foreground">Estimated revenue per 100 guests</span>
                <span className="font-medium">
                  {inr(Math.round((single * 0.4 + bundle * 0.35 + all * 0.15) * 100))}
                </span>
              </div>
              <WatermarkToggle value={watermark} onChange={setWatermark} />
            </div>
          </ModeAccordion>

          <ModeAccordion
            value="social_contest"
            current={mode}
            onSelect={setMode}
            icon={<Trophy className="h-5 w-5" />}
            title="Social contest"
            blurb="Guests share their photos and compete for likes. Top liker wins a prize."
            badge="New"
          >
            <div className="space-y-4">
              <div className="space-y-2">
                <Label className="text-xs font-medium text-muted-foreground">Reward type</Label>
                <div className="grid gap-2 sm:grid-cols-3">
                  {([
                    { id: "announcement", title: "Announcement only", blurb: "Just highlight the winner — no prize." },
                    { id: "physical", title: "Physical prize", blurb: "Give a real-world item (e.g. Polaroid)." },
                    { id: "cash_pool", title: "Cash pool", blurb: "Share a % of download revenue." },
                  ] as const).map((opt) => {
                    const sel = rewardType === opt.id;
                    return (
                      <button
                        type="button"
                        key={opt.id}
                        onClick={() => setRewardType(opt.id)}
                        className={`rounded-xl border p-3 text-left transition ${
                          sel
                            ? "border-saffron bg-saffron-soft/60 ring-2 ring-saffron/40"
                            : "border-border/70 bg-card hover:border-foreground/30"
                        }`}
                      >
                        <div className="text-sm font-medium">{opt.title}</div>
                        <div className="mt-0.5 text-[11px] text-muted-foreground">{opt.blurb}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {rewardType === "physical" && (
                <div className="space-y-3 rounded-xl border border-border/60 bg-card/50 p-3">
                  <Field label="Prize title">
                    <Input
                      value={prizeTitle}
                      onChange={(e) => setPrizeTitle(e.target.value)}
                      placeholder="Polaroid camera"
                      maxLength={120}
                      className="h-11 rounded-xl"
                    />
                  </Field>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-muted-foreground">Prize image</Label>
                    {prizeImageUrl ? (
                      <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-card p-2">
                        <img
                          src={prizeImageUrl}
                          alt="Prize"
                          className="h-16 w-16 rounded-lg object-cover"
                        />
                        <div className="flex-1 truncate text-xs text-muted-foreground">
                          {prizeImageUrl.split("/").pop()}
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setPrizeImageUrl("")}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => prizeFileRef.current?.click()}
                        disabled={uploadingPrize}
                        className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border/80 bg-card px-4 py-6 text-sm text-muted-foreground transition hover:border-foreground/30 hover:text-foreground"
                      >
                        {uploadingPrize ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" /> Uploading…
                          </>
                        ) : (
                          <>
                            <Upload className="h-4 w-4" /> Upload prize image (JPG/PNG, ≤ 5 MB)
                          </>
                        )}
                      </button>
                    )}
                    <input
                      ref={prizeFileRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) onUploadPrize(f);
                        e.target.value = "";
                      }}
                    />
                  </div>
                </div>
              )}

              {rewardType === "cash_pool" && (
                <div className="rounded-xl border border-border/60 bg-card/50 p-3">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs">Cash pool from each download</Label>
                    <div className="rounded-lg border border-border/70 bg-card px-2 py-0.5 text-xs font-medium tabular-nums">
                      {poolPercent}%
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={poolPercent}
                    onChange={(e) => setPoolPercent(Number(e.target.value))}
                    className="mt-2 w-full accent-saffron"
                  />
                  <p className="mt-1.5 text-[11px] text-muted-foreground">
                    E.g. on ₹{all} unlocks, ~{inr(Math.round((all * poolPercent) / 100))} per guest goes to the prize pool.
                  </p>
                </div>
              )}

              {rewardType === "announcement" && (
                <div className="rounded-xl border border-dashed border-border/70 bg-card/40 px-4 py-3 text-xs text-muted-foreground">
                  Winner will simply be announced — no monetary or physical prize.
                </div>
              )}

              <div>
                <div className="flex items-end justify-between gap-3">
                  <div className="text-sm font-medium">Pricing tiers</div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 rounded-lg text-xs"
                    onClick={() => {
                      setSingle(0);
                      setBundle(0);
                      setAll(0);
                      toast.success("All tiers set to ₹0");
                    }}
                  >
                    Set all to Free/Zero
                  </Button>
                </div>
                <div className="mt-2 grid gap-3 sm:grid-cols-3">
                  <PriceField label="Single photo" value={single} onChange={setSingle} />
                  <PriceField label="Bundle of 10" value={bundle} onChange={setBundle} />
                  <PriceField label="Full gallery" value={all} onChange={setAll} />
                </div>
              </div>

              <WatermarkToggle value={watermark} onChange={setWatermark} />
            </div>
          </ModeAccordion>

          <ModeAccordion
            value="free"
            current={mode}
            onSelect={setMode}
            icon={<Gift className="h-5 w-5" />}
            title="Free for everyone"
            blurb="All photos unlocked. Best for personal events or studios on retainer."
          >
            <WatermarkToggle value={watermark} onChange={setWatermark} />
          </ModeAccordion>
        </div>

        <div className="flex items-center justify-end gap-2 pb-4">
          <Button variant="ghost" type="button" onClick={() => setStep("details")}>
            Back
          </Button>
          <Button
            type="button"
            disabled={createM.isPending}
            onClick={() => createM.mutate()}
            className="h-11 rounded-xl bg-foreground text-background hover:bg-foreground/90"
          >
            {createM.isPending ? "Creating…" : "Create event & generate QR"}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        to="/studio/events"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to events
      </Link>

      <header>
        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-saffron">Step 1 of 2</div>
        <h1 className="mt-1 font-display text-3xl tracking-tight">Create a new event</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          When does it run? Pricing & monetization come next.
        </p>
      </header>

      <form onSubmit={goToMonetization} className="space-y-5">
        <Card className="space-y-5 border-border/70 p-5">
          <Field label="Event name *">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Aarav & Meera Wedding"
              required
              className="h-11 rounded-xl"
            />
          </Field>

          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Start date & time *">
              <Input
                type="datetime-local"
                value={startsAt}
                onChange={(e) => {
                  setStartsAt(e.target.value);
                  if (endsAt && e.target.value && endsAt < e.target.value) {
                    setEndsAt(e.target.value);
                  }
                }}
                required
                className="h-11 rounded-xl"
              />
            </Field>
            <Field label="End date & time *">
              <Input
                type="datetime-local"
                value={endsAt}
                min={startsAt || undefined}
                onChange={(e) => setEndsAt(e.target.value)}
                required
                className="h-11 rounded-xl"
              />
              {startsAt && endsAt && endsAt < startsAt && (
                <p className="text-xs text-destructive">End must be on or after start.</p>
              )}
            </Field>
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Venue">
              <Input
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                placeholder="Taj Lake Palace"
                className="h-11 rounded-xl"
              />
            </Field>
            <Field label="City">
              <Input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Udaipur"
                className="h-11 rounded-xl"
              />
            </Field>
          </div>

          <Field label="Tagline (optional)">
            <Textarea
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="Two families, one beautiful evening."
              rows={2}
              className="rounded-xl"
            />
          </Field>
        </Card>

        <div className="flex items-center justify-end gap-2 pb-4">
          <Button variant="ghost" type="button" onClick={() => navigate({ to: "/studio/events" })}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={!name.trim() || !startsAt || !endsAt}
            className="h-11 rounded-xl bg-foreground text-background hover:bg-foreground/90"
          >
            Next: Monetization <ArrowRight className="ml-1 h-4 w-4" />
          </Button>
        </div>
      </form>
    </div>
  );
}

function ModeAccordion({
  value,
  current,
  onSelect,
  icon,
  title,
  blurb,
  badge,
  children,
}: {
  value: Mode;
  current: Mode;
  onSelect: (m: Mode) => void;
  icon: React.ReactNode;
  title: string;
  blurb: string;
  badge?: string;
  children: React.ReactNode;
}) {
  const active = current === value;
  return (
    <Collapsible open={active}>
      <div
        className={`rounded-2xl border shadow-soft transition ${
          active
            ? "border-saffron bg-saffron-soft/40 ring-2 ring-saffron/40"
            : "border-border/70 bg-card hover:border-foreground/20"
        }`}
      >
        <CollapsibleTrigger asChild>
          <button
            type="button"
            onClick={() => onSelect(value)}
            className="flex w-full items-start gap-3 p-4 text-left"
          >
            <div
              className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
                active ? "bg-saffron text-ink" : "bg-secondary text-foreground"
              }`}
            >
              {icon}
            </div>
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <div className="font-medium">{title}</div>
                {badge && (
                  <span className="rounded-full bg-saffron px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink">
                    {badge}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">{blurb}</p>
            </div>
            <ChevronDown
              className={`mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform ${
                active ? "rotate-180" : ""
              }`}
            />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="overflow-hidden">
          <div className="border-t border-border/60 p-4">{children}</div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}

function WatermarkToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between rounded-xl bg-card/70 px-4 py-3 text-sm">
      <div>
        <div className="font-medium">Watermark previews</div>
        <div className="text-xs text-muted-foreground">
          Add a soft watermark to unpurchased photos.
        </div>
      </div>
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5 accent-saffron"
      />
    </label>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function PriceField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
          ₹
        </span>
        <Input
          type="number"
          min={0}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="h-11 rounded-xl pl-7"
        />
      </div>
    </div>
  );
}
