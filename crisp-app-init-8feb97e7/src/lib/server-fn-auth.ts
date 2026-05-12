// Attaches the current Supabase access token to TanStack server function
// requests (paths starting with /_serverFn/). Server functions protected
// by `requireSupabaseAuth` need this header or they 401.
import { supabase } from "@/integrations/supabase/client";

let installed = false;

async function getAccessToken() {
  const { data: sessionData } = await supabase.auth.getSession();
  if (sessionData.session?.access_token) return sessionData.session.access_token;

  const { data: userData, error } = await supabase.auth.getUser();
  if (error || !userData.user) return null;

  const { data: refreshed } = await supabase.auth.getSession();
  return refreshed.session?.access_token ?? null;
}

export function installServerFnAuth() {
  if (installed || typeof window === "undefined") return;
  installed = true;

  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;

      if (url.includes("/_serverFn/")) {
        const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        if (!headers.has("authorization")) {
          const token = await getAccessToken();
          if (token) headers.set("authorization", `Bearer ${token}`);
        }
        return originalFetch(input, { ...init, headers });
      }
    } catch {
      // fall through to original fetch
    }
    return originalFetch(input, init);
  };
}

if (typeof window !== "undefined") {
  installServerFnAuth();
}
