import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/session";

// Next.js 16 "proxy" (formerly middleware): refresh Supabase session + auth guard.
export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // Skip Next internals and any static file in /public (anything with an extension)
  matcher: ["/((?!_next/static|_next/image|.*\\.[\\w]+$).*)"],
};
