"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { api, leave } from "@/lib/client/api";
import { useApi } from "./providers";
import { Button, Field, Notice } from "./ui";

type Mode = "login" | "register" | "forgot" | "reset";

const TEXT = {
  login: ["Welcome back", "Sign in"],
  register: ["Create your account", "Create account"],
  forgot: ["Reset your password", "Send reset link"],
  reset: ["Choose a new password", "Update password"],
} as const;

export function AuthForm({ mode, token = null, linkError = false }: { mode: Mode; token?: string | null; linkError?: boolean }) {
  const config = useApi<{ mode: "local" | "supabase"; google: boolean }>("config");
  const [error, setError] = useState(linkError ? "That link is invalid or has expired. Please try again." : "");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);
  const local = config.data?.mode === "local";
  const outbox = local ? " DayFlow is running locally, so the email is saved in the .dayflow/outbox folder." : "";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError("");
    try {
      if (mode === "login") {
        await api("auth/login", "POST", body);
        leave("/dashboard");
        return;
      }
      if (mode === "register") {
        const result = await api<{ needsVerification: boolean }>("auth/register", "POST", body);
        if (!result.needsVerification) {
          leave("/onboarding");
          return;
        }
        setDone(`Check your email to verify your account.${outbox}`);
      }
      if (mode === "forgot") {
        await api("auth/forgot", "POST", body);
        setDone(`If an account exists for that address, a reset link is on its way.${outbox}`);
      }
      if (mode === "reset") {
        await api("auth/reset", "POST", { password: body.password, token });
        setDone("Your password has been updated.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    }
    setBusy(false);
  }

  async function google() {
    try {
      leave((await api<{ url: string }>("auth/google", "POST")).url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    }
  }

  return (
    <>
      <h1 className="mb-4 text-xl font-semibold">{TEXT[mode][0]}</h1>
      {done ? (
        <Notice tone="accent">{done}</Notice>
      ) : (
        <form onSubmit={submit} className="space-y-3" method="post">
          {error && <Notice tone="danger">{error}</Notice>}
          {mode === "register" && <Field label="Name"><input name="name" className="input" autoComplete="name" maxLength={80} /></Field>}
          {mode !== "reset" && <Field label="Email"><input name="email" type="email" className="input" required autoComplete="email" /></Field>}
          {mode !== "forgot" && (
            <Field label={mode === "reset" ? "New password" : "Password"} hint={mode === "login" ? undefined : "At least 8 characters"}>
              <input name="password" type="password" className="input" required minLength={mode === "login" ? 1 : 8} maxLength={128}
                autoComplete={mode === "login" ? "current-password" : "new-password"} />
            </Field>
          )}
          <Button type="submit" variant="primary" busy={busy} className="w-full">{TEXT[mode][1]}</Button>
          {config.data?.google && (mode === "login" || mode === "register") && (
            <Button className="w-full" onClick={google}>Continue with Google</Button>
          )}
        </form>
      )}
      <div className="mt-4 space-y-1 text-center text-sm text-muted">
        {mode === "login" && (
          <>
            <p><Link className="text-accent hover:underline" href="/forgot-password">Forgot password?</Link></p>
            <p>New here? <Link className="text-accent hover:underline" href="/register">Create an account</Link></p>
          </>
        )}
        {mode !== "login" && <p><Link className="text-accent hover:underline" href="/login">Back to sign in</Link></p>}
      </div>
    </>
  );
}
