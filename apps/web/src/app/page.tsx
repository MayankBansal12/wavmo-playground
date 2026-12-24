import type { Metadata } from "next";
import LandingPage, { metadata as landing } from "./lp-v0/page";
import { Net } from "./lp-v0/Net";

// File-based social images belong to /lp-v0. Reuse them on the homepage.
const image = {
  url: "/lp-v0/opengraph-image.jpg",
  width: 1200,
  height: 630,
  alt: "Wavmo — an editor that makes you want to write",
};
export const metadata: Metadata = {
  ...landing,
  metadataBase: new URL("https://" + (process.env.VERCEL_PROJECT_PRODUCTION_URL || "docs.mayank.fyi")),
  openGraph: { ...landing.openGraph, images: [image] },
  twitter: { ...landing.twitter, images: [image] },
};

export default function Home() {
  return <Net><LandingPage /></Net>;
}
