import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useStudioSession } from "@/lib/studio-session";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { getR2Status, testR2Connection, verifyAndSaveR2Credentials } from "@/backend/r2.functions";
import {
  getStudioBranding,
  updateStudioBranding,
  getStudioPortfolio,
  saveStudioPortfolio,
} from "@/backend/studio.functions";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  Eye, EyeOff, Check, X, ShieldCheck, Lock, Loader2, Upload, ImagePlus,
  Trash2, GripVertical, FolderPlus, Image as ImageIcon, Film, ExternalLink,
} from "lucide-react";

export const Route = createFileRoute("/studio/settings")({
  head: () => ({ meta: [{ title: "Settings — Pixmagic Studio" }] }),
  component: SettingsPage,
});

function SettingsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="font-display text-3xl tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">Storage, payouts and branding.</p>
      </header>

      <Tabs defaultValue="storage" className="space-y-4">
        <TabsList className="grid h-auto w-full grid-cols-3 gap-1 rounded-xl p-1">
          <TabsTrigger value="storage" className="rounded-lg">Storage</TabsTrigger>
          <TabsTrigger value="payouts" className="rounded-lg">Payouts</TabsTrigger>
          <TabsTrigger value="branding" className="rounded-lg">Branding</TabsTrigger>
        </TabsList>

        <TabsContent value="storage"><StorageTab /></TabsContent>
        <TabsContent value="payouts"><PayoutsTab /></TabsContent>
        <TabsContent value="branding"><BrandingTab /></TabsContent>
      </Tabs>
    </div>
  );
}

function StorageTab() {
  const verifyAndSave = useServerFn(verifyAndSaveR2Credentials);
  const status = useServerFn(getR2Status);
  const test = useServerFn(testR2Connection);
  const qc = useQueryClient();

  const [accountId, setAccountId] = useState("");
  const [accessKey, setAccessKey] = useState("");
  const [secret, setSecret] = useState("");
  const [bucket, setBucket] = useState("");
  const [jurisdiction, setJurisdiction] = useState<"auto" | "eu" | "fedramp">("auto");
  const [publicBaseUrl, setPublicBaseUrl] = useState("");
  const [revealSecret, setRevealSecret] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [testing, setTesting] = useState(false);
  const [verifyStep, setVerifyStep] = useState<string | null>(null);
  const [info, setInfo] = useState<Awaited<ReturnType<typeof status>> | null>(null);

  useEffect(() => {
    status().then(setInfo).catch(() => setInfo(null));
  }, [status]);

  async function refresh() {
    try { setInfo(await status()); } catch { /* ignore */ }
  }

  async function onVerifyAndSave() {
    setVerifying(true);
    setVerifyStep("Uploading test image…");
    try {
      const res = await verifyAndSave({
        data: {
          accountId,
          accessKeyId: accessKey,
          secretAccessKey: secret,
          bucket,
          jurisdiction,
          publicBaseUrl: publicBaseUrl || undefined,
          origin: window.location.origin,
        },
      });
      if (res.ok) {
        toast.success(`R2 verified & saved · ${res.latencyMs}ms`);
        setSecret("");
        await refresh();
        qc.invalidateQueries({ queryKey: ["studio", "readiness"] });
      } else {
        toast.error(`Connection failed`, { description: res.error });
      }
    } catch (e) {
      toast.error("Couldn't verify credentials", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setVerifying(false);
      setVerifyStep(null);
    }
  }

  async function onTest() {
    setTesting(true);
    try {
      const res = await test();
      if (res.ok) toast.success(`R2 connected · ${res.latencyMs}ms`);
      else toast.error("R2 test failed", { description: res.error });
      await refresh();
      qc.invalidateQueries({ queryKey: ["studio", "readiness"] });
    } catch (e) {
      toast.error("R2 test failed", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setTesting(false);
    }
  }

  const configured = !!info?.configured;
  const lastOk = info?.lastTestOk;

  return (
    <div className="space-y-4">
      <Card className="flex items-center justify-between gap-3 border-border/70 p-4">
        <div className="flex items-center gap-3">
          <span className={`grid h-9 w-9 place-items-center rounded-xl ${configured && lastOk ? "bg-saffron-soft text-foreground" : "bg-secondary text-muted-foreground"}`}>
            {configured && lastOk ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
          </span>
          <div>
            <div className="text-sm font-medium">
              {configured ? (lastOk ? "R2 connected" : "R2 configured (test failed)") : "Not configured"}
            </div>
            <div className="text-xs text-muted-foreground">
              {info?.bucket ? `Bucket: ${info.bucket}` : "Add credentials below"}
            </div>
          </div>
        </div>
        <Badge variant="secondary" className="rounded-full bg-secondary"><Lock className="mr-1 h-3 w-3" /> Encrypted</Badge>
      </Card>

      <Card className="space-y-4 border-border/70 p-5">
        <div>
          <div className="text-sm font-medium">Cloudflare R2 credentials</div>
          <div className="text-xs text-muted-foreground">Your photos stay in your bucket. We just stream them.</div>
        </div>
        <Field label="Cloudflare account ID">
          <Input value={accountId} onChange={(e) => setAccountId(e.target.value.trim())} className="h-11 rounded-xl font-mono text-xs" />
        </Field>
        <Field label="Bucket name">
          <Input value={bucket} onChange={(e) => setBucket(e.target.value.trim())} className="h-11 rounded-xl" />
        </Field>
        <Field label="Jurisdiction">
          <Select value={jurisdiction} onValueChange={(v) => setJurisdiction(v as "auto" | "eu" | "fedramp")}>
            <SelectTrigger className="h-11 rounded-xl"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Automatic / default</SelectItem>
              <SelectItem value="eu">EU jurisdiction</SelectItem>
              <SelectItem value="fedramp">FedRAMP jurisdiction</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Access key ID">
          <Input value={accessKey} onChange={(e) => setAccessKey(e.target.value.trim())} className="h-11 rounded-xl font-mono text-xs" />
        </Field>
        <Field label="Secret access key">
          <div className="relative">
            <Input
              type={revealSecret ? "text" : "password"}
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder={configured ? "•••••••••• (saved — re-enter to change)" : ""}
              className="h-11 rounded-xl pr-10 font-mono text-xs"
            />
            <button type="button" onClick={() => setRevealSecret((r) => !r)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
              {revealSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </Field>
        <Field label="Public base URL (optional)">
          <Input value={publicBaseUrl} onChange={(e) => setPublicBaseUrl(e.target.value.trim())} className="h-11 rounded-xl font-mono text-xs" />
        </Field>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-secondary/60 px-4 py-2.5 text-xs">
          <span className="flex items-center gap-2 text-muted-foreground">
            <ShieldCheck className="h-4 w-4" /> Encrypted with AES-256 at rest.
          </span>
        </div>
        <div className="flex flex-col items-end gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onTest} disabled={testing || verifying || !configured}>
            {testing ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> Testing…</> : "Re-test saved connection"}
          </Button>
          <Button onClick={onVerifyAndSave} disabled={verifying || !accountId || !accessKey || !secret || !bucket} className="rounded-xl bg-foreground text-background hover:bg-foreground/90">
            {verifying ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> {verifyStep ?? "Verifying…"}</> : "Verify & save"}
          </Button>
        </div>
      </Card>
    </div>
  );
}

function PayoutsTab() {
  return (
    <Card className="space-y-4 border-border/70 p-5">
      <div>
        <div className="text-sm font-medium">Bank details for Cashfree payouts</div>
        <p className="text-xs text-muted-foreground">We use Cashfree to send your earnings directly to your bank.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Account holder name"><Input className="h-11 rounded-xl" /></Field>
        <Field label="Account number"><Input className="h-11 rounded-xl font-mono" /></Field>
        <Field label="IFSC code"><Input className="h-11 rounded-xl font-mono" /></Field>
        <Field label="UPI (optional)"><Input className="h-11 rounded-xl" /></Field>
        <Field label="PAN"><Input className="h-11 rounded-xl font-mono" /></Field>
        <Field label="GSTIN (optional)"><Input className="h-11 rounded-xl font-mono" /></Field>
      </div>
      <div className="flex items-center justify-between rounded-xl bg-secondary/60 px-4 py-3 text-sm">
        <div>
          <div className="font-medium">Auto-payout</div>
          <div className="text-xs text-muted-foreground">Send my balance every Tuesday automatically.</div>
        </div>
        <Switch defaultChecked />
      </div>
      <div className="flex justify-end">
        <Button className="rounded-xl bg-foreground text-background hover:bg-foreground/90">Save bank details</Button>
      </div>
    </Card>
  );
}

const ACCENT_PRESETS = ["#F59E0B", "#E11D48", "#7C3AED", "#0F172A", "#10B981", "#0EA5E9"] as const;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

type PortfolioMediaType = "image" | "video";
type PortfolioImage = {
  id?: string;
  imageUrl: string;
  sortOrder?: number;
  mediaType?: PortfolioMediaType;
  metadata?: { category?: string; eventType?: string; year?: number };
};
type PortfolioAlbum = {
  id?: string;
  title: string;
  eventDate: string | null;
  coverUrl: string | null;
  description: string | null;
  images: PortfolioImage[];
};

function BrandingTab() {
  const { profile, refreshProfile } = useStudioSession();
  const fetchBranding = useServerFn(getStudioBranding);
  const saveBranding = useServerFn(updateStudioBranding);
  const fetchPortfolio = useServerFn(getStudioPortfolio);
  const savePortfolio = useServerFn(saveStudioPortfolio);
  const fileRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [accent, setAccent] = useState<string>("#F59E0B");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [albums, setAlbums] = useState<PortfolioAlbum[]>([]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchBranding(), fetchPortfolio()])
      .then(([bRes, pRes]) => {
        if (cancelled) return;
        const b = (bRes as { branding: { name: string; brand_color: string | null; tagline: string | null; logo_url: string | null } }).branding;
        setName(b.name ?? "");
        setTagline(b.tagline ?? "");
        setAccent(b.brand_color && HEX_RE.test(b.brand_color) ? b.brand_color : "#F59E0B");
        setLogoUrl(b.logo_url ?? null);
        type LoadedAlbum = {
          id: string; title: string; eventDate: string | null; coverUrl: string | null;
          description: string | null;
          images: { id: string; imageUrl: string; mediaType: string; metadata: { [k: string]: unknown } }[];
        };
        const loaded = (pRes as { albums?: LoadedAlbum[] }).albums ?? [];
        setAlbums(
          loaded.map((a) => ({
            id: a.id,
            title: a.title,
            eventDate: a.eventDate,
            coverUrl: a.coverUrl,
            description: a.description ?? null,
            images: a.images.map((im) => ({
              id: im.id,
              imageUrl: im.imageUrl,
              mediaType: (im.mediaType === "video" ? "video" : "image") as PortfolioMediaType,
              metadata: (im.metadata ?? {}) as PortfolioImage["metadata"],
            })),
          })),
        );
      })
      .catch((e: Error) => toast.error(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [fetchBranding, fetchPortfolio]);

  async function onPickLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!["image/png", "image/svg+xml"].includes(file.type)) {
      toast.error("Please choose an SVG or PNG file");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error("Logo must be under 2 MB");
      return;
    }
    if (!profile?.studioId) {
      toast.error("Studio not ready yet");
      return;
    }
    setUploading(true);
    try {
      const ext = file.type === "image/svg+xml" ? "svg" : "png";
      const path = `${profile.studioId}/logo-${Date.now()}.${ext}`;
      const { error } = await supabase.storage
        .from("studio-logos")
        .upload(path, file, { upsert: true, contentType: file.type });
      if (error) throw error;
      const { data } = supabase.storage.from("studio-logos").getPublicUrl(path);
      setLogoUrl(data.publicUrl);
      toast.success("Logo uploaded — don't forget to save");
    } catch (err) {
      toast.error("Logo upload failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setUploading(false);
    }
  }

  async function onSave() {
    if (!name.trim()) {
      toast.error("Studio name is required");
      return;
    }
    if (!HEX_RE.test(accent)) {
      toast.error("Pick a valid brand colour");
      return;
    }
    for (const a of albums) {
      if (!a.title.trim()) {
        toast.error("Each portfolio album needs a title");
        return;
      }
    }
    setSaving(true);
    try {
      await saveBranding({
        data: {
          name: name.trim(),
          tagline: tagline.trim() || null,
          brandColor: accent,
          logoUrl: logoUrl,
        },
      });
      await savePortfolio({
        data: {
          albums: albums.map((a, i) => ({
            id: a.id,
            title: a.title.trim(),
            eventDate: a.eventDate || null,
            coverUrl: a.coverUrl || a.images[0]?.imageUrl || null,
            description: a.description?.trim() || null,
            sortOrder: i,
            images: a.images.map((im, idx) => ({
              id: im.id,
              imageUrl: im.imageUrl,
              sortOrder: idx,
              mediaType: im.mediaType ?? "image",
              metadata: im.metadata ?? {},
            })),
          })),
        },
      });
      await refreshProfile();
      toast.success("Branding & portfolio saved");
    } catch (e) {
      toast.error("Couldn't save branding", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <Card className="p-8 text-center text-sm text-muted-foreground">Loading branding…</Card>
    );
  }

  return (
    <Card className="space-y-4 border-border/70 p-5" style={{ ['--brand-accent' as string]: accent } as React.CSSProperties}>
      <div>
        <div className="text-sm font-medium">Studio identity</div>
        <p className="text-xs text-muted-foreground">Guests see your branding on every event page.</p>
      </div>
      <Field label="Studio name">
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className="h-11 rounded-xl" />
      </Field>
      <Field label="Tagline">
        <Input value={tagline} onChange={(e) => setTagline(e.target.value)} maxLength={280} placeholder="Photographing love stories since 2014" className="h-11 rounded-xl" />
      </Field>
      <Field label="Logo">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl border border-dashed border-border/70 bg-secondary/40 text-muted-foreground hover:bg-secondary/60"
            aria-label="Upload logo"
          >
            {logoUrl ? (
              <img src={logoUrl} alt="Studio logo" className="h-full w-full object-contain" />
            ) : (
              <ImagePlus className="h-5 w-5" />
            )}
          </button>
          <div className="flex flex-col gap-1.5">
            <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
              {uploading ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Uploading…</> : <><Upload className="mr-1.5 h-3.5 w-3.5" /> {logoUrl ? "Replace logo" : "Upload SVG or PNG"}</>}
            </Button>
            {logoUrl && (
              <button type="button" onClick={() => setLogoUrl(null)} className="text-left text-xs text-muted-foreground hover:text-destructive">
                Remove
              </button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/svg+xml"
            className="hidden"
            onChange={onPickLogo}
          />
        </div>
      </Field>
      <Field label="Brand accent">
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="color"
            value={accent}
            onChange={(e) => setAccent(e.target.value)}
            className="h-10 w-14 cursor-pointer rounded-lg border border-border/70 bg-transparent p-1"
            aria-label="Pick brand colour"
          />
          <Input
            value={accent}
            onChange={(e) => setAccent(e.target.value.trim())}
            maxLength={7}
            className="h-10 w-28 rounded-lg font-mono text-xs uppercase"
          />
          <div className="flex gap-1.5">
            {ACCENT_PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setAccent(c)}
                className={`h-8 w-8 rounded-full ring-2 ring-offset-2 ring-offset-background transition ${accent.toLowerCase() === c.toLowerCase() ? "ring-foreground" : "ring-transparent hover:ring-foreground/40"}`}
                style={{ background: c }}
                aria-label={c}
              />
            ))}
          </div>
        </div>
        <BrandPreview accent={accent} logoUrl={logoUrl} name={name} tagline={tagline} />
      </Field>
      <PortfolioSection
        studioId={profile?.studioId ?? null}
        albums={albums}
        onChange={setAlbums}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        {profile?.studioId ? (
          <Link
            to="/showcase/$studioId"
            params={{ studioId: profile.studioId }}
            target="_blank"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Preview public showcase
          </Link>
        ) : <span />}
        <Button onClick={onSave} disabled={saving} className="rounded-xl bg-foreground text-background hover:bg-foreground/90">
          {saving ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> Saving…</> : "Save branding"}
        </Button>
      </div>
    </Card>
  );
}

function BrandPreview({ accent, logoUrl, name, tagline }: { accent: string; logoUrl: string | null; name: string; tagline: string }) {
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-border/60 bg-background">
      <div className="h-16" style={{ background: `linear-gradient(135deg, ${accent}, ${accent}99)` }} />
      <div className="flex items-center gap-3 p-4">
        {logoUrl ? (
          <img src={logoUrl} alt="" className="h-10 w-10 rounded-full object-cover ring-2 ring-background -mt-8" />
        ) : (
          <div className="grid h-10 w-10 place-items-center rounded-full text-[11px] font-bold text-white -mt-8 ring-2 ring-background" style={{ background: accent }}>
            {(name || "ST").slice(0, 2).toUpperCase()}
          </div>
        )}
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{name || "Your Studio"}</div>
          <div className="truncate text-xs text-muted-foreground">{tagline || "Tagline preview"}</div>
        </div>
        <button type="button" className="ml-auto rounded-full px-3 py-1.5 text-xs font-medium text-white" style={{ background: accent }}>
          Find my photos
        </button>
      </div>
    </div>
  );
}

function PortfolioSection({
  studioId,
  albums,
  onChange,
}: {
  studioId: string | null;
  albums: PortfolioAlbum[];
  onChange: (a: PortfolioAlbum[]) => void;
}) {
  function addAlbum() {
    onChange([
      ...albums,
      { title: `Event ${albums.length + 1}`, eventDate: null, coverUrl: null, description: null, images: [] },
    ]);
  }
  function removeAlbum(idx: number) {
    onChange(albums.filter((_, i) => i !== idx));
  }
  function updateAlbum(idx: number, patch: Partial<PortfolioAlbum>) {
    onChange(albums.map((a, i) => (i === idx ? { ...a, ...patch } : a)));
  }

  return (
    <div className="space-y-3 border-t border-border/60 pt-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-medium">Studio Portfolio</div>
          <p className="text-xs text-muted-foreground">
            Showcase your past events. Guests will see this as a subtle "About this studio" link
            on the welcome screen — it won't interrupt the Find My Photos flow.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={addAlbum} className="shrink-0">
          <FolderPlus className="mr-1.5 h-3.5 w-3.5" /> New album
        </Button>
      </div>

      {albums.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border/70 bg-secondary/30 p-6 text-center text-xs text-muted-foreground">
          No portfolio albums yet. Create one per completed event to show guests your work.
        </div>
      ) : (
        <div className="space-y-4">
          {albums.map((album, idx) => (
            <PortfolioAlbumEditor
              key={album.id ?? `new-${idx}`}
              studioId={studioId}
              album={album}
              onChange={(patch) => updateAlbum(idx, patch)}
              onRemove={() => removeAlbum(idx)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function PortfolioAlbumEditor({
  studioId,
  album,
  onChange,
  onRemove,
}: {
  studioId: string | null;
  album: PortfolioAlbum;
  onChange: (patch: Partial<PortfolioAlbum>) => void;
  onRemove: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  async function uploadFiles(files: File[]) {
    if (!studioId) {
      toast.error("Studio not ready yet");
      return;
    }
    const valid = files.filter((f) => f.type.startsWith("image/") || f.type.startsWith("video/"));
    if (valid.length === 0) {
      toast.error("Only image or video files are allowed");
      return;
    }
    const limit = 50 * 1024 * 1024;
    const oversized = valid.filter((f) => f.size > limit);
    if (oversized.length) {
      toast.error(`${oversized.length} file(s) exceed 50 MB and were skipped`);
    }
    const uploads = valid.filter((f) => f.size <= limit);
    if (uploads.length === 0) return;
    setUploading(true);
    const newImages: PortfolioImage[] = [];
    try {
      for (const file of uploads) {
        const ext = (file.name.split(".").pop() || "jpg").toLowerCase().slice(0, 5);
        const path = `${studioId}/portfolio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const { error } = await supabase.storage
          .from("studio-portfolio")
          .upload(path, file, { contentType: file.type, upsert: false });
        if (error) throw error;
        const { data } = supabase.storage.from("studio-portfolio").getPublicUrl(path);
        newImages.push({
          imageUrl: data.publicUrl,
          mediaType: file.type.startsWith("video/") ? "video" : "image",
          metadata: {},
        });
      }
      onChange({ images: [...album.images, ...newImages] });
      toast.success(`Added ${newImages.length} item${newImages.length > 1 ? "s" : ""}`);
    } catch (err) {
      toast.error("Upload failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setUploading(false);
    }
  }

  function removeImage(idx: number) {
    onChange({ images: album.images.filter((_, i) => i !== idx) });
  }

  function updateImageMeta(idx: number, patch: Partial<NonNullable<PortfolioImage["metadata"]>>) {
    onChange({
      images: album.images.map((im, i) =>
        i === idx ? { ...im, metadata: { ...(im.metadata ?? {}), ...patch } } : im,
      ),
    });
  }

  return (
    <Card className="space-y-3 border-border/70 bg-secondary/30 p-4">
      <div className="flex items-start gap-2">
        <GripVertical className="mt-3 h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="grid flex-1 gap-2 sm:grid-cols-[1fr_180px]">
          <Input
            value={album.title}
            onChange={(e) => onChange({ title: e.target.value })}
            maxLength={120}
            placeholder="Event title (e.g. Riya & Arjun's Sangeet)"
            className="h-10 rounded-lg"
          />
          <Input
            type="date"
            value={album.eventDate ?? ""}
            onChange={(e) => onChange({ eventDate: e.target.value || null })}
            className="h-10 rounded-lg"
          />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onRemove}
          aria-label="Delete album"
          className="shrink-0 text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>

      <textarea
        value={album.description ?? ""}
        onChange={(e) => onChange({ description: e.target.value })}
        maxLength={2000}
        rows={2}
        placeholder="A short story about this event (shown to guests on the showcase)"
        className="w-full resize-none rounded-lg border border-border/70 bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-foreground"
      />

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const files = Array.from(e.dataTransfer.files);
          if (files.length) void uploadFiles(files);
        }}
        onClick={() => inputRef.current?.click()}
        className={`grid cursor-pointer place-items-center gap-1 rounded-xl border-2 border-dashed p-6 text-center transition ${
          dragOver ? "border-foreground bg-foreground/5" : "border-border/70 bg-background/40 hover:border-foreground/40"
        }`}
      >
        {uploading ? (
          <>
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            <div className="text-xs text-muted-foreground">Uploading…</div>
          </>
        ) : (
          <>
            <Upload className="h-5 w-5 text-muted-foreground" />
            <div className="text-xs font-medium">Drop photos here or click to upload</div>
            <div className="text-[11px] text-muted-foreground">Images or videos — up to 50 MB each</div>
          </>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="image/*,video/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length) void uploadFiles(files);
          }}
        />
      </div>

      {album.images.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
          {album.images.map((img, idx) => (
            <div
              key={img.id ?? `${idx}-${img.imageUrl}`}
              className="group relative space-y-1 rounded-lg bg-secondary p-1.5"
            >
              <div className="relative aspect-square overflow-hidden rounded-md bg-background">
                {img.mediaType === "video" ? (
                  <>
                    <video src={img.imageUrl} className="h-full w-full object-cover" muted preload="metadata" />
                    <div className="absolute inset-0 grid place-items-center bg-black/30 text-white">
                      <Film className="h-5 w-5" />
                    </div>
                  </>
                ) : (
                  <img src={img.imageUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                )}
              </div>
              <div className="grid grid-cols-2 gap-1">
                <Input
                  value={img.metadata?.category ?? ""}
                  onChange={(e) => updateImageMeta(idx, { category: e.target.value })}
                  placeholder="Category"
                  className="h-7 rounded-md text-[11px]"
                />
                <Input
                  value={img.metadata?.year ? String(img.metadata.year) : ""}
                  onChange={(e) => {
                    const n = parseInt(e.target.value, 10);
                    updateImageMeta(idx, { year: Number.isFinite(n) ? n : undefined });
                  }}
                  placeholder="Year"
                  inputMode="numeric"
                  className="h-7 rounded-md text-[11px]"
                />
              </div>
              <button
                type="button"
                onClick={() => removeImage(idx)}
                aria-label="Remove image"
                className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-background/90 text-foreground opacity-0 shadow-sm transition group-hover:opacity-100 hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      {album.images.length === 0 && (
        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <ImageIcon className="h-3 w-3" /> Empty albums won't be shown to guests.
        </div>
      )}
    </Card>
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
