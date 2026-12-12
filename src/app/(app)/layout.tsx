import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getUser } from "@/lib/auth";
import { config } from "@/lib/config";
import { getDb } from "@/lib/db";
import { ensureProfile, getPreferences } from "@/lib/services/common";

export const dynamic = "force-dynamic";

/** Every page in this group requires a signed-in, onboarded user. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser();
  if (!user) redirect("/login");
  const db = await getDb();
  const me = await db.asUser(user.id, async (q) => {
    const ctx = { q, userId: user.id, now: new Date() };
    return { email: user.email, profile: await ensureProfile(ctx), preferences: await getPreferences(ctx) };
  });
  if (!me.profile.onboarded_at) redirect("/onboarding");
  return <AppShell me={me} mode={config.mode}>{children}</AppShell>;
}
