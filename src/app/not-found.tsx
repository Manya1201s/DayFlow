import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div>
        <h1 className="text-2xl font-semibold">Page not found</h1>
        <p className="mt-2 text-muted">The page you were looking for does not exist.</p>
        <Link className="mt-4 inline-block text-accent underline" href="/dashboard">Go to your dashboard</Link>
      </div>
    </main>
  );
}
