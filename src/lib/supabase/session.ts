import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { supabaseKey, supabaseUrl } from "./env";

const PUBLIC_PATHS = ["/login", "/auth"];

/** Refreshes the Supabase auth cookie on every request and guards private pages. */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl(), supabaseKey(), {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        toSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // getClaims() verifies the access token locally against the project's ES256
  // JWKS (cached in the runtime), so a normal request costs no Supabase call.
  // It still refreshes the session — and writes the new cookies — when expired.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims ?? null;

  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path.startsWith(p));
  // Only redirect real page navigations. A Server Action POST redirected to
  // /login comes back as an unparseable response ("An unexpected response was
  // received from the server"), so let those through and answer them properly.
  const isNavigation = request.method === "GET" || request.method === "HEAD";

  if (!user && !isPublic && isNavigation) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  if (user && path === "/login" && isNavigation) {
    const url = request.nextUrl.clone();
    url.pathname = "/debts";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return response;
}
