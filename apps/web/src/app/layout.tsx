import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import { fontFaces } from "@/editor/fonts";
import "@/editor/styles.css";

export const metadata: Metadata = {
  title: "Wavmo",
  icons: { icon: "/wavmo.svg" },
  description: "Write, draw and revise in one document. Choose how it reads when you're ready to share.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
};

export default function RootLayout({children}: {children: React.ReactNode}) {
  return (
    <html lang="en">
      <head>
        <style dangerouslySetInnerHTML={{ __html: fontFaces }} />
        <style>{".prose::highlight(wavmo-passage) { background-color:color-mix(in srgb,var(--accent) 22%, transparent); }"}</style>
      </head>
      <body>
        <div id="root">{children}</div>
        {process.env.VERCEL && <Analytics />}
      </body>
    </html>
  );
}
