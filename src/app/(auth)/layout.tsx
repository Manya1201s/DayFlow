import Link from "next/link";
import { PlannerArt } from "@/components/illustrations";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="hero grid min-h-dvh place-items-center p-4 lg:grid-cols-2">
      <div className="hidden max-w-md justify-self-center text-center lg:block">
        <PlannerArt className="mx-auto w-full" />
        <p className="mt-4 text-2xl font-bold">Plan the day. Protect your focus.</p>
        <p className="mt-2 text-sm text-muted">Tasks, calendar, timetable, focus timer and habits in one place.</p>
      </div>
      <div className="w-full max-w-sm justify-self-center">
        <Link href="/" className="mb-6 flex items-center justify-center gap-2 text-lg font-semibold">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" className="size-8" /> DayFlow AI
        </Link>
        <div className="card p-5 sm:p-6">{children}</div>
      </div>
    </main>
  );
}
