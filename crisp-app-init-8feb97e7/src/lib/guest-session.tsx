// Guest session context. Backend-driven (httpOnly device cookie).
// Cart is local-only (UI state). Purchases & matches live server-side.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getCurrentGuest,
  getGuestGallery,
  getPublicEvent,
} from "@/backend/guest.functions";

export type GuestEvent = Awaited<ReturnType<typeof getPublicEvent>>["event"];
export type GuestStudio = Awaited<ReturnType<typeof getPublicEvent>>["studio"];
export type GuestPhoto = {
  id: string;
  url: string;
  thumbUrl: string;
  ratio: number;
  width: number | null;
  height: number | null;
  similarity: number;
};

const CART_KEY = (eventId: string) => `pixmagic.cart.${eventId}`;

type Ctx = {
  eventId: string;
  event: GuestEvent | null;
  studio: GuestStudio | null;
  totalPhotos: number;
  hasScanned: boolean;
  sessionId: string | null;
  identityId: string | null;
  identityStoredName: string | null;
  identityOwnerSessionId: string | null;
  displayName: string | null;
  loading: boolean;
  galleryLoading: boolean;
  photos: GuestPhoto[];
  purchases: { all: boolean; photoIds: string[] };
  cart: string[];
  toggleCart: (id: string) => void;
  clearCart: () => void;
  setCartIds: (ids: string[]) => void;
  isInCart: (id: string) => boolean;
  isUnlocked: (id: string) => boolean;
  refresh: () => Promise<void>;
};

const GuestSessionContext = createContext<Ctx | null>(null);

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function GuestSessionProvider({
  eventId,
  children,
}: {
  eventId: string;
  children: ReactNode;
}) {
  const qc = useQueryClient();
  const [cart, setCart] = useState<string[]>([]);
  const [sessionScope, setSessionScope] = useState("fresh");

  useEffect(() => {
    if (typeof window === "undefined") return;
    setCart(safeParse<string[]>(localStorage.getItem(CART_KEY(eventId)), []));
  }, [eventId]);

  const eventQ = useQuery({
    queryKey: ["public-event", eventId],
    queryFn: () => getPublicEvent({ data: { eventId } }),
    retry: 0,
  });
  const sessionQ = useQuery({
    queryKey: ["guest-session", eventId, sessionScope],
    queryFn: () => getCurrentGuest({ data: { eventId } }),
    staleTime: 0,
  });
  const sessionId = sessionQ.data?.session?.id ?? null;
  const identityId = sessionQ.data?.session?.identityId ?? null;
  const identityScope = identityId ?? sessionId ?? "anonymous";
  const galleryScope = sessionId ?? "anon";
  const galleryQ = useQuery({
    queryKey: ["guest-gallery", eventId, galleryScope, identityScope],
    queryFn: () => getGuestGallery({ data: { eventId } }),
    enabled: !!sessionQ.data?.session?.hasScanned,
  });

  useEffect(() => {
    if (sessionId && sessionScope !== sessionId) setSessionScope(sessionId);
    if (!sessionQ.isFetching && !sessionId && sessionScope !== "fresh") {
      setSessionScope("fresh");
    }
  }, [sessionId, sessionQ.isFetching, sessionScope]);

  const toggleCart = useCallback(
    (id: string) => {
      setCart((prev) => {
        const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
        if (typeof window !== "undefined") {
          localStorage.setItem(CART_KEY(eventId), JSON.stringify(next));
        }
        return next;
      });
    },
    [eventId],
  );
  const clearCart = useCallback(() => {
    setCart([]);
    if (typeof window !== "undefined") localStorage.removeItem(CART_KEY(eventId));
  }, [eventId]);
  const setCartIds = useCallback(
    (ids: string[]) => {
      setCart(ids);
      if (typeof window !== "undefined") {
        localStorage.setItem(CART_KEY(eventId), JSON.stringify(ids));
      }
    },
    [eventId],
  );

  const blockStaleIdentityData = sessionQ.isFetching || galleryQ.isFetching;
  const purchases = blockStaleIdentityData
    ? { all: false, photoIds: [] }
    : galleryQ.data?.purchases ?? { all: false, photoIds: [] };
  const photos = blockStaleIdentityData ? [] : ((galleryQ.data?.photos ?? []) as GuestPhoto[]);

  const eventData = eventQ.data?.event ?? null;
  const isFreeEvent =
    !!eventData &&
    (eventData.monetizationMode === "free" ||
      (eventData.pricing?.all === 0 &&
        eventData.pricing?.single === 0 &&
        eventData.pricing?.bundle === 0));

  const isInCart = useCallback((id: string) => cart.includes(id), [cart]);
  const isUnlocked = useCallback(
    (id: string) => isFreeEvent || purchases.all || purchases.photoIds.includes(id),
    [purchases, isFreeEvent],
  );

  const refresh = useCallback(async () => {
    const guest = await qc.fetchQuery({
      queryKey: ["guest-session", eventId, "fresh"],
      queryFn: () => getCurrentGuest({ data: { eventId } }),
      staleTime: 0,
    });
    const freshSessionId = guest.session?.id ?? "anonymous";
    const freshIdentityScope = guest.session?.identityId ?? guest.session?.id ?? "anonymous";
    setSessionScope(freshSessionId);
    if (guest.session?.hasScanned) {
      await qc.fetchQuery({
        queryKey: ["guest-gallery", eventId, freshSessionId, freshIdentityScope],
        queryFn: () => getGuestGallery({ data: { eventId } }),
        staleTime: 0,
      });
    }
  }, [qc, eventId]);

  const value = useMemo<Ctx>(
    () => ({
      eventId,
      event: eventQ.data?.event ?? null,
      studio: eventQ.data?.studio ?? null,
      totalPhotos: eventQ.data?.photoCount ?? 0,
      hasScanned: !!sessionQ.data?.session?.hasScanned,
      sessionId,
      identityId,
      identityStoredName: sessionQ.data?.session?.identityStoredName ?? null,
      identityOwnerSessionId: sessionQ.data?.session?.identityOwnerSessionId ?? null,
      displayName: sessionQ.data?.session?.displayName ?? null,
      loading: eventQ.isLoading || sessionQ.isLoading || sessionQ.isFetching,
      galleryLoading: galleryQ.isLoading || galleryQ.isFetching || sessionQ.isFetching,
      photos,
      purchases,
      cart,
      toggleCart,
      clearCart,
      setCartIds,
      isInCart,
      isUnlocked,
      refresh,
    }),
    [
      eventId,
      eventQ.data,
      eventQ.isLoading,
      sessionQ.data,
      sessionQ.isLoading,
      sessionQ.isFetching,
      sessionId,
      identityId,
      galleryQ.isLoading,
      galleryQ.isFetching,
      photos,
      purchases,
      cart,
      toggleCart,
      clearCart,
      setCartIds,
      isInCart,
      isUnlocked,
      refresh,
    ],
  );

  return (
    <GuestSessionContext.Provider value={value}>{children}</GuestSessionContext.Provider>
  );
}

export function useGuestSession(): Ctx {
  const ctx = useContext(GuestSessionContext);
  if (!ctx) throw new Error("useGuestSession must be used inside GuestSessionProvider");
  return ctx;
}
