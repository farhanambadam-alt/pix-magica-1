// Real studio auth backed by Lovable Cloud (Supabase).
// Listens to onAuthStateChange (set up BEFORE getSession, per Cloud rules).

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type StudioProfile = {
  id: string;
  email: string | null;
  fullName: string | null;
  avatarUrl: string | null;
  studioId: string | null;
  studioName: string | null;
  brandColor: string | null;
  tagline: string | null;
  logoUrl: string | null;
};

type Ctx = {
  user: User | null;
  session: Session | null;
  profile: StudioProfile | null;
  isAuthed: boolean;
  isLoading: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};

const StudioCtx = createContext<Ctx | null>(null);

async function loadProfile(userId: string): Promise<StudioProfile | null> {
  const { data: userData } = await supabase.auth.getUser();
  const authUser = userData.user;
  const [{ data: profile }, { data: studio }] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, email, full_name, avatar_url")
      .eq("id", userId)
      .maybeSingle(),
    supabase
      .from("studios")
      .select("id, name, brand_color, tagline, logo_url")
      .eq("owner_id", userId)
      .maybeSingle(),
  ]);

  // Fall back to auth user metadata if the profile row was never created by
  // the handle_new_user trigger. This prevents the studio session from being
  // stuck in a "not ready" state when only the studio row exists.
  if (!profile && authUser) {
    const meta = (authUser.user_metadata ?? {}) as { full_name?: string; name?: string; avatar_url?: string };
    const displayName = meta.full_name ?? meta.name ?? (authUser.email?.split("@")[0] ?? null);
    await supabase.from("profiles").upsert(
      { id: userId, email: authUser.email ?? null, full_name: displayName, avatar_url: meta.avatar_url ?? null },
      { onConflict: "id" },
    );
  }

  const resolvedProfile = profile ?? (authUser
    ? {
        id: authUser.id,
        email: authUser.email ?? null,
        full_name:
          (authUser.user_metadata as { full_name?: string; name?: string } | undefined)?.full_name ??
          (authUser.user_metadata as { name?: string } | undefined)?.name ??
          null,
        avatar_url: (authUser.user_metadata as { avatar_url?: string } | undefined)?.avatar_url ?? null,
      }
    : null);

  if (!resolvedProfile) return null;

  return {
    id: resolvedProfile.id,
    email: resolvedProfile.email,
    fullName: resolvedProfile.full_name,
    avatarUrl: resolvedProfile.avatar_url,
    studioId: studio?.id ?? null,
    studioName: studio?.name ?? null,
    brandColor: studio?.brand_color ?? null,
    tagline: (studio as { tagline?: string | null } | null)?.tagline ?? null,
    logoUrl: studio?.logo_url ?? null,
  };
}

export function StudioSessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<StudioProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const applySession = async (sess: Session | null) => {
      if (cancelled) return;
      setSession(sess);

      if (sess?.user) {
        setIsLoading(true);
        try {
          const nextProfile = await loadProfile(sess.user.id);
          if (!cancelled) setProfile(nextProfile);
        } catch {
          if (!cancelled) setProfile(null);
        } finally {
          if (!cancelled) setIsLoading(false);
        }
        return;
      }

      setProfile(null);
      setIsLoading(false);
    };

    // 1. Set up listener FIRST (per Lovable Cloud auth rules)
    const { data: sub } = supabase.auth.onAuthStateChange((_event, sess) => {
      setTimeout(() => {
        void applySession(sess);
      }, 0);
    });

    // 2. THEN check existing session
    supabase.auth.getSession().then(({ data: { session: sess } }) => {
      void applySession(sess);
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (session?.user) {
      const p = await loadProfile(session.user.id);
      setProfile(p);
    }
  }, [session]);

  const value = useMemo<Ctx>(
    () => ({
      user: session?.user ?? null,
      session,
      profile,
      isAuthed: !!session?.user,
      isLoading,
      signOut,
      refreshProfile,
    }),
    [session, profile, isLoading, signOut, refreshProfile],
  );

  return <StudioCtx.Provider value={value}>{children}</StudioCtx.Provider>;
}

export function useStudioSession() {
  const ctx = useContext(StudioCtx);
  if (!ctx) throw new Error("useStudioSession outside provider");
  return ctx;
}
