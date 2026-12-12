"use client";

import {
  BarChart3, Bell, Bot, CalendarDays, CheckSquare, GraduationCap, HardDrive, Cloud, LayoutDashboard, LogOut, Menu, Moon, PanelLeftClose,
  PanelLeftOpen, Repeat, Search, Settings, Sparkles, Sun, Timer, Waypoints, X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, leave } from "@/lib/client/api";
import { applyTheme, MeProvider, type Me } from "./me";
import { useAction, useApi } from "./providers";
import { Button, cx, EmptyState, IconButton, Modal } from "./ui";

const NAV = [
  ["/dashboard", "Dashboard", LayoutDashboard],
  ["/tasks", "Tasks", CheckSquare],
  ["/planner", "Planner", Waypoints],
  ["/calendar", "Calendar", CalendarDays],
  ["/focus", "Focus", Timer],
  ["/habits", "Habits", Repeat],
  ["/analytics", "Analytics", BarChart3],
  ["/assistant", "Assistant", Bot],
  ["/coach", "Coach", GraduationCap],
  ["/settings", "Settings", Settings],
] as const;

const MOBILE = NAV.filter(([href]) => ["/dashboard", "/tasks", "/planner", "/focus"].includes(href));

export interface Notification { id: string; type: string; title: string; body: string; link: string; read_at: string | null; created_at: string }

/** Collapsed = icons only. While the choice is unknown, tablets collapse and larger screens expand. */
type Collapsed = boolean | null;
const label = (collapsed: Collapsed) => (collapsed === null ? "sr-only lg:not-sr-only" : collapsed ? "sr-only" : "");

function Logo({ collapsed = false }: { collapsed?: Collapsed }) {
  return (
    <Link href="/dashboard" className="flex items-center gap-2.5 text-lg font-bold">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon.svg" alt="" className="size-9 shrink-0" />
      <span className={cx("whitespace-nowrap", label(collapsed))}>DayFlow <span className="text-accent">AI</span></span>
    </Link>
  );
}

function NavList({ onNavigate, collapsed = false }: { onNavigate?: () => void; collapsed?: Collapsed }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="space-y-1">
      {NAV.map(([href, text, Icon]) => (
        <Link key={href} href={href} onClick={onNavigate} title={collapsed ? text : undefined} aria-current={path === href ? "page" : undefined}
          className={cx("flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors",
            path === href ? "bg-accent text-on-accent shadow-sm" : "text-muted hover:bg-accent-soft hover:text-accent-strong")}>
          <Icon size={19} aria-hidden className="shrink-0" /> <span className={label(collapsed)}>{text}</span>
        </Link>
      ))}
    </nav>
  );
}

function Avatar({ me, className }: { me: Me; className: string }) {
  return me.profile.avatar
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={me.profile.avatar} alt="" className={cx("shrink-0 rounded-full object-cover", className)} />
    : <span aria-hidden className={cx("grid shrink-0 place-items-center rounded-full bg-accent text-sm font-bold text-on-accent", className)}>{(me.profile.name || me.email).charAt(0).toUpperCase()}</span>;
}

/** Who is signed in and where their data lives. DayFlow has no paid plans, so none is shown. */
function SidebarProfile({ me, mode, collapsed }: { me: Me; mode: "local" | "supabase"; collapsed: Collapsed }) {
  const Where = mode === "local" ? HardDrive : Cloud;
  return (
    <div className="space-y-2 rounded-2xl bg-accent-soft p-2">
      <Link href="/settings" title="Your profile" className="flex items-center gap-2.5 rounded-xl">
        <Avatar me={me} className="size-9" />
        <span className={cx("min-w-0", label(collapsed))}>
          <span className="block truncate text-sm font-semibold">{me.profile.name || "Your account"}</span>
          <span className="block truncate text-xs text-muted">{me.email}</span>
        </span>
      </Link>
      <p className={cx("flex items-center gap-1.5 px-1 text-xs text-muted", collapsed === true && "hidden", collapsed === null && "hidden lg:flex")}>
        <Where size={13} aria-hidden /> {mode === "local" ? "Local mode: data stays on this PC" : "Synced to your account"}
      </p>
    </div>
  );
}

/** Switches between light and dark and saves the choice with the other preferences. */
function ModeToggle() {
  const router = useRouter();
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const read = () => setDark(document.documentElement.dataset.theme === "dark");
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  const save = useAction((theme: "light" | "dark") => api("preferences", "PATCH", { theme }), { onDone: () => router.refresh() });
  const next = dark ? "light" : "dark";
  return (
    <IconButton label={`Use ${next} mode`} onClick={() => { applyTheme(next); save.mutate(next); }}>
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </IconButton>
  );
}

function GlobalSearch() {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const router = useRouter();
  const query = term.trim();
  const tasks = useApi<{ tasks: { id: string; title: string; due_date: string | null; status: string }[] }>(
    open && query ? `tasks?q=${encodeURIComponent(query)}&limit=8` : null);
  const pages = NAV.filter(([, label]) => label.toLowerCase().includes(query.toLowerCase()));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = (href: string) => { setOpen(false); setTerm(""); router.push(href); };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="flex min-h-10 items-center gap-2 rounded-full border border-line bg-surface px-3.5 text-sm text-muted shadow-sm transition-colors hover:border-accent/40 hover:text-ink sm:w-72 lg:w-96">
        <Search size={16} aria-hidden /> <span className="hidden sm:inline">Search tasks and pages…</span>
        <span className="sr-only sm:hidden">Search</span>
        <kbd className="ml-auto hidden rounded-md bg-surface-2 px-1.5 py-0.5 text-xs sm:inline">Ctrl K</kbd>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Search">
        <input autoFocus className="input" placeholder="Search tasks and pages" value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Search tasks and pages" />
        <ul className="mt-3 max-h-72 space-y-1 overflow-y-auto text-sm">
          {tasks.data?.tasks.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => go(`/tasks?task=${t.id}`)} className="flex w-full justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-surface-2">
                <span className={cx("truncate", t.status === "done" && "line-through text-muted")}>{t.title}</span>
                <span className="shrink-0 text-muted">{t.due_date ?? "Task"}</span>
              </button>
            </li>
          ))}
          {query && tasks.data?.tasks.length === 0 && <li className="px-3 py-2 text-muted">No tasks match “{query}”.</li>}
          {pages.map(([href, label]) => (
            <li key={href}>
              <button type="button" onClick={() => go(href)} className="w-full rounded-lg px-3 py-2 text-left text-muted hover:bg-surface-2">Go to {label}</button>
            </li>
          ))}
        </ul>
      </Modal>
    </>
  );
}

function Popover({ button, label, children }: { button: ReactNode; label: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <IconButton label={label} aria-expanded={open} onClick={() => setOpen(!open)}>{button}</IconButton>
      {open && (
        <div className="fade-in card fixed inset-x-3 top-14 z-40 p-2 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-80">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

function Notifications() {
  // Polling also generates due reminders on the server.
  const { data } = useApi<{ items: Notification[]; unread: number }>("notifications?limit=8", { refetchInterval: 60_000 });
  const read = useAction((id: string | null) => api("notifications/read", "POST", { id }));
  const router = useRouter();
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!data) return;
    const fresh = seen.current ? data.items.filter((n) => !n.read_at && !seen.current!.has(n.id)) : [];
    seen.current = new Set([...(seen.current ?? []), ...data.items.map((n) => n.id)]);
    if (typeof Notification !== "undefined" && window.Notification.permission === "granted") {
      for (const n of fresh) new window.Notification(n.title, { body: n.body, tag: n.id });
    }
  }, [data]);

  const unread = data?.unread ?? 0;
  return (
    <Popover label={unread ? `Notifications, ${unread} unread` : "Notifications"} button={
      <span className="relative">
        <Bell size={18} />
        {unread > 0 && <span className="absolute -right-2 -top-2 grid min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold text-surface">{unread > 9 ? "9+" : unread}</span>}
      </span>
    }>
      {(close) => (
        <>
          <div className="flex items-center justify-between px-2 py-1">
            <p className="text-sm font-semibold">Notifications</p>
            <Button small variant="ghost" disabled={!unread} onClick={() => read.mutate(null)}>Mark all read</Button>
          </div>
          <ul className="max-h-80 overflow-y-auto">
            {data?.items.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => { if (!n.read_at) read.mutate(n.id); close(); router.push(n.link); }}
                  className="flex w-full gap-2 rounded-lg px-2 py-2 text-left hover:bg-surface-2">
                  <span className={cx("mt-1.5 size-2 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-accent")} aria-hidden />
                  <span className="min-w-0">{!n.read_at && <span className="sr-only">Unread: </span>}<span className="block text-sm font-medium">{n.title}</span><span className="block text-xs text-muted">{n.body}</span></span>
                </button>
              </li>
            ))}
          </ul>
          {data?.items.length === 0 && <EmptyState title="You're all caught up" />}
          <Link href="/notifications" onClick={close} className="block rounded-lg px-2 py-2 text-center text-sm text-accent hover:bg-surface-2">View history</Link>
        </>
      )}
    </Popover>
  );
}

function ProfileMenu({ me }: { me: Me }) {
  const logout = useAction(() => api("auth/logout", "POST"), { onDone: () => leave("/login") });
  return (
    <Popover label="Account menu" button={<Avatar me={me} className="size-8" />}>
      {(close) => (
        <div className="text-sm">
          <div className="border-b border-line px-3 py-2">
            <p className="font-medium">{me.profile.name || "Your account"}</p>
            <p className="truncate text-muted">{me.email}</p>
          </div>
          <Link href="/settings" onClick={close} className="mt-1 flex items-center gap-2 rounded-lg px-3 py-2 hover:bg-surface-2"><Settings size={16} /> Settings</Link>
          <button type="button" onClick={() => logout.mutate(undefined)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left hover:bg-surface-2"><LogOut size={16} /> Sign out</button>
        </div>
      )}
    </Popover>
  );
}

export function AppShell({ me, mode, children }: { me: Me; mode: "local" | "supabase"; children: ReactNode }) {
  const [drawer, setDrawer] = useState(false);
  const [collapsed, setCollapsed] = useState<Collapsed>(null);
  useEffect(() => {
    const saved = localStorage.getItem("df-sidebar");
    setCollapsed(saved ? saved === "collapsed" : window.innerWidth < 1024);
  }, []);
  function toggleSidebar() {
    localStorage.setItem("df-sidebar", collapsed ? "expanded" : "collapsed");
    setCollapsed(!collapsed);
  }
  const path = usePathname();

  useEffect(() => {
    applyTheme(me.preferences.theme);
  }, [me.preferences.theme]);
  useEffect(() => setDrawer(false), [path]);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawer(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawer]);

  return (
    <MeProvider me={me}>
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-surface focus:p-2">Skip to content</a>
      <div className="min-h-dvh md:grid md:grid-cols-[auto_minmax(0,1fr)]">
        <aside className={cx("sticky top-0 hidden h-dvh flex-col gap-4 overflow-y-auto border-r border-line bg-surface p-3 md:flex",
          collapsed === null ? "w-[4.75rem] lg:w-64" : collapsed ? "w-[4.75rem]" : "w-64")}>
          <div className="px-1 pt-1"><Logo collapsed={collapsed} /></div>
          <NavList collapsed={collapsed} />
          <div className="mt-auto space-y-2">
            <button type="button" onClick={toggleSidebar} aria-expanded={collapsed === false} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-muted transition-colors hover:bg-accent-soft hover:text-accent-strong">
              {collapsed ? <PanelLeftOpen size={19} aria-hidden /> : <PanelLeftClose size={19} aria-hidden />}
              <span className={label(collapsed)}>{collapsed ? "Expand sidebar" : "Collapse sidebar"}</span>
            </button>
            <SidebarProfile me={me} mode={mode} collapsed={collapsed} />
          </div>
        </aside>

        <div className="flex min-w-0 flex-col">
          <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-line bg-bg/90 px-3 backdrop-blur sm:px-6">
            <div className="md:hidden"><Logo collapsed /></div>
            <div className="mr-auto min-w-0 md:block"><GlobalSearch /></div>
            <div className="flex items-center gap-0.5 sm:gap-2">
              <ModeToggle />
              <Link href="/assistant" aria-label="Open AI assistant" title="AI assistant" className="hidden size-9 place-items-center rounded-xl text-muted transition-colors hover:bg-accent-soft hover:text-accent-strong min-[360px]:grid"><Sparkles size={18} /></Link>
              <Notifications />
              <ProfileMenu me={me} />
            </div>
          </header>
          <main id="content" className="mx-auto w-full max-w-7xl flex-1 px-3 pb-24 pt-5 sm:px-6 md:pb-10">{children}</main>
        </div>
      </div>

      <nav aria-label="Quick navigation" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
        {MOBILE.map(([href, label, Icon]) => (
          <Link key={href} href={href} aria-current={path === href ? "page" : undefined}
            className={cx("flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold", path === href ? "bg-accent-soft text-accent-strong" : "text-muted")}>
            <Icon size={20} aria-hidden /> {label}
          </Link>
        ))}
        <button type="button" onClick={() => setDrawer(true)} className="flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted">
          <Menu size={20} aria-hidden /> More
        </button>
      </nav>

      {drawer && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/50" onClick={() => setDrawer(false)} />
          <div role="dialog" aria-modal="true" aria-label="Menu" className="fade-in absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-3xl bg-surface p-3">
            <div className="flex justify-end"><IconButton label="Close menu" autoFocus onClick={() => setDrawer(false)}><X size={18} /></IconButton></div>
            <NavList onNavigate={() => setDrawer(false)} />
          </div>
        </div>
      )}
    </MeProvider>
  );
}
