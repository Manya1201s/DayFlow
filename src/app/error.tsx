"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main role="alert" className="grid min-h-dvh place-items-center p-6 text-center">
      <div>
        <h1 className="text-2xl font-semibold">Something went wrong</h1>
        <p className="mt-2 text-muted">Your data is safe. Try loading this page again.</p>
        <button className="mt-4 rounded-lg bg-accent px-4 py-2 text-on-accent" onClick={reset}>Try again</button>
      </div>
    </main>
  );
}
