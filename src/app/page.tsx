import { BarChart3, Bot, CalendarDays, CheckSquare, Repeat, ShieldBan, Timer, Waypoints } from "lucide-react";
import Link from "next/link";
import { buttonClass } from "@/components/styles";

const FEATURES = [
  [Waypoints, "Smart timetables", "Your tasks are placed around real commitments, working hours, breaks and prerequisites."],
  [CheckSquare, "Task management", "Priorities, deadlines, estimates, subtasks, recurrence and dependencies."],
  [CalendarDays, "Calendar", "Day, week, month and agenda views with recurring events and conflict warnings."],
  [Timer, "Focus sessions", "A server-backed timer that survives refreshes and records where your time goes."],
  [ShieldBan, "Site blocking", "A Chrome and Edge extension keeps chosen websites closed while you focus."],
  [Repeat, "Habits", "Daily, weekly or custom routines with honest streaks."],
  [BarChart3, "Analytics", "Completion, focus time and estimate accuracy — from your records only."],
  [Bot, "AI assistant and coach", "Ask what to do next or review your week. Changes need your approval."],
] as const;

const STEPS = [
  ["Tell DayFlow about your day", "Working hours, sleep, breaks and regular commitments."],
  ["Add what you need to do", "A title is enough. Add deadlines and estimates when you know them."],
  ["Accept a plan and focus", "Generate a timetable, adjust it by dragging, then start the timer."],
];

const QUESTIONS = [
  "What should I do next?", "When should I do it?", "How long should it take?", "What matters most?",
  "What if my day changes?", "Am I using time well?", "How can I improve?",
];

const FAQ = [
  ["Does the AI decide my schedule?", "No. A deterministic scheduling engine calculates every time slot. AI can explain and suggest, and anything it proposes waits for your approval."],
  ["Do I need an AI key?", "Only for the assistant and AI coach reviews. Planning, tasks, calendar, focus, habits and analytics work without it."],
  ["Can it block apps on my phone?", "No. Blocking works on websites in Chrome or Edge with the extension installed."],
  ["Can I take my data with me?", "Yes. Export everything as JSON or delete your account from Settings."],
  ["Does it sync with Google Calendar?", "Not yet. Events are managed inside DayFlow."],
];

function Preview() {
  const rows = [
    ["09:00", "Draft project proposal", "accent"], ["09:50", "Break", "muted"], ["10:00", "Team meeting", "warn"],
    ["11:00", "Revise chapter 4", "accent"], ["11:50", "Break", "muted"], ["12:00", "Reply to emails", "accent"],
  ];
  const tone = { accent: "border-accent bg-accent-soft", warn: "border-warn bg-warn-soft", muted: "border-line bg-surface-2 text-muted" };
  return (
    <figure className="card mx-auto w-full max-w-md p-4 shadow-xl">
      <figcaption className="mb-3 flex justify-between text-sm"><span className="font-semibold">Today</span><span className="text-muted">Illustrative example</span></figcaption>
      <ol className="space-y-1.5">
        {rows.map(([time, title, kind]) => (
          <li key={time} className="flex items-center gap-3 text-sm">
            <span className="w-11 tabular-nums text-muted">{time}</span>
            <span className={`flex-1 rounded-md border-l-4 px-2 py-1.5 ${tone[kind as keyof typeof tone]}`}>{title}</span>
          </li>
        ))}
      </ol>
    </figure>
  );
}

export default function Landing() {
  return (
    <>
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4">
        <span className="flex items-center gap-2 font-semibold">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" className="size-7" /> DayFlow AI
        </span>
        <nav aria-label="Site" className="flex items-center gap-1 sm:gap-3">
          <a href="#features" className="hidden px-2 text-sm text-muted hover:text-ink sm:inline">Features</a>
          <a href="#how" className="hidden px-2 text-sm text-muted hover:text-ink sm:inline">How it works</a>
          <a href="#faq" className="hidden px-2 text-sm text-muted hover:text-ink sm:inline">FAQ</a>
          <Link href="/login" className={buttonClass("ghost")}>Log in</Link>
          <Link href="/register" className={buttonClass("primary")}>Sign up</Link>
        </nav>
      </header>

      <main>
        <section className="hero mx-auto grid max-w-6xl items-center gap-10 rounded-3xl px-4 py-12 sm:px-8 lg:grid-cols-2 lg:py-20">
          <div>
            <h1 className="text-4xl font-semibold leading-tight sm:text-5xl">Know what to do next — and when.</h1>
            <p className="mt-4 max-w-lg text-lg text-muted">
              To-do lists tell you what’s waiting. DayFlow turns it into a realistic day, helps you stay with it, and shows you how your time was actually spent.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/register" className={buttonClass("primary")}>Get started</Link>
              <Link href="/login" className={buttonClass()}>I have an account</Link>
            </div>
          </div>
          <Preview />
        </section>

        <section id="features" className="mx-auto max-w-6xl px-4 py-12">
          <h2 className="text-2xl font-semibold">Everything your day needs, in one place</h2>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map(([Icon, title, text]) => (
              <li key={title} className="card p-4">
                <span className="grid size-11 place-items-center rounded-2xl bg-accent-soft text-accent"><Icon size={22} aria-hidden /></span>
                <h3 className="mt-3 font-semibold">{title}</h3>
                <p className="mt-1 text-sm text-muted">{text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="how" className="mx-auto max-w-6xl px-4 py-12">
          <h2 className="text-2xl font-semibold">How it works</h2>
          <ol className="mt-6 grid gap-3 md:grid-cols-3">
            {STEPS.map(([title, text], i) => (
              <li key={title} className="card p-5">
                <span className="grid size-8 place-items-center rounded-full bg-accent text-sm font-semibold text-on-accent">{i + 1}</span>
                <h3 className="mt-3 font-semibold">{title}</h3>
                <p className="mt-1 text-sm text-muted">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-12">
          <h2 className="text-2xl font-semibold">Built to answer the questions that matter</h2>
          <ul className="mt-5 flex flex-wrap gap-2">
            {QUESTIONS.map((q) => <li key={q} className="rounded-full border border-line bg-surface px-4 py-2 text-sm">{q}</li>)}
          </ul>
          <p className="mt-5 max-w-2xl text-muted">
            The AI reads only your own data, labels interpretation separately from measurement, and never changes anything without asking.
          </p>
        </section>

        <section id="faq" className="mx-auto max-w-3xl px-4 py-12">
          <h2 className="text-2xl font-semibold">Questions</h2>
          <div className="mt-4 space-y-2">
            {FAQ.map(([q, a]) => (
              <details key={q} className="card p-4">
                <summary className="cursor-pointer font-medium">{q}</summary>
                <p className="mt-2 text-sm text-muted">{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-3 px-4 py-6 text-sm text-muted">
          <span>DayFlow AI</span>
          <span className="flex gap-4"><Link href="/login">Log in</Link><Link href="/register">Create account</Link></span>
        </div>
      </footer>
    </>
  );
}
