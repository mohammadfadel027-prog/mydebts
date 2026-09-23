import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { SettingsProvider } from "@/components/SettingsProvider";
import { createSupabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createSupabaseServer();
  const { data } = await supabase.auth.getClaims(); // local JWT check, no network hop
  const claims = data?.claims;
  if (!claims?.sub) redirect("/login");

  const userId = claims.sub as string;
  const email = (claims.email as string | undefined) ?? null;

  // Fetched here rather than in the browser: one fewer round trip per page load.
  const { data: row } = await supabase
    .from("user_settings")
    .select("user_id,lbp_per_usd,telecom_rate,display_name,is_admin")
    .eq("user_id", userId)
    .maybeSingle();

  const initialSettings = row
    ? {
        user_id: row.user_id as string,
        lbp_per_usd: Number(row.lbp_per_usd),
        telecom_rate: Number(row.telecom_rate),
        display_name: (row.display_name as string | null) ?? null,
        is_admin: Boolean(row.is_admin),
      }
    : null;

  return (
    <SettingsProvider userId={userId} email={email} initialSettings={initialSettings}>
      <AppShell>{children}</AppShell>
    </SettingsProvider>
  );
}
