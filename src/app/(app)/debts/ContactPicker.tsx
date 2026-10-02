"use client";
import clsx from "clsx";
import { Check, ChevronDown, Search, UserPlus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui";
import type { Contact } from "@/lib/types";

export const NEW_CONTACT = "__new__";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

/**
 * Type-to-search person field: filters as you type, arrow keys + Enter to pick,
 * and offers "add as new person" when nothing matches.
 */
export function ContactPicker({
  contacts,
  value,
  onChange,
  onPickNew,
  autoFocus,
}: {
  contacts: Contact[];
  /** A contact id, NEW_CONTACT, or "" when nothing is chosen yet. */
  value: string;
  onChange: (id: string) => void;
  /** Called with the typed text when "add as new person" is chosen. */
  onPickNew: (typedName: string) => void;
  autoFocus?: boolean;
}) {
  const selected = contacts.find((c) => c.id === value) ?? null;
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? contacts.filter((c) => c.name.toLowerCase().includes(q) || (c.phone ?? "").replace(/\s/g, "").includes(q))
      : contacts;
    // names starting with the query first, then the rest
    return [...list]
      .sort((a, b) => {
        if (!q) return a.name.localeCompare(b.name);
        const aStarts = a.name.toLowerCase().startsWith(q) ? 0 : 1;
        const bStarts = b.name.toLowerCase().startsWith(q) ? 0 : 1;
        return aStarts - bStarts || a.name.localeCompare(b.name);
      })
      .slice(0, 50);
  }, [contacts, query]);

  const typed = query.trim();
  const exactExists = contacts.some((c) => c.name.toLowerCase() === typed.toLowerCase());
  const showCreate = typed.length > 0 && !exactExists;
  const rowCount = matches.length + (showCreate ? 1 : 0);

  useEffect(() => setHighlight(0), [query]);

  // close when clicking elsewhere
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function pick(index: number) {
    if (showCreate && index === matches.length) {
      onPickNew(typed);
      setOpen(false);
      return;
    }
    const c = matches[index];
    if (!c) return;
    onChange(c.id);
    setQuery("");
    setOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) setOpen(true);
      setHighlight((h) => (rowCount ? (h + (e.key === "ArrowDown" ? 1 : rowCount - 1)) % rowCount : 0));
    } else if (e.key === "Enter" && open) {
      e.preventDefault(); // don't submit the form while choosing
      pick(highlight);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
    }
  }

  // Already chosen: show the person, with a button to change
  if (selected && !open) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-subtle text-xs font-semibold text-muted">
          {initials(selected.name)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-ink">{selected.name}</span>
          {selected.phone ? <span className="block truncate text-xs text-muted">{selected.phone}</span> : null}
        </span>
        <button
          type="button"
          onClick={() => {
            onChange("");
            setQuery("");
            setOpen(true);
            requestAnimationFrame(() => inputRef.current?.focus());
          }}
          className="rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink"
          aria-label="Choose a different person"
          title="Change"
        >
          <X className="size-4" />
        </button>
      </div>
    );
  }

  return (
    <div ref={boxRef} className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
      <Input
        ref={inputRef}
        autoFocus={autoFocus}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        placeholder={contacts.length ? "Search name or number…" : "Type the person's name…"}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        className="pl-9 pr-9"
      />
      <ChevronDown
        className={clsx("pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted transition", open && "rotate-180")}
      />

      {open ? (
        <ul
          role="listbox"
          className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface py-1 shadow-xl"
        >
          {matches.map((c, i) => (
            <li key={c.id}>
              <button
                type="button"
                role="option"
                aria-selected={i === highlight}
                onMouseEnter={() => setHighlight(i)}
                onClick={() => pick(i)}
                className={clsx(
                  "flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm",
                  i === highlight ? "bg-brand-50 dark:bg-brand-950/50" : "hover:bg-subtle",
                )}
              >
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-subtle text-[11px] font-semibold text-muted">
                  {initials(c.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-ink">{c.name}</span>
                  {c.phone ? <span className="block truncate text-xs text-muted">{c.phone}</span> : null}
                </span>
                {value === c.id ? <Check className="size-4 text-brand-600" /> : null}
              </button>
            </li>
          ))}

          {showCreate ? (
            <li>
              <button
                type="button"
                role="option"
                aria-selected={highlight === matches.length}
                onMouseEnter={() => setHighlight(matches.length)}
                onClick={() => pick(matches.length)}
                className={clsx(
                  "flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm",
                  highlight === matches.length ? "bg-brand-50 dark:bg-brand-950/50" : "hover:bg-subtle",
                )}
              >
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-100 text-brand-700 dark:bg-brand-900 dark:text-brand-200">
                  <UserPlus className="size-3.5" />
                </span>
                <span className="min-w-0 flex-1 truncate text-ink">
                  Add <span className="font-semibold">{typed}</span> as a new person
                </span>
              </button>
            </li>
          ) : null}

          {!rowCount ? <li className="px-3 py-3 text-center text-sm text-muted">No contacts yet — type a name to add one.</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
