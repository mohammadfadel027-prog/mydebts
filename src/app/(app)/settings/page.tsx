"use client";
import { type FormEvent, useEffect, useState } from "react";
import { useSettings } from "@/components/SettingsProvider";
import { Button, Card, ErrorNote, Field, Input, PageHeader } from "@/components/ui";
import { DEFAULT_TELECOM_RATE, formatMoney, lbpToUsd, telecomToUsd, usdToLbp } from "@/lib/finance";

export default function SettingsPage() {
  const { settings, updateSettings, email } = useSettings();
  const [rate, setRate] = useState("");
  const [telecom, setTelecom] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setRate(String(settings.lbp_per_usd));
    setTelecom(String(settings.telecom_rate));
    setName(settings.display_name ?? "");
  }, [settings]);

  const r = Number(rate.replace(/,/g, ""));
  const t = Number(telecom);
  const valid = r > 0 && t > 0 && t <= 1;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!valid) return setError("Rate must be > 0 and telecom rate between 0 and 1.");
    setPending(true);
    setError(await updateSettings({ lbp_per_usd: r, telecom_rate: t, display_name: name.trim() || null }));
    setPending(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <>
      <PageHeader title="Settings" subtitle={email ?? undefined} />
      <Card className="max-w-xl p-5">
        <form onSubmit={onSubmit} className="space-y-5">
          <Field label="Your name" hint="Shown on PDF statements and WhatsApp reminders">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field
            label="Market exchange rate (LBP per $1)"
            hint={valid ? `1,000,000 LBP = ${formatMoney(lbpToUsd(1_000_000, r), "USD")} · $100 = ${formatMoney(usdToLbp(100, r), "LBP")}` : undefined}
          >
            <Input inputMode="numeric" value={rate} onChange={(e) => setRate(e.target.value)} className="tabular-nums" />
          </Field>
          <Field
            label="Telecom credit rate (real $ per 1 credit $)"
            hint={valid ? `$100 Alfa/Touch credit = ${formatMoney(telecomToUsd(100, t), "USD")} real (default ${DEFAULT_TELECOM_RATE})` : undefined}
          >
            <Input inputMode="decimal" value={telecom} onChange={(e) => setTelecom(e.target.value)} className="tabular-nums" />
          </Field>
          <ErrorNote error={error} />
          <div className="flex items-center gap-3">
            <Button type="submit" loading={pending} disabled={!valid}>
              Save settings
            </Button>
            {saved && !error ? <span className="text-sm text-emerald-600">Saved ✓</span> : null}
          </div>
        </form>
      </Card>
    </>
  );
}
