import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import type { ReactNode } from "react";

import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Synapse v2.1 — Autonomous Scientific Research & Synthesis Workbench",
  description:
    "Auditable multi-agent literature synthesis with HITL source curation, Hybrid pgvector RAG, and deterministic citation verification.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable} dark`}>
      <body className="min-h-screen bg-[#090d14] font-sans text-slate-100 antialiased selection:bg-cyan-500/25 selection:text-cyan-100">
        {children}
      </body>
    </html>
  );
}