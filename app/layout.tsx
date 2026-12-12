import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const sans = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Verdict: evidence-backed triage for security findings",
  description:
    "Verdict's agent checks every disputed scanner finding against the code, cites the lines, and leaves the decision to AppSec. Billed per finding reviewed, never twice, on Stripe.",
  openGraph: {
    title: "Verdict: every disputed finding, settled with evidence",
    description:
      "AI prepares the case with quoted code evidence. AppSec decides. Billed per finding on Stripe, refunded when the agent is proved wrong.",
    type: "website",
  },
};

export const viewport: Viewport = { themeColor: "#0a2540" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
