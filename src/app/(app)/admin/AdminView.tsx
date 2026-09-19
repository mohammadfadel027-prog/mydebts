"use client";
import clsx from "clsx";
import { Check, Copy, KeyRound, RefreshCw, ShieldCheck, UserPlus, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Badge, Button, Card, EmptyState, ErrorNote, Field, Input, Modal, PageHeader, Spinner } from "@/components/ui";
import { type AdminUserRow, createUser, listUsers, setUserAdmin, setUserPassword, setUserSuspended } from "./actions";

/** Readable but strong temporary password: word-word + 4 digits + symbol. */
function generatePassword() {
  const words = ["Beirut", "Cedar", "Jounieh", "Saida", "Batroun", "Zahle", "Tripoli", "Byblos", "Tyre", "Aley"];
  const rand = () => crypto.getRandomValues(new Uint32Array(1))[0];
  const pick = (arr: string[]) => arr[Math.floor((rand() / 2 ** 32) * arr.length)];
  const digits = String(rand() % 10000).padStart(4, "0");
  return `${pick(words)}-${pick(words).toLowerCase()}${digits}!`;
}

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "never";

export function AdminView({ serviceKeyMissing }: { serviceKeyMissing: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState<AdminUserRow[] | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [resetFor, setResetFor] = useState<AdminUserRow | null>(null);
  const [reveal, setReveal] = useState<{ email: string; password: string; label: string } | null>(null);

  const reload = useCallback(async () => {
    const res = await listUsers();
    if (res.ok) {
      setRows(res.data ?? []);
      setError(null);
    } else {
      setRows([]);
      if (res.error.includes("Not signed in")) setSignedOut(true);
      else setError(res.error);
    }
  }, []);

  useEffect(() => {
    if (!serviceKeyMissing) void reload();
  }, [reload, serviceKeyMissing]);

  async function run(id: string, fn: () => Promise<{ ok: boolean; error?: string }>) {
    setBusy(id);
    setError(null);
    const res = await fn();
    if (!res.ok) {
      if ((res.error ?? "").includes("Not signed in")) setSignedOut(true);
      else setError(res.error ?? "Something went wrong.");
    } else await reload();
    setBusy(null);
  }

  if (serviceKeyMissing) {
    return (
      <>
        <PageHeader title="Users" />
        <Card className="max-w-2xl p-6">
          <h2 className="mb-2 font-semibold text-ink">One setup step left</h2>
          <p className="mb-3 text-sm text-muted">
            Managing accounts needs Supabase&apos;s <strong>service role</strong> key. It is a master key, so it stays on the
            server and is never sent to the browser.
          </p>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted">
            <li>
              Supabase → <strong>Project Settings → API Keys</strong> → reveal the <strong>service_role</strong> (secret) key.
            </li>
            <li>
              Add it to <code className="rounded bg-subtle px-1">.env.local</code> as{" "}
              <code className="rounded bg-subtle px-1">SUPABASE_SERVICE_ROLE_KEY=…</code> — no <code>NEXT_PUBLIC_</code> prefix.
            </li>
            <li>Restart the dev server, and add the same variable in Vercel for production.</li>
          </ol>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Users"
        subtitle="Create accounts, set passwords and suspend access."
        actions={
          <>
            <Button variant="secondary" onClick={() => void reload()}>
              <RefreshCw className="size-4" /> Refresh
            </Button>
            <Button onClick={() => setCreateOpen(true)}>
              <UserPlus className="size-4" /> New user
            </Button>
          </>
        }
      />

      <ErrorNote error={error} />

      {signedOut ? (
        <Card className="mb-4 border-amber-300 bg-amber-50/70 p-4 dark:border-amber-900 dark:bg-amber-950/30">
          <p className="text-sm font-medium text-ink">Your session has ended</p>
          <p className="mt-1 text-xs text-muted">
            This happens right after you change your own password. Sign in again with the new one to carry on.
          </p>
          <Button className="mt-3" size="sm" onClick={() => router.push("/login?next=%2Fadmin")}>
            Go to sign in
          </Button>
        </Card>
      ) : null}

      {reveal ? (
        <Card className="mb-4 border-emerald-300 bg-emerald-50/70 p-4 dark:border-emerald-900 dark:bg-emerald-950/30">
          <p className="text-sm font-medium text-ink">
            {reveal.label} for <span className="font-semibold">{reveal.email}</span>
          </p>
          <p className="mt-1 text-xs text-muted">Shown once — copy it now and send it to them. It is not stored anywhere.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="rounded-lg border border-line bg-surface px-3 py-2 font-mono text-base tracking-wide text-ink">
              {reveal.password}
            </code>
            <Button variant="secondary" size="sm" onClick={() => void navigator.clipboard?.writeText(reveal.password)}>
              <Copy className="size-4" /> Copy
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setReveal(null)}>
              <Check className="size-4" /> Done
            </Button>
          </div>
        </Card>
      ) : null}

      <Card className="overflow-hidden">
        {rows === null ? (
          <Spinner />
        ) : !rows.length ? (
          <EmptyState icon={<Users className="size-6" />} title="No users found" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-subtle/60 text-left text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Email</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 font-medium">Created</th>
                  <th className="px-4 py-2 font-medium">Last sign-in</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((u) => (
                  <tr key={u.id} className={clsx("hover:bg-subtle/40", u.suspended && "opacity-60")}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-ink">{u.email}</p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {u.isSelf ? <Badge className="bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300">You</Badge> : null}
                        {u.isAdmin ? (
                          <Badge className="bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                            <ShieldCheck className="size-3" /> Admin
                          </Badge>
                        ) : null}
                        {!u.emailConfirmed ? <Badge className="bg-amber-100 text-amber-700">Unconfirmed</Badge> : null}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {u.suspended ? (
                        <Badge className="bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">Suspended</Badge>
                      ) : (
                        <Badge className="bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">Active</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted">{fmt(u.createdAt)}</td>
                    <td className="px-4 py-3 text-muted">{fmt(u.lastSignInAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setResetFor(u)}
                          title={u.isSelf ? "Changing your own password signs you out" : "Set a new password for this user"}
                        >
                          <KeyRound className="size-4" /> Password
                        </Button>
                        {!u.isSelf ? (
                          <>
                            <Button
                              variant={u.suspended ? "secondary" : "danger"}
                              size="sm"
                              loading={busy === u.id}
                              onClick={() => {
                                if (!u.suspended && !confirm(`Suspend ${u.email}? They will be signed out and unable to log in.`)) return;
                                void run(u.id, () => setUserSuspended(u.id, !u.suspended));
                              }}
                            >
                              {u.suspended ? "Activate" : "Suspend"}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                if (!confirm(`${u.isAdmin ? "Remove admin rights from" : "Make admin:"} ${u.email}?`)) return;
                                void run(u.id, () => setUserAdmin(u.id, !u.isAdmin));
                              }}
                            >
                              {u.isAdmin ? "Un-admin" : "Make admin"}
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <PasswordModal
        open={createOpen}
        title="Create user account"
        withEmail
        submitLabel="Create account"
        onClose={() => setCreateOpen(false)}
        onSubmit={async (password, email) => {
          const res = await createUser(email ?? "", password);
          if (res.ok) {
            setReveal({ email: email ?? "", password, label: "Password" });
            await reload();
          }
          return res;
        }}
      />

      <PasswordModal
        open={!!resetFor}
        title={`Set password for ${resetFor?.email ?? ""}`}
        submitLabel="Set password"
        onClose={() => setResetFor(null)}
        onSubmit={async (password) => {
          if (!resetFor) return { ok: false as const, error: "No user selected." };
          if (resetFor.isSelf && !confirm("This is your own account. You will be signed out and must log in again with the new password. Continue?")) {
            return { ok: false as const, error: "Cancelled." };
          }
          const res = await setUserPassword(resetFor.id, password);
          if (res.ok) {
            setReveal({ email: resetFor.email, password, label: "New password" });
            if (resetFor.isSelf) setSignedOut(true);
          }
          return res;
        }}
      />
    </>
  );
}

function PasswordModal({
  open,
  title,
  submitLabel,
  withEmail,
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  submitLabel: string;
  withEmail?: boolean;
  onClose: () => void;
  onSubmit: (password: string, email?: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEmail("");
    setPassword(generatePassword());
    setError(null);
  }, [open]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const res = await onSubmit(password, withEmail ? email : undefined);
    setPending(false);
    if (res.ok) onClose();
    else setError(res.error ?? "Something went wrong.");
  }

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <form className="space-y-4" onSubmit={submit}>
        {withEmail ? (
          <Field label="Email">
            <Input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="person@example.com" />
          </Field>
        ) : null}
        <Field label="Password" hint="At least 8 characters. Shown once after saving so you can pass it on.">
          <div className="flex gap-2">
            <Input required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} className="font-mono" />
            <Button type="button" variant="secondary" onClick={() => setPassword(generatePassword())} title="Generate another">
              <RefreshCw className="size-4" />
            </Button>
          </div>
        </Field>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={pending}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
