import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { adminConfigured } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { AdminView } from "./AdminView";

export const metadata: Metadata = { title: "Users" };

export default async function AdminPage() {
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data } = await supabase.from("user_settings").select("is_admin").eq("user_id", user.id).maybeSingle();
  if (!data?.is_admin) redirect("/debts"); // not an admin — nothing to see here

  return <AdminView serviceKeyMissing={!adminConfigured()} />;
}
