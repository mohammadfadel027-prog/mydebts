"use client";
import clsx from "clsx";
import { X } from "lucide-react";
import {
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  forwardRef,
  useEffect,
  useRef,
} from "react";
import type { Currency } from "@/lib/types";
import { formatMoney } from "@/lib/finance";

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------
type Variant = "primary" | "secondary" | "ghost" | "danger" | "whatsapp";
const variants: Record<Variant, string> = {
  primary: "bg-gradient-to-b from-brand-500 to-brand-700 text-white shadow-md shadow-brand-950/20 hover:brightness-105 active:translate-y-px",
  secondary: "border border-line bg-surface text-ink shadow-sm shadow-slate-950/[0.02] hover:border-slate-300 hover:bg-subtle active:translate-y-px dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-slate-500 dark:hover:bg-slate-700",
  ghost: "text-muted hover:bg-subtle hover:text-ink active:bg-line/70 dark:hover:bg-slate-800",
  danger: "bg-gradient-to-b from-rose-500 to-rose-700 text-white shadow-md shadow-rose-950/20 hover:brightness-105 active:translate-y-px",
  whatsapp: "bg-[#25D366] text-white shadow-sm shadow-emerald-950/10 hover:bg-[#1ebe5b] active:translate-y-px",
};

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" | "icon"; loading?: boolean }
>(function Button({ variant = "primary", size = "md", loading, className, children, disabled, ...rest }, ref) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={clsx(
        "inline-flex items-center justify-center gap-2 rounded-xl font-medium transition duration-150 ease-out",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
        "disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none",
        size === "sm" && "h-9 px-3 text-xs",
        size === "md" && "h-10 px-4 text-sm",
        size === "icon" && "size-10 text-sm",
        variants[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" /> : null}
      {children}
    </button>
  );
});

// ---------------------------------------------------------------------------
// Form controls
// ---------------------------------------------------------------------------
const control =
  "w-full rounded-xl border border-line bg-surface px-3 text-sm text-ink shadow-sm shadow-slate-950/[0.02] placeholder:text-muted/70 " +
  "transition duration-150 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-600 dark:bg-slate-800/90";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={clsx(control, "h-11", className)} {...rest} />;
});

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={clsx(control, "h-11 pr-8", className)} {...rest}>
      {children}
    </select>
  );
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={clsx(control, "min-h-24 py-2.5", className)} {...rest} />;
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={clsx("flex flex-col gap-1.5", className)}>
      <span className="text-[13px] font-medium text-ink/80">{label}</span>
      {children}
      {hint ? <span className="text-xs leading-relaxed text-muted">{hint}</span> : null}
    </label>
  );
}

/** Two-option pill switch, e.g. USD | LBP or Owed to me | I owe. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; activeClass?: string }[];
  className?: string;
}) {
  return (
    <div role="radiogroup" className={clsx("inline-flex rounded-xl border border-line/80 bg-subtle p-1", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={clsx(
            "min-h-8 flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition duration-150",
            value === o.value ? clsx("bg-surface shadow-sm shadow-slate-950/[0.06]", o.activeClass ?? "text-ink") : "text-muted hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function CurrencySwitch({ value, onChange }: { value: Currency; onChange: (c: Currency) => void }) {
  return (
    <Segmented
      value={value}
      onChange={onChange}
      options={[
        { value: "USD", label: "$ USD" },
        { value: "LBP", label: "LBP" },
      ]}
    />
  );
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------
export function Card({ className, children, ...rest }: { className?: string; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={clsx("rounded-2xl border border-line/90 bg-surface shadow-[0_2px_8px_rgba(15,23,42,0.035)] dark:border-slate-700/90 dark:bg-gradient-to-br dark:from-slate-800 dark:to-slate-900 dark:shadow-[0_10px_30px_rgba(0,0,0,0.18)]", className)} {...rest}>
      {children}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 sm:mb-7">
      <div>
        <h1 className="text-[25px] font-semibold tracking-[-0.035em] text-ink sm:text-[28px]">{title}</h1>
        {subtitle ? <p className="mt-1.5 text-sm leading-relaxed text-muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function StatCard({
  label,
  children,
  tone = "neutral",
  icon,
}: {
  label: string;
  children: ReactNode;
  tone?: "neutral" | "positive" | "negative" | "brand";
  icon?: ReactNode;
}) {
  return (
    <Card
      className={clsx(
        "p-4 sm:p-5",
        tone === "positive" && "border-emerald-200/80 bg-emerald-50/60 dark:border-emerald-800 dark:from-emerald-950/80 dark:to-slate-900",
        tone === "negative" && "border-rose-200/80 bg-rose-50/60 dark:border-rose-900 dark:from-rose-950/70 dark:to-slate-900",
        tone === "brand" && "border-brand-600 bg-gradient-to-br from-brand-600 to-brand-700 text-white shadow-md shadow-brand-950/20",
      )}
    >
      <div className={clsx("flex items-center gap-2 text-xs font-medium uppercase tracking-wide", tone === "brand" ? "text-white/80" : "text-muted")}>
        {icon}
        {label}
      </div>
      <div className="mt-2">{children}</div>
    </Card>
  );
}

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={clsx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", className)}>
      {children}
    </span>
  );
}

export function EmptyState({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-16 text-center">
      {icon ? <div className="mb-1 rounded-2xl border border-line bg-subtle p-3.5 text-muted">{icon}</div> : null}
      <p className="font-semibold text-ink">{title}</p>
      {children ? <div className="max-w-sm text-sm text-muted">{children}</div> : null}
    </div>
  );
}

/** Colour-coded money: green when owed to me, red when I owe. */
export function Money({
  amount,
  currency,
  signed,
  toned,
  className,
}: {
  amount: number;
  currency: Currency;
  signed?: boolean;
  toned?: boolean;
  className?: string;
}) {
  return (
    <span
      className={clsx(
        "tabular-nums",
        toned && amount > 0 && "text-emerald-600 dark:text-emerald-400",
        toned && amount < 0 && "text-rose-600 dark:text-rose-400",
        toned && amount === 0 && "text-muted",
        className,
      )}
    >
      {formatMoney(amount, currency, { signed })}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Modal (native <dialog>: focus trap, Esc and backdrop for free)
// ---------------------------------------------------------------------------
export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={clsx(
        "m-auto w-[calc(100%-2rem)] rounded-2xl border border-line bg-surface p-0 text-ink shadow-2xl backdrop:bg-slate-950/50 backdrop:backdrop-blur-sm",
        wide ? "max-w-4xl" : "max-w-lg",
      )}
    >
      {open ? (
        <>
          <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <h2 className="font-semibold">{title}</h2>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
              <X className="size-4" />
            </Button>
          </div>
          <div className="max-h-[80vh] overflow-y-auto p-5">{children}</div>
        </>
      ) : null}
    </dialog>
  );
}

export function ErrorNote({ error }: { error: string | null | undefined }) {
  if (!error) return null;
  return <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{error}</p>;
}

export function Spinner() {
  return (
    <div className="flex justify-center py-16">
      <span className="size-6 animate-spin rounded-full border-2 border-brand-600 border-r-transparent" />
    </div>
  );
}
