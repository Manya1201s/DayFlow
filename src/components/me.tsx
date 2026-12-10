"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Preferences, Profile } from "@/lib/services/common";

export interface Me { email: string; profile: Profile; preferences: Preferences }

const MeContext = createContext<Me | null>(null);

export function MeProvider({ me, children }: { me: Me; children: ReactNode }) {
  return <MeContext.Provider value={me}>{children}</MeContext.Provider>;
}

export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe outside the app shell");
  return me;
}

export function applyTheme(theme: "system" | "light" | "dark") {
  localStorage.setItem("df-theme", theme);
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  if (dark) document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
}
