import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CreditCard, Smartphone, Sparkles, Lock } from "lucide-react";
import { BrandedShell } from "@/components/guest/BrandedShell";
import { Button } from "@/components/ui/button";
import { useGuestSession } from "@/lib/guest-session";
import { recordMockPurchase } from "@/backend/studio.functions";
import { toast } from "sonner";

export const Route = createFileRoute("/e/$eventId/checkout")({
  head: () => ({
    meta: [
      { title: "Checkout — Pixmagic" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: CheckoutPage,
});

type Plan = "single" | "all";

function CheckoutPage() {
  const { eventId } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { cart, clearCart, event, photos, sessionId, identityId } = useGuestSession();
  const identityScope = identityId ?? sessionId ?? "anonymous";

  const single = event?.pricing?.single ?? 49;
  const allValue = event?.pricing?.all ?? 999;

  const cartTotal = cart.length * single;
  const recommended: Plan =
    cart.length === 0 || cartTotal >= allValue ? "all" : "single";

  const [plan, setPlan] = useState<Plan>(recommended);
  const [method, setMethod] = useState<"upi" | "card">("upi");

  const total = plan === "all" ? allValue : cartTotal;

  const payMut = useMutation({
    mutationFn: () =>
      recordMockPurchase({
        data: {
          eventId,
          plan,
          photoIds: plan === "all" ? [] : cart,
          amountInr: total,
        },
      }),
    onSuccess: () => {
      clearCart();
      qc.invalidateQueries({ queryKey: ["guest-gallery", eventId, identityScope] });
      navigate({ to: "/e/$eventId/unlocked", params: { eventId }, replace: true });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <BrandedShell eventId={eventId} back={{ to: "/e/$eventId/gallery", label: "Gallery" }}>
      <div className="pt-4 animate-fade-up">
        <h1 className="font-display text-2xl font-semibold tracking-tight">Checkout</h1>
        <p className="mt-1 text-xs text-muted-foreground">{event?.name ?? "Event"}</p>

        <div className="mt-5 space-y-2">
          {cart.length > 0 && (
            <button
              onClick={() => setPlan("single")}
              className={`flex w-full items-center justify-between rounded-2xl border bg-card p-4 text-left transition ${
                plan === "single"
                  ? "border-saffron ring-2 ring-saffron/30"
                  : "border-border"
              }`}
            >
              <div>
                <div className="text-sm font-semibold">
                  {cart.length} selected {cart.length === 1 ? "photo" : "photos"}
                </div>
                <div className="text-xs text-muted-foreground">
                  HD download, watermark-free
                </div>
              </div>
              <div className="text-base font-semibold">₹{cartTotal}</div>
            </button>
          )}
          <button
            onClick={() => setPlan("all")}
            className={`relative flex w-full items-center justify-between overflow-hidden rounded-2xl border p-4 text-left transition ${
              plan === "all"
                ? "border-saffron bg-saffron-soft/60 ring-2 ring-saffron/30"
                : "border-border bg-card"
            }`}
          >
            <div className="absolute right-4 top-3">
              <span className="rounded-full bg-gradient-warm px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-ink">
                Best value
              </span>
            </div>
            <div>
              <div className="flex items-center gap-1.5 text-sm font-semibold">
                <Sparkles className="h-3.5 w-3.5 text-saffron" />
                Unlock entire gallery
              </div>
              <div className="text-xs text-muted-foreground">
                All {photos.length} photos · originals forever
              </div>
            </div>
            <div className="mr-16 text-base font-semibold">₹{allValue}</div>
          </button>
        </div>

        <div className="mt-6">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Payment method
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              onClick={() => setMethod("upi")}
              className={`flex items-center gap-2 rounded-2xl border bg-card px-4 py-3 text-sm font-medium transition ${
                method === "upi" ? "border-foreground" : "border-border"
              }`}
            >
              <Smartphone className="h-4 w-4" /> UPI
            </button>
            <button
              onClick={() => setMethod("card")}
              className={`flex items-center gap-2 rounded-2xl border bg-card px-4 py-3 text-sm font-medium transition ${
                method === "card" ? "border-foreground" : "border-border"
              }`}
            >
              <CreditCard className="h-4 w-4" /> Card
            </button>
          </div>

          <div className="mt-3 rounded-2xl border border-border bg-card p-4 text-xs text-muted-foreground">
            {method === "upi" ? (
              <>You'll get a payment request on any UPI app — GPay, PhonePe, Paytm.</>
            ) : (
              <>Visa, Mastercard, RuPay, Amex accepted. Securely processed.</>
            )}
          </div>
        </div>

        <div className="mt-6 rounded-2xl border border-border bg-card p-4">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Total</span>
            <span className="text-2xl font-semibold">₹{total}</span>
          </div>
          <Button
            onClick={() => payMut.mutate()}
            disabled={payMut.isPending || total === 0}
            size="lg"
            className="mt-4 h-14 w-full rounded-full bg-foreground text-background hover:bg-foreground/90"
          >
            {payMut.isPending ? "Processing…" : `Pay ₹${total}`}
          </Button>
          <div className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
            <Lock className="h-3 w-3" />
            Secure checkout · Your photos unlock instantly
          </div>
        </div>
      </div>
    </BrandedShell>
  );
}
