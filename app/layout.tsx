import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Verdict: AI triage for security findings",
  description:
    "AI prepares every false-positive case with evidence. Your AppSec engineer approves it in minutes. Billed per AV ID reviewed.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
