"use client";
import { HandCoins } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, Suspense, useState } from "react";
import { Button, Card, ErrorNote, Field, Input, Segmented } from "@/components/ui";
import { getSupabase } from "@/lib/supabase/client";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(params.get("error") ? "Sign-in link expired or invalid." : null);
  const [info, setInfo] = useState<string | null>(
    params.get("timeout") ? "You were signed out after 12 minutes without activity. Please sign in again." : null,
  );
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    setInfo(null);
    const sb = getSupabase();
    if (mode === "signin") {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) setError(error.message);
      else {
        const next = params.get("next");
        router.replace(next?.startsWith("/") && !next.startsWith("//") ? next : "/debts");
        router.refresh();
      }
    } else {
      const { data, error } = await sb.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) setError(error.message);
      else if (data.session) {
        router.replace("/debts");
        router.refresh();
      } else setInfo("Check your inbox to confirm your email, then sign in.");
    }
    setPending(false);
  }

  return (
    <Card className="w-full max-w-sm p-6">
      <div className="mb-6 flex items-center gap-3">
        <div className="grid size-11 place-items-center rounded-xl bg-brand-600 text-white">
          <HandCoins className="size-6" />
        </div>
        <div>
          <h1 className="text-lg font-semibold text-ink">MyDebts</h1>
          <p className="text-xs text-muted">Dollars, lira, wallets & credits — in one place.</p>
        </div>
      </div>
      <Segmented
        className="mb-5 w-full"
        value={mode}
        onChange={setMode}
        options={[
          { value: "signin", label: "Sign in" },
          { value: "signup", label: "Create account" },
        ]}
      />
      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="Email">
          <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password">
          <Input
            type="password"
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            minLength={8}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <ErrorNote error={error} />
        {info ? <p className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-700">{info}</p> : null}
        <Button type="submit" className="w-full" loading={pending}>
          {mode === "signin" ? "Sign in" : "Create account"}
        </Button>
      </form>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <div className="grid min-h-dvh place-items-center bg-canvas p-4">
      <Suspense>
        <LoginForm />
      </Suspense>
    </div>
  );
}
