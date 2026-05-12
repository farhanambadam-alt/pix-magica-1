import { createFileRoute, Outlet, Link, useNavigate, useLocation } from "@tanstack/react-router";
import { useEffect } from "react";
import { StudioSessionProvider, useStudioSession } from "@/lib/studio-session";
import { Logo } from "@/components/Logo";
import {
  LayoutDashboard,
  CalendarDays,
  Wallet,
  Settings as SettingsIcon,
  Plus,
  LogOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

export const Route = createFileRoute("/studio")({
  component: () => (
    <StudioSessionProvider>
      <StudioGate>
        <StudioShell />
      </StudioGate>
    </StudioSessionProvider>
  ),
});

function SignInOutlet() {
  return <Outlet />;
}

function StudioGate({ children }: { children: React.ReactNode }) {
  const { isAuthed, isLoading } = useStudioSession();
  const navigate = useNavigate();
  const loc = useLocation();
  const onSignIn = loc.pathname.startsWith("/studio/sign-in");
  useEffect(() => {
    if (!isLoading && !isAuthed && !onSignIn) {
      navigate({ to: "/studio/sign-in" });
    }
  }, [isAuthed, isLoading, onSignIn, navigate]);
  // Render the sign-in route bare (no studio shell), even when unauthenticated.
  if (onSignIn) return <SignInOutlet />;
  if (isLoading || !isAuthed) return null;
  return <>{children}</>;
}

const navItems: Array<{ to: string; label: string; icon: typeof LayoutDashboard; exact?: boolean }> = [
  { to: "/studio", label: "Overview", icon: LayoutDashboard, exact: true },
  { to: "/studio/events", label: "Events", icon: CalendarDays },
  { to: "/studio/payouts", label: "Payouts", icon: Wallet },
  { to: "/studio/settings", label: "Settings", icon: SettingsIcon },
];

function StudioShell() {
  const { profile, signOut } = useStudioSession();
  const navigate = useNavigate();
  const displayName = profile?.fullName ?? profile?.email ?? "Studio";
  const avatarUrl = profile?.avatarUrl ?? undefined;
  const studioName = profile?.studioName ?? "My Studio";
  const email = profile?.email ?? "";

  return (
    <div className="min-h-screen bg-background">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border/70 bg-card/40 px-4 py-5 md:flex">
        <div className="px-2 pb-6">
          <Link to="/studio"><Logo /></Link>
        </div>
        <nav className="flex flex-1 flex-col gap-1">
          {navItems.map((item) => (
            <Link
              key={item.to}
              to={item.to as any}
              activeOptions={{ exact: item.exact }}
              activeProps={{ "data-active": "true" } as any}
              className="group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground data-[active=true]:bg-secondary data-[active=true]:text-foreground"
            >
              <item.icon className="h-[18px] w-[18px]" />
              {item.label}
            </Link>
          ))}
        </nav>
        <Button
          onClick={() => navigate({ to: "/studio/events/new" })}
          className="mt-2 w-full justify-center gap-2 rounded-xl bg-foreground text-background hover:bg-foreground/90"
        >
          <Plus className="h-4 w-4" /> New event
        </Button>
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-border/70 bg-card p-3">
          <Avatar className="h-9 w-9">
            <AvatarImage src={avatarUrl} />
            <AvatarFallback>{displayName.slice(0, 2).toUpperCase()}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{studioName}</div>
            <div className="truncate text-xs text-muted-foreground">{email}</div>
          </div>
          <button
            onClick={() => { signOut(); navigate({ to: "/studio/sign-in" }); }}
            className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* Main */}
      <div className="md:pl-64">
        {/* Mobile top bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-border/60 bg-background/80 px-4 py-3 backdrop-blur md:hidden">
          <Link to="/studio"><Logo /></Link>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={() => navigate({ to: "/studio/events/new" })}
              className="h-9 rounded-full bg-foreground text-background hover:bg-foreground/90"
            >
              <Plus className="h-4 w-4" /> New
            </Button>
            <Avatar className="h-9 w-9">
              <AvatarImage src={avatarUrl} />
              <AvatarFallback>{displayName.slice(0, 2).toUpperCase()}</AvatarFallback>
            </Avatar>
          </div>
        </header>

        <main className="px-4 pb-28 pt-4 md:px-8 md:pb-12 md:pt-8">
          <Outlet />
        </main>

        {/* Mobile bottom nav */}
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-border/70 bg-background/95 backdrop-blur md:hidden">
          <div className="grid grid-cols-4">
            {navItems.map((item) => (
              <Link
                key={item.to}
                to={item.to as any}
                activeOptions={{ exact: item.exact }}
                activeProps={{ "data-active": "true" } as any}
                className="flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium text-muted-foreground data-[active=true]:text-foreground"
              >
                <item.icon className="h-5 w-5" />
                {item.label}
              </Link>
            ))}
          </div>
        </nav>
      </div>
    </div>
  );
}
