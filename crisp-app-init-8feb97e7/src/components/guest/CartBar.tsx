import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useGuestSession } from "@/lib/guest-session";

export function CartBar({ eventId }: { eventId: string }) {
  const navigate = useNavigate();
  const { cart, purchases, event, photos, isUnlocked } = useGuestSession();

  if (purchases.all) return null;
  if (cart.length === 0) return null;
  if (!event) return null;
  // If every item in the cart is already unlocked (e.g. free event), skip checkout UI.
  if (cart.every((id) => isUnlocked(id))) return null;

  const single = event.pricing?.single ?? 49;
  const allValue = event.pricing?.all ?? 999;
  const subtotal = cart.length * single;
  const showBundleNudge = cart.length >= 5 && cart.length < photos.length;

  return (
    <div
      className="fixed inset-x-0 z-30 px-3 pt-2"
      style={{ bottom: `calc(4rem + env(safe-area-inset-bottom, 0px))` }}
    >
      <div className="mx-auto max-w-2xl animate-fade-up">
        {showBundleNudge && (
          <div className="mb-2 flex items-center gap-2 rounded-2xl bg-gradient-warm px-4 py-2 text-xs font-medium text-ink shadow-elevated">
            <Sparkles className="h-3.5 w-3.5" />
            Save ₹{Math.max(0, subtotal - allValue)} — unlock all {photos.length} photos for ₹
            {allValue}
          </div>
        )}
        <div className="flex items-center justify-between gap-3 rounded-full border border-border bg-card/95 px-4 py-2.5 shadow-elevated backdrop-blur">
          <div>
            <div className="text-sm font-semibold">
              {cart.length} {cart.length === 1 ? "photo" : "photos"} selected
            </div>
            <div className="text-xs text-muted-foreground">Subtotal ₹{subtotal}</div>
          </div>
          <Button
            onClick={() => navigate({ to: "/e/$eventId/checkout", params: { eventId } })}
            className="rounded-full bg-foreground text-background hover:bg-foreground/90"
          >
            Checkout <ArrowRight className="ml-1 h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
