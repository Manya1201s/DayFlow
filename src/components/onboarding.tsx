"use client";

import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api, leave } from "@/lib/client/api";
import type { Preferences } from "@/lib/services/common";
import { PreferenceFields, readPreferences } from "./preference-fields";
import { useAction } from "./providers";
import { Button, Field, IconButton } from "./ui";

interface Commitment { title: string; start: string; end: string; days: "daily" | "weekdays" }

const STEPS = ["About you", "Your day", "Commitments"];

export function Onboarding({ name, preferences }: { name: string; preferences: Preferences }) {
  const [step, setStep] = useState(0);
  const [profile, setProfile] = useState({ name, timezone: "UTC", language: "English" });
  const [prefs, setPrefs] = useState(preferences);
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [zones, setZones] = useState<string[]>(["UTC"]);

  useEffect(() => {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    setZones([...new Set(["UTC", detected, ...Intl.supportedValuesOf("timeZone")])]);
    setProfile((p) => ({ ...p, timezone: detected }));
  }, []);

  const finish = useAction((full: boolean) => api("onboarding", "POST", {
    profile: { ...profile, name: profile.name.trim() },
    preferences: full ? readPreferences(prefs) : {},
    commitments: full ? commitments.filter((c) => c.title.trim()) : [],
  }), { onDone: () => leave("/dashboard") });

  const edit = (index: number, patch: Partial<Commitment>) => setCommitments(commitments.map((c, i) => (i === index ? { ...c, ...patch } : c)));

  return (
    <main className="mx-auto min-h-dvh max-w-xl p-4 py-8">
      <p className="text-sm text-muted">Step {step + 1} of {STEPS.length}</p>
      <h1 className="text-2xl font-semibold">{STEPS[step]}</h1>
      <div className="mt-2 flex gap-1" aria-hidden>
        {STEPS.map((s, i) => <div key={s} className={`h-1 flex-1 rounded ${i <= step ? "bg-accent" : "bg-line"}`} />)}
      </div>

      <div className="card mt-5 space-y-3 p-5">
        {step === 0 && (
          <>
            <Field label="Name"><input className="input" maxLength={80} value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></Field>
            <Field label="Time zone">
              <select className="input" value={profile.timezone} onChange={(e) => setProfile({ ...profile, timezone: e.target.value })}>
                {zones.map((z) => <option key={z}>{z}</option>)}
              </select>
            </Field>
            <Field label="Preferred language" hint="Used for AI replies. The interface is currently in English.">
              <input className="input" maxLength={40} value={profile.language} onChange={(e) => setProfile({ ...profile, language: e.target.value })} />
            </Field>
          </>
        )}
        {step === 1 && <PreferenceFields value={prefs} onChange={setPrefs} />}
        {step === 2 && (
          <>
            <p className="text-sm text-muted">Classes, meetings or routines that happen regularly. DayFlow will schedule around them. This is optional.</p>
            {commitments.map((c, i) => (
              <div key={i} className="grid grid-cols-[1fr_auto] gap-2 rounded-lg border border-line p-3">
                <input className="input" placeholder="e.g. College classes" aria-label="Commitment name" value={c.title} onChange={(e) => edit(i, { title: e.target.value })} />
                <IconButton label="Remove commitment" onClick={() => setCommitments(commitments.filter((_, j) => j !== i))}><Trash2 size={16} /></IconButton>
                <div className="col-span-2 grid grid-cols-3 gap-2">
                  <input type="time" className="input" aria-label="Starts" value={c.start} onChange={(e) => edit(i, { start: e.target.value })} />
                  <input type="time" className="input" aria-label="Ends" value={c.end} onChange={(e) => edit(i, { end: e.target.value })} />
                  <select className="input" aria-label="Frequency" value={c.days} onChange={(e) => edit(i, { days: e.target.value as Commitment["days"] })}>
                    <option value="weekdays">Weekdays</option><option value="daily">Daily</option>
                  </select>
                </div>
              </div>
            ))}
            <Button onClick={() => setCommitments([...commitments, { title: "", start: "13:00", end: "14:00", days: "weekdays" }])}>
              <Plus size={16} /> Add commitment
            </Button>
          </>
        )}
      </div>

      <div className="mt-4 flex items-center gap-2">
        <Button variant="ghost" onClick={() => finish.mutate(false)} disabled={finish.isPending}>Skip for now</Button>
        <div className="ml-auto flex gap-2">
          {step > 0 && <Button onClick={() => setStep(step - 1)}>Back</Button>}
          {step < STEPS.length - 1
            ? <Button variant="primary" onClick={() => setStep(step + 1)}>Continue</Button>
            : <Button variant="primary" busy={finish.isPending} onClick={() => finish.mutate(true)}>Finish setup</Button>}
        </div>
      </div>
    </main>
  );
}
