import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useStudioSession } from "@/lib/studio-session";
import { supabase } from "@/integrations/supabase/client";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

export const Route = createFileRoute("/studio/sign-in")({
  head: () => ({
    meta: [
      { title: "Sign in — Pixmagic Studio" },
      { name: "description", content: "Sign in to your Pixmagic studio dashboard with Google." },
    ],
  }),
  component: SignInPage,
});

function SignInPage() {
  const { isAuthed, isLoading } = useStudioSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isAuthed) navigate({ to: "/studio" });
  }, [isAuthed, navigate]);

  async function handleGoogle() {
    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: window.location.origin + "/studio",
        },
      });
      if (error) {
        toast.error("Couldn't sign in", {
          description: error.message ?? "Please try again.",
        });
        setBusy(false);
        return;
      }
      // Supabase OAuth redirects the browser, so we don't need to manually navigate here
    } catch (e) {
      toast.error("Couldn't sign in", {
        description: e instanceof Error ? e.message : "Please try again.",
      });
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-soft">
      <div className="absolute inset-0 -z-10 bg-gradient-radial opacity-60" />
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Link to="/"><Logo /></Link>
        <Link to="/" className="text-sm text-muted-foreground hover:text-foreground">
          ← Back to site
        </Link>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-col px-5 pb-16 pt-8 sm:pt-16">
        <div className="animate-fade-up rounded-3xl border border-border/70 bg-card/80 p-7 shadow-elevated backdrop-blur sm:p-9">
          <div className="mb-7 space-y-2">
            <h1 className="font-display text-3xl tracking-tight text-foreground">
              Welcome to Pixmagic Studio
            </h1>
            <p className="text-sm text-muted-foreground">
              Sign in to manage events, photos and payouts. Studio sign-in is Google only — no passwords to remember.
            </p>
          </div>

          <Button
            onClick={handleGoogle}
            disabled={busy || isLoading}
            className="h-12 w-full justify-center gap-3 rounded-xl bg-foreground text-[15px] font-medium text-background hover:bg-foreground/90"
          >
            <GoogleIcon />
            {busy ? "Opening Google…" : "Continue with Google"}
          </Button>

          <p className="mt-6 text-center text-xs text-muted-foreground">
            New here? Just continue with Google — your studio is created automatically on first sign-in.
          </p>
        </div>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          By continuing you agree to our Terms and Privacy.
        </p>
      </main>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
      <path fill="#fff" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.49h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.63z" opacity=".95"/>
      <path fill="#fff" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.81.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z" opacity=".75"/>
      <path fill="#fff" d="M3.97 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.82.96 4.05l3.01-2.33z" opacity=".55"/>
      <path fill="#fff" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 9 0 9 9 0 0 0 .96 4.95L3.97 7.28C4.68 5.16 6.66 3.58 9 3.58z" opacity=".85"/>
    </svg>
  );
}
