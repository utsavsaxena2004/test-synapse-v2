import type { Metadata } from "next";

import { PublicReportView } from "@/components/PublicReportView";

export const metadata: Metadata = {
  title: "Shared Research Dossier — Synapse v2.1",
  description:
    "Read-only verified scientific research dossier with interactive citation provenance and BibTeX export.",
};

interface PublicReportPageProps {
  params: Promise<{ id: string }>;
}

export default async function PublicReportPage({ params }: PublicReportPageProps) {
  const { id } = await params;
  return <PublicReportView reportId={id} />;
}
