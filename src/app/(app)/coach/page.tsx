import type { Metadata } from "next";
import { CoachView } from "./view";

export const metadata: Metadata = { title: "Coach" };

export default function Page() {
  return <CoachView />;
}
