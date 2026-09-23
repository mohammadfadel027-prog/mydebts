"use client";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { DEFAULT_LBP_PER_USD, DEFAULT_TELECOM_RATE } from "@/lib/finance";
import { getSupabase } from "@/lib/supabase/client";
import type { UserSettings } from "@/lib/types";

interface Ctx {
  userId: string;
  email: string | null;
  settings: UserSettings;
  updateSettings: (patch: Partial<Pick<UserSettings, "lbp_per_usd" | "telecom_rate" | "display_name">>) => Promise<string | null>;
}

const SettingsContext = createContext<Ctx | null>(null);

export function SettingsProvider({
  userId,
  email,
  initialSettings,
  children,
}: {
  userId: string;
  email: string | null;
  /** Rendered on the server, so the first paint already has the real values. */
  initialSettings?: UserSettings | null;
  children: ReactNode;
}) {
  const [settings, setSettings] = useState<UserSettings>(
    initialSettings ?? {
      user_id: userId,
      lbp_per_usd: DEFAULT_LBP_PER_USD,
      telecom_rate: DEFAULT_TELECOM_RATE,
      display_name: null,
      is_admin: false,
    },
  );

  useEffect(() => {
    if (initialSettings) return; // already have it from the server
    const sb = getSupabase();
    sb.from("user_settings")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle()
      .then(async ({ data }) => {
        if (data) {
          setSettings({
            ...data,
            lbp_per_usd: Number(data.lbp_per_usd),
            telecom_rate: Number(data.telecom_rate),
            is_admin: Boolean(data.is_admin),
          });
        } else {
          // user created before the signup trigger existed
          await sb.from("user_settings").insert({ user_id: userId });
        }
      });
  }, [userId, initialSettings]);

  const updateSettings = useCallback<Ctx["updateSettings"]>(
    async (patch) => {
      const { error } = await getSupabase().from("user_settings").upsert({ user_id: userId, ...patch });
      if (!error) setSettings((s) => ({ ...s, ...patch }));
      return error?.message ?? null;
    },
    [userId],
  );

  const value = useMemo(() => ({ userId, email, settings, updateSettings }), [userId, email, settings, updateSettings]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used inside <SettingsProvider>");
  return ctx;
}
