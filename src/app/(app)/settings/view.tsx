"use client";

import { Bell, Database, Download, Palette, Puzzle, Settings, ShieldCheck, SlidersHorizontal, Upload, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { applyTheme, useMe } from "@/components/me";
import { PreferenceFields, readPreferences } from "@/components/preference-fields";
import { useAction, useApi, useToast } from "@/components/providers";
import { Button, buttonClass, Card, Field, Modal, Notice, PageHeader, Switch } from "@/components/ui";
import { api, leave } from "@/lib/client/api";
import type { Preferences } from "@/lib/services/common";

const NOTIFICATIONS = [
  ["notify_tasks", "notifyTasks", "Upcoming deadlines"],
  ["notify_overdue", "notifyOverdue", "Overdue tasks"],
  ["notify_events", "notifyEvents", "Event reminders"],
  ["notify_habits", "notifyHabits", "Habit reminders"],
  ["notify_focus", "notifyFocus", "Focus session finished"],
  ["notify_schedule", "notifySchedule", "Schedule changes"],
] as const;

const SECTIONS = [
  ["profile", "Profile", UserRound], ["planning", "Preferences", SlidersHorizontal], ["appearance", "Appearance", Palette],
  ["notifications", "Notifications", Bell], ["extension", "Extension", Puzzle], ["security", "Security", ShieldCheck], ["data", "Account and data", Database],
] as const;

/** Shrinks an image to a small square before upload. */
async function toAvatar(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const size = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 160;
  canvas.getContext("2d")!.drawImage(bitmap, (bitmap.width - size) / 2, (bitmap.height - size) / 2, size, size, 0, 0, 160, 160);
  return canvas.toDataURL("image/jpeg", 0.85);
}

export function SettingsView() {
  const me = useMe();
  const toast = useToast();
  // /me reflects saves immediately; the layout's copy is only the starting point.
  const live = useApi<typeof me>("me");
  const { profile, preferences, email } = live.data ?? me;

  const [form, setForm] = useState({ name: me.profile.name, timezone: me.profile.timezone, language: me.profile.language });
  const [prefs, setPrefs] = useState<Preferences>(me.preferences);
  const [zones, setZones] = useState<string[]>([me.profile.timezone]);
  const [permission, setPermission] = useState("default");

  useEffect(() => {
    setZones([...new Set(["UTC", me.profile.timezone, ...Intl.supportedValuesOf("timeZone")])]);
    setPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  }, [me.profile.timezone]);

  // Re-renders the server layout (name, avatar, theme) without losing unsaved form input.
  const router = useRouter();
  const reload = () => router.refresh();
  const saveProfile = useAction(() => api("profile", "PATCH", form), { onDone: reload });
  const saveAvatar = useAction((avatar: string | null) => api("profile", "PATCH", { avatar }), { onDone: reload });
  const savePrefs = useAction(() => api("preferences", "PATCH", readPreferences(prefs)), { success: "Preferences saved" });
  const patch = useAction((body: object) => api("preferences", "PATCH", body));

  function pickAvatar(file: File | undefined) {
    if (!file) return;
    toAvatar(file).then((a) => saveAvatar.mutate(a), () => toast("That file is not a supported image", true));
  }

  return (
    <>
      <PageHeader title="Settings" icon={<Settings size={22} />} subtitle="Your profile, how DayFlow plans, and your data." />
      <nav aria-label="Settings sections" className="mb-4 flex flex-wrap gap-2">
        {SECTIONS.map(([id, text, Icon]) => (
          <a key={id} href={`#${id}`} className="flex min-h-9 items-center gap-2 rounded-full border border-line bg-surface px-3 text-sm font-medium text-muted hover:border-accent/40 hover:text-accent-strong">
            <Icon size={15} aria-hidden /> {text}
          </a>
        ))}
      </nav>
      <div className="gap-4 lg:columns-2 [&>div]:mb-4 [&>div]:break-inside-avoid [&_section]:scroll-mt-20">
        <div id="profile">
        <Card title="Profile">
          <div className="mb-3 flex items-center gap-3">
            {profile.avatar
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={profile.avatar} alt="Your profile" className="size-14 rounded-full object-cover" />
              : <div className="grid size-14 place-items-center rounded-full bg-surface-2 text-lg font-semibold">{(profile.name || email).charAt(0).toUpperCase()}</div>}
            <label className={buttonClass("secondary", true)}>
              <Upload size={14} /> Upload photo
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => pickAvatar(e.target.files?.[0])} />
            </label>
            {profile.avatar && <Button small variant="ghost" onClick={() => saveAvatar.mutate(null)}>Remove</Button>}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); saveProfile.mutate(undefined); }} className="space-y-3">
            <Field label="Name"><input className="input" maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Email"><input className="input" value={email} readOnly disabled /></Field>
            <Field label="Time zone"><select className="input" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>{zones.map((z) => <option key={z}>{z}</option>)}</select></Field>
            <Field label="Language" hint="Used for AI replies. The interface is in English.">
              <input className="input" required maxLength={40} value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })} />
            </Field>
            <Button type="submit" variant="primary" busy={saveProfile.isPending}>Save profile</Button>
          </form>
        </Card>

        </div>

        <div id="planning">
        <Card title="Scheduling preferences">
          <form onSubmit={(e) => { e.preventDefault(); savePrefs.mutate(undefined); }} className="space-y-3">
            <PreferenceFields value={prefs} onChange={setPrefs} />
            <Button type="submit" variant="primary" busy={savePrefs.isPending}>Save preferences</Button>
          </form>
        </Card>

        </div>

        <div id="appearance">
        <Card title="Appearance">
          <Field label="Theme">
            <select className="input" value={preferences.theme} onChange={(e) => {
              const theme = e.target.value as Preferences["theme"];
              applyTheme(theme);
              patch.mutate({ theme }, { onSuccess: reload });
            }}>
              <option value="system">Match system</option><option value="light">Light</option><option value="dark">Dark</option>
            </select>
          </Field>
        </Card>

        </div>

        <div id="notifications">
          <Card title="Notifications">
            <ul className="space-y-2">
              {NOTIFICATIONS.map(([column, key, label]) => (
                <li key={key} className="flex items-center justify-between gap-3 text-sm">
                  {label}
                  <Switch label={label} checked={preferences[column]} onChange={(v) => patch.mutate({ [key]: v })} />
                </li>
              ))}
            </ul>
            <Field label="Remind me before a timed deadline" className="mt-3">
              <select className="input" value={preferences.task_lead_minutes} onChange={(e) => patch.mutate({ taskLeadMinutes: Number(e.target.value) })}>
                <option value={15}>15 minutes</option><option value={60}>1 hour</option><option value={180}>3 hours</option><option value={1440}>1 day</option>
              </select>
            </Field>
            <div className="mt-3 text-sm">
              {permission === "granted" ? <p className="text-muted">Desktop alerts are on while DayFlow is open.</p>
                : permission === "default" ? <Button small onClick={() => Notification.requestPermission().then(setPermission)}>Enable desktop alerts</Button>
                : <p className="text-muted">Desktop alerts are blocked or unsupported in this browser.</p>}
            </div>
          </Card>
        </div>

        <div id="extension"><ExtensionCard /></div>
        <div id="security"><Security /></div>

        <div id="data">
        <Card title="Your data">
          <p className="mb-3 text-sm text-muted">Download everything DayFlow stores about you as JSON.</p>
          <a className={buttonClass()} href="/api/account/export" download><Download size={16} /> Export my data</a>
          <hr className="my-4 border-line" />
          <DeleteAccount />
        </Card>
        </div>
      </div>
    </>
  );
}

function ExtensionCard() {
  const [token, setToken] = useState("");
  const toast = useToast();
  const create = useAction(() => api<{ token: string }>("extension/token", "POST"), { onDone: (r) => setToken(r.token) });
  const revoke = useAction(() => api("extension/token", "DELETE"), { success: "Extension disconnected", onDone: () => setToken("") });
  return (
    <Card title={<span className="flex items-center gap-2"><Puzzle size={16} /> Browser extension</span>}>
      <p className="text-sm text-muted">
        Create a token and paste it into the DayFlow extension’s options. Manage blocked sites on the <Link href="/focus" className="text-accent underline">Focus page</Link>.
      </p>
      {token && (
        <div className="mt-3 space-y-2">
          <Notice>Copy this now — it is shown only once.</Notice>
          <div className="flex gap-2">
            <input readOnly className="input font-mono text-xs" value={token} aria-label="Extension token" onFocus={(e) => e.target.select()} />
            <Button onClick={() => navigator.clipboard.writeText(token).then(() => toast("Copied"), () => toast("Select the token and copy it manually", true))}>Copy</Button>
          </div>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button busy={create.isPending} onClick={() => create.mutate(undefined)}>Create new token</Button>
        <Button variant="ghost" onClick={() => revoke.mutate(undefined)}>Disconnect extension</Button>
      </div>
    </Card>
  );
}

interface SessionRow { id: string; user_agent: string; last_seen_at: string; current: boolean }

function Security() {
  const sessions = useApi<{ sessions: SessionRow[] | null }>("account/sessions");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const change = useAction(() => api("account/password", "POST", { current, next }), {
    success: "Password changed", onDone: () => { setCurrent(""); setNext(""); },
  });
  const revoke = useAction((id: string | null) => api(id ? `account/sessions/${id}` : "account/sessions", "DELETE"), { success: "Signed out" });

  function submit(event: FormEvent) {
    event.preventDefault();
    change.mutate(undefined);
  }

  return (
    <Card title="Password and sessions">
      <form onSubmit={submit} className="space-y-3">
        <Field label="Current password"><input type="password" className="input" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
        <Field label="New password"><input type="password" className="input" required minLength={8} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
        <Button type="submit" busy={change.isPending}>Change password</Button>
      </form>
      <h3 className="mb-1 mt-4 text-sm font-semibold">Active sessions</h3>
      {sessions.data?.sessions === null ? (
        <Button small onClick={() => revoke.mutate(null)}>Sign out all other devices</Button>
      ) : (
        <ul className="space-y-1.5 text-sm">
          {sessions.data?.sessions?.map((s) => (
            <li key={s.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate" title={s.user_agent}>
                {s.current ? "This device" : s.user_agent || "Unknown device"}
                <span className="block text-xs text-muted">Last active {new Date(s.last_seen_at).toLocaleString()}</span>
              </span>
              {!s.current && <Button small variant="ghost" onClick={() => revoke.mutate(s.id)}>Sign out</Button>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const remove = useAction(() => api("account/delete", "POST", { password, confirm }), { onDone: () => leave("/") });
  return (
    <>
      <p className="mb-2 text-sm text-muted">Permanently delete your account and all of its data.</p>
      <Button variant="danger" onClick={() => setOpen(true)}>Delete account</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Delete your account?">
        <form onSubmit={(e) => { e.preventDefault(); remove.mutate(undefined); }} className="space-y-3">
          <Notice tone="danger">This cannot be undone. Export your data first if you want a copy.</Notice>
          <Field label="Your password"><input type="password" className="input" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <Field label='Type DELETE to confirm'><input className="input" required value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" variant="danger" busy={remove.isPending} disabled={confirm !== "DELETE" || !password}>Delete forever</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
