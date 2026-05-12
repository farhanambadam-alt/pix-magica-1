import { Outlet, Link, createRootRoute, HeadContent, Scripts, useRouter } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Toaster } from "@/components/ui/sonner";
import { installServerFnAuth } from "@/lib/server-fn-auth";

import appCss from "../styles.css?url";

const SITE_URL = "https://pixmagic.app";
const OG_IMAGE = "https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1600&q=80";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-soft px-4">
      <div className="max-w-md text-center animate-fade-up">
        <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-2xl bg-gradient-warm shadow-glow">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#1a1612" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
          </svg>
        </div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-saffron">404</p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-foreground">
          We couldn't find that page.
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The link may be old, or the event may have ended. Head home and we'll get you sorted.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex h-12 items-center justify-center rounded-full bg-foreground px-6 text-sm font-medium text-background transition-colors hover:bg-foreground/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function DefaultErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-soft px-4">
      <div className="max-w-md text-center animate-fade-up">
        <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-2xl bg-destructive/15">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-destructive" aria-hidden>
            <path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
          </svg>
        </div>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground">
          Something went sideways.
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          We couldn't load this page. It's likely temporary — give it another go.
        </p>
        {error?.message && (
          <pre className="mx-auto mt-4 max-w-sm overflow-x-auto rounded-2xl border border-border/60 bg-card p-3 text-left text-[11px] leading-relaxed text-muted-foreground">
            {error.message}
          </pre>
        )}
        <div className="mt-6 flex items-center justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex h-11 items-center justify-center rounded-full bg-foreground px-5 text-sm font-medium text-background transition-colors hover:bg-foreground/90"
          >
            Try again
          </button>
          <Link
            to="/"
            className="inline-flex h-11 items-center justify-center rounded-full border border-border bg-card px-5 text-sm font-medium text-foreground hover:bg-secondary"
          >
            Home
          </Link>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#f5b041" },
      { title: "Pixmagic — AI photo delivery for Indian studios" },
      {
        name: "description",
        content:
          "Pixmagic uses face recognition to deliver every guest only their own event photos — instantly, beautifully, with no login.",
      },
      { name: "author", content: "Pixmagic" },
      { property: "og:title", content: "Pixmagic — AI photo delivery for Indian studios" },
      {
        property: "og:description",
        content:
          "Face recognition photo delivery for Indian wedding & event studios. Guests scan once, see only their own photos.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: SITE_URL },
      { property: "og:image", content: OG_IMAGE },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Pixmagic — AI photo delivery for Indian studios" },
      {
        name: "twitter:description",
        content: "Guests scan once. See only their own photos. Magic.",
      },
      { name: "twitter:image", content: OG_IMAGE },
      { name: "description", content: "AI-powered mobile platform for instant event photo delivery using face recognition." },
      { property: "og:description", content: "AI-powered mobile platform for instant event photo delivery using face recognition." },
      { name: "twitter:description", content: "AI-powered mobile platform for instant event photo delivery using face recognition." },
      { property: "og:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/c7cc4813-ad5c-457f-bf9d-4eb8a7e68469/id-preview-78453fe7--7b331f01-6209-4c91-a7c2-d7614bab4590.lovable.app-1777562753783.png" },
      { name: "twitter:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/c7cc4813-ad5c-457f-bf9d-4eb8a7e68469/id-preview-78453fe7--7b331f01-6209-4c91-a7c2-d7614bab4590.lovable.app-1777562753783.png" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "apple-touch-icon", href: "/favicon.svg" },
      { rel: "manifest", href: "/manifest.webmanifest" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: DefaultErrorComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <a
          href="#main-content"
          className="sr-only fixed left-3 top-3 z-[100] inline-flex h-10 items-center rounded-full bg-foreground px-4 text-sm font-medium text-background shadow-elevated focus:not-sr-only focus:outline-none focus:ring-2 focus:ring-saffron focus:ring-offset-2 focus:ring-offset-background"
        >
          Skip to content
        </a>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  useEffect(() => {
    installServerFnAuth();
  }, []);
  const [qc] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } },
      }),
  );
  return (
    <QueryClientProvider client={qc}>
      <Outlet />
      <Toaster />
    </QueryClientProvider>
  );
}
