"use server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";

export interface AdminUserRow {
  id: string;
  email: string;
  createdAt: string;
  lastSignInAt: string | null;
  suspended: boolean;
  emailConfirmed: boolean;
  isAdmin: boolean;
  isSelf: boolean;
}

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

const SUSPEND_DURATION = "876000h"; // ~100 years, i.e. until you lift it
const MIN_PASSWORD = 8;

/** Every action re-checks the caller server-side; never trust the client. */
async function requireAdmin() {
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in.");

  const { data, error } = await supabase.from("user_settings").select("is_admin").eq("user_id", user.id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.is_admin) throw new Error("You are not an administrator.");
  return user;
}

function fail(e: unknown): { ok: false; error: string } {
  return { ok: false, error: e instanceof Error ? e.message : String(e) };
}

export async function listUsers(): Promise<ActionResult<AdminUserRow[]>> {
  try {
    const me = await requireAdmin();
    const admin = createSupabaseAdmin();
    const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
    if (error) throw new Error(error.message);

    const ids = data.users.map((u) => u.id);
    const { data: settings } = await admin.from("user_settings").select("user_id,is_admin").in("user_id", ids);
    const adminIds = new Set((settings ?? []).filter((s) => s.is_admin).map((s) => s.user_id));

    const rows: AdminUserRow[] = data.users.map((u) => {
      const bannedUntil = (u as unknown as { banned_until?: string | null }).banned_until ?? null;
      return {
        id: u.id,
        email: u.email ?? "(no email)",
        createdAt: u.created_at,
        lastSignInAt: u.last_sign_in_at ?? null,
        suspended: Boolean(bannedUntil && new Date(bannedUntil) > new Date()),
        emailConfirmed: Boolean(u.email_confirmed_at),
        isAdmin: adminIds.has(u.id),
        isSelf: u.id === me.id,
      };
    });
    rows.sort((a, b) => Number(b.isSelf) - Number(a.isSelf) || a.email.localeCompare(b.email));
    return { ok: true, data: rows };
  } catch (e) {
    return fail(e);
  }
}

export async function createUser(email: string, password: string): Promise<ActionResult> {
  try {
    await requireAdmin();
    if (!email.trim()) throw new Error("Email is required.");
    if (password.length < MIN_PASSWORD) throw new Error(`Password must be at least ${MIN_PASSWORD} characters.`);
    const admin = createSupabaseAdmin();
    const { error } = await admin.auth.admin.createUser({
      email: email.trim().toLowerCase(),
      password,
      email_confirm: true, // you created it deliberately, so no confirmation email is needed
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setUserPassword(userId: string, password: string): Promise<ActionResult> {
  try {
    await requireAdmin();
    if (password.length < MIN_PASSWORD) throw new Error(`Password must be at least ${MIN_PASSWORD} characters.`);
    const admin = createSupabaseAdmin();
    const { error } = await admin.auth.admin.updateUserById(userId, { password });
    if (error) throw new Error(error.message);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setUserSuspended(userId: string, suspended: boolean): Promise<ActionResult> {
  try {
    const me = await requireAdmin();
    if (userId === me.id) throw new Error("You cannot suspend your own account.");
    const admin = createSupabaseAdmin();
    const { error } = await admin.auth.admin.updateUserById(userId, {
      ban_duration: suspended ? SUSPEND_DURATION : "none",
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setUserAdmin(userId: string, isAdmin: boolean): Promise<ActionResult> {
  try {
    const me = await requireAdmin();
    if (userId === me.id) throw new Error("You cannot change your own admin rights.");
    const admin = createSupabaseAdmin();
    const { error } = await admin.from("user_settings").upsert({ user_id: userId, is_admin: isAdmin });
    if (error) throw new Error(error.message);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
