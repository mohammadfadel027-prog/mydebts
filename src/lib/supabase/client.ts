"use client";
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseKey, supabaseUrl } from "./env";

let client: SupabaseClient | undefined;

/** Singleton browser client. All queries are scoped by RLS to the signed-in user. */
export function getSupabase(): SupabaseClient {
  client ??= createBrowserClient(supabaseUrl(), supabaseKey());
  return client;
}
