import type { Metadata } from "next";
import { FocusView } from "./view";

export const metadata: Metadata = { title: "Focus" };

export default function Page() {
  return <FocusView />;
}
