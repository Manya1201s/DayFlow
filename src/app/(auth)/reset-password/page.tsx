import type { Metadata } from "next";
import { AuthForm } from "@/components/auth-form";

export const metadata: Metadata = { title: "New password" };

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  return <AuthForm mode="reset" token={(await searchParams).token ?? null} />;
}
