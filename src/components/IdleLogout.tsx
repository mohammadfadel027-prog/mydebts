"use client";
import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CHECK_EVERY_MS, IDLE_STORAGE_KEY as STORAGE_KEY, idleState } from "@/lib/idle";
import { getSupabase } from "@/lib/supabase/client";
import { Button } from "./ui";

/** Real interaction only — a mouse drifting across the screen is not activity. */
const ACTIVITY_EVENTS = ["pointerdown", "keydown", "touchstart", "wheel", "scroll", "submit"] as const;

export function IdleLogout() {
  const router = useRouter();
  const lastActivity = useRef(Date.now());
  const signingOut = useRef(false);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  const readLastActivity = () => {
    try {
      const stored = Number(localStorage.getItem(STORAGE_KEY));
      return Number.isFinite(stored) ? Math.max(stored, lastActivity.current) : lastActivity.current;
    } catch {
      return lastActivity.current; // private mode / storage blocked
    }
  };

  const touch = useCallback(() => {
    const now = Date.now();
    lastActivity.current = now;
    setSecondsLeft(null);
    try {
      localStorage.setItem(STORAGE_KEY, String(now));
    } catch {
      /* storage unavailable — in-memory tracking still works */
    }
  }, []);

  const signOut = useCallback(async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    await getSupabase().auth.signOut();
    router.replace("/login?timeout=1");
    router.refresh();
  }, [router]);

  useEffect(() => {
    touch();

    const onActivity = () => touch();
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true, capture: true }));

    // Coming back to the tab (phone unlocked, window refocused) checks straight away
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    // Another tab reporting activity keeps this one alive
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        lastActivity.current = Math.max(lastActivity.current, Number(e.newValue) || 0);
        setSecondsLeft(null);
      }
    };
    window.addEventListener("storage", onStorage);

    function check() {
      const { action, secondsLeft } = idleState(Date.now() - readLastActivity());
      if (action === "sign-out") void signOut();
      else setSecondsLeft(secondsLeft);
    }

    const timer = window.setInterval(check, CHECK_EVERY_MS);
    return () => {
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity, { capture: true }));
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("storage", onStorage);
      window.clearInterval(timer);
    };
  }, [touch, signOut]);

  if (secondsLeft === null) return null;

  return (
    <div
      role="alertdialog"
      aria-live="assertive"
      className="fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 mx-auto w-[min(26rem,calc(100%-2rem))] rounded-2xl border border-amber-300 bg-amber-50 p-4 shadow-lg dark:border-amber-900 dark:bg-amber-950 lg:bottom-6"
    >
      <p className="flex items-center gap-2 text-sm font-medium text-ink">
        <LogOut className="size-4 text-amber-600" />
        Signing out in {secondsLeft}s
      </p>
      <p className="mt-1 text-xs text-muted">You have been inactive for a while. Anything unsaved will be lost.</p>
      <div className="mt-3 flex gap-2">
        <Button size="sm" onClick={touch}>
          Stay signed in
        </Button>
        <Button size="sm" variant="secondary" onClick={() => void signOut()}>
          Sign out now
        </Button>
      </div>
    </div>
  );
}
