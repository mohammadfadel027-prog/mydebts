"use client";
import clsx from "clsx";
import { FolderLock, HandCoins, ListTodo, LogOut, NotebookPen, Receipt, Settings, Smartphone, Users, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { IdleLogout } from "./IdleLogout";
import { useSettings } from "./SettingsProvider";

const NAV = [
  { href: "/debts", label: "Debts", icon: HandCoins },
  { href: "/expenses", label: "Expenses", icon: Receipt },
  { href: "/jarde", label: "Jarde", icon: Wallet },
  { href: "/credits", label: "Credits", icon: Smartphone },
  { href: "/touch", label: "Touch POS", icon: Smartphone },
  { href: "/todos", label: "To-Do", icon: ListTodo },
  { href: "/notes", label: "Notes", icon: NotebookPen },
  { href: "/vault", label: "Vault", icon: FolderLock },
  { href: "/settings", label: "Settings", icon: Settings },
];

const ADMIN_NAV = { href: "/admin", label: "Users", icon: Users };

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { email, settings } = useSettings();

  async function signOut() {
    await getSupabase().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="min-h-dvh bg-canvas">
      {/* Signs you out after 12 minutes without a tap, click or keypress */}
      <IdleLogout />

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line/90 bg-surface/95 shadow-[4px_0_24px_rgba(15,23,42,0.025)] backdrop-blur lg:flex">
        <div className="flex h-[72px] items-center gap-3 border-b border-line/70 px-5">
          <div className="grid size-10 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-sm shadow-brand-950/15">
            <HandCoins className="size-5" />
          </div>
          <div>
            <p className="text-[15px] font-semibold leading-tight tracking-tight text-ink">MyDebts</p>
            <p className="mt-0.5 text-[11px] text-muted">Finance · Lebanon</p>
          </div>
        </div>
        <nav className="flex-1 space-y-1 px-3 py-5">
          {(settings.is_admin ? [...NAV, ADMIN_NAV] : NAV).map(({ href, label, icon: Icon }) => {
            const active = pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={clsx(
                  "flex min-h-10 items-center gap-3 rounded-xl border-l-2 px-3 text-sm font-medium transition duration-150",
                  active ? "border-brand-600 bg-brand-50/80 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300" : "border-transparent text-muted hover:bg-subtle hover:text-ink",
                )}
              >
                <Icon className="size-4.5" />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-line/80 p-4">
          <div className="mb-3 rounded-xl border border-line/80 bg-subtle/70 px-3.5 py-3 text-xs">
            <p className="text-muted">Market rate</p>
            <p className="font-semibold tabular-nums text-ink">{settings.lbp_per_usd.toLocaleString("en-US")} LBP/$</p>
          </div>
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="truncate text-xs text-muted" title={email ?? ""}>
              {settings.display_name || email}
            </span>
            <button onClick={signOut} className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink" aria-label="Sign out">
              <LogOut className="size-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line/90 bg-surface/95 px-4 shadow-[0_2px_12px_rgba(15,23,42,0.035)] backdrop-blur-xl lg:hidden">
        <div className="flex items-center gap-2">
          <div className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-sm shadow-brand-950/20">
            <HandCoins className="size-4" />
          </div>
          <span className="text-xs tabular-nums text-muted">{settings.lbp_per_usd.toLocaleString("en-US")} LBP/$</span>
        </div>
        <div className="flex items-center gap-1">
          {settings.is_admin ? (
            <Link href="/admin" className="rounded-md p-2 text-muted hover:bg-subtle" aria-label="Users">
              <Users className="size-4" />
            </Link>
          ) : null}
          <Link href="/settings" className="rounded-md p-2 text-muted hover:bg-subtle" aria-label="Settings">
            <Settings className="size-4" />
          </Link>
          <button onClick={signOut} className="rounded-md p-2 text-muted hover:bg-subtle" aria-label="Sign out">
            <LogOut className="size-4" />
          </button>
        </div>
      </header>

      <main className="pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-10 lg:pl-64">
        <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8 lg:pt-9">{children}</div>
      </main>

      {/* Mobile bottom nav (Settings lives in the top bar) */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-8 border-t border-line/90 bg-surface/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_24px_rgba(15,23,42,0.06)] backdrop-blur-xl dark:border-slate-700 dark:bg-slate-900/95 lg:hidden">
        {NAV.filter((n) => n.href !== "/settings").map(({ href, label, icon: Icon }) => {
          const active = pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={clsx("flex min-w-0 flex-col items-center justify-center gap-1 px-0.5 py-2.5 text-[10px] font-medium leading-none", active ? "text-brand-700 dark:text-brand-300" : "text-muted")}
            >
              <Icon className="size-5" />
              {label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
