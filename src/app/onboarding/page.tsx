import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Onboarding } from "@/components/onboarding";
import { getUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { ensureProfile, getPreferences } from "@/lib/services/common";

export const metadata: Metadata = { title: "Set up your day" };
export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await getUser();
  if (!user) redirect("/login");
  const db = await getDb();
  const data = await db.asUser(user.id, async (q) => {
    const ctx = { q, userId: user.id, now: new Date() };
    return { profile: await ensureProfile(ctx), preferences: await getPreferences(ctx) };
  });
  if (data.profile.onboarded_at) redirect("/dashboard");
  return <Onboarding name={data.profile.name} preferences={data.preferences} />;
}
