import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useGuestSession } from "@/lib/guest-session";
import { PoweredBy } from "@/components/PoweredBy";
import { HelpButton } from "@/components/guest/HelpButton";

function initialsOf(name?: string | null): string {
  if (!name) return "ST";
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]).join("").toUpperCase() || "ST";
}

export function BrandedShell({
  eventId,
  children,
  back,
  contained = true,
  hideHelp = false,
}: {
  eventId: string;
  children: ReactNode;
  back?: { to: string; label?: string };
  contained?: boolean;
  hideHelp?: boolean;
}) {
  const { studio } = useGuestSession();
  const studioName = studio?.name ?? "Studio";
  const initials = initialsOf(studioName);
  return (
    <div className="relative min-h-[100dvh] overflow-x-clip bg-gradient-soft">
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link
        href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=Inter:wght@400;500;600;700&display=swap"
        rel="stylesheet"
      />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-gradient-radial opacity-70" />

      <header className="relative z-10 mx-auto flex h-14 max-w-2xl items-center justify-between px-4">
        {back ? (
          <Link
            to={back.to as never}
            params={{ eventId } as never}
            className="-ml-2 inline-flex items-center gap-1 rounded-full px-2 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
            aria-label={`Back to ${back.label ?? "previous step"}`}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
            {back.label ?? "Back"}
          </Link>
        ) : (
          <span className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
            Pixmagic
          </span>
        )}
        <div className="flex items-center gap-2 text-xs">
          {studio?.logoUrl ? (
            <img src={studio.logoUrl} alt="" className="h-7 w-7 rounded-full object-cover" />
          ) : (
            <div
              className="grid h-7 w-7 place-items-center rounded-full bg-gradient-warm text-[10px] font-bold text-ink"
              aria-hidden
            >
              {initials}
            </div>
          )}
          <span className="hidden text-muted-foreground sm:inline">{studioName}</span>
        </div>
      </header>

      <main
        id="main-content"
        className={
          contained
            ? "relative z-10 mx-auto w-full max-w-2xl px-4 pb-32"
            : "relative z-10"
        }
      >
        {children}
      </main>

      <PoweredBy />
      {!hideHelp && <HelpButton />}
    </div>
  );
}
