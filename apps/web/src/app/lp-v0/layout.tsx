import type { ReactNode } from "react";
import { Net } from "./Net";

// Round 10: only the net under the page (Net.tsx).
export default function Layout({ children }: { children: ReactNode }) {
  return <Net>{children}</Net>;
}
