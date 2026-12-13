import type { Metadata } from "next";
import { Playground } from "./Playground";
import "./playground.css";

export const metadata: Metadata = {
  title: "Design playground · Wavmo",
  robots: { index: false },
};

export default function Design() {
  return <Playground />;
}
