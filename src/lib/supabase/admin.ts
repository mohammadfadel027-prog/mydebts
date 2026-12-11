import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabaseUrl } from "./env";

/**
 * Service-role client — FULL database access, bypasses RLS.
 * Server-only: it must never be imported from a "use client" file, and the key
 * must never be prefixed with NEXT_PUBLIC_.
 */
export function createSupabaseAdmin(): SupabaseClient {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is not set. Add it to .env.local (and to your Vercel project) to use the admin panel.",
    );
  }
  return createClient(supabaseUrl(), key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export const adminConfigured = () => Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

/** The configured owner identity used by integrations such as the Telegram bot. */
export const supabaseOwnerId = () => process.env.SUPABASE_OWNER_USER_ID;
