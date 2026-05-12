import { Link, useRouterState } from "@tanstack/react-router";
import { Grid3x3, Heart, User } from "lucide-react";

type Tab = {
  to: "/e/$eventId/gallery" | "/e/$eventId/feed" | "/e/$eventId/profile";
  label: string;
  Icon: typeof Grid3x3;
};

const TABS: Tab[] = [
  { to: "/e/$eventId/gallery", label: "My Photos", Icon: Grid3x3 },
  { to: "/e/$eventId/feed", label: "Moments", Icon: Heart },
  { to: "/e/$eventId/profile", label: "Profile", Icon: User },
];

export function BottomNav({ eventId }: { eventId: string }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border/60 bg-background/95 backdrop-blur"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      <ul className="mx-auto flex max-w-2xl items-stretch justify-around">
        {TABS.map(({ to, label, Icon }) => {
          const target = to.replace("$eventId", eventId);
          const active = pathname === target;
          return (
            <li key={to} className="flex-1">
              <Link
                to={to}
                params={{ eventId }}
                className={`flex flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] font-medium transition-colors ${
                  active ? "text-foreground" : "text-muted-foreground"
                }`}
                aria-current={active ? "page" : undefined}
              >
                <Icon
                  className="h-5 w-5"
                  strokeWidth={active ? 2.5 : 2}
                  fill={active && label === "Moments" ? "currentColor" : "none"}
                />
                <span>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}