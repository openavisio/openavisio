import { AppLayout } from "@/components/layout/AppLayout";
import { getDocumentDetail, getPatient } from "@/lib/api";
import { Breadcrumb } from "@/components/Breadcrumb";
import { notFound, redirect } from "next/navigation";
import { VerifyForm } from "./VerifyForm";
import { AiNotice } from "@/components/AiNotice";
import { getTranslations } from "next-intl/server";

export default async function VerifyPage({ params }: { params: Promise<{ id: string; docId: string }> }) {
  const { id, docId } = await params;
  const [patient, doc, t] = await Promise.all([
    getPatient(id).catch(() => null),
    getDocumentDetail(docId).catch(() => null),
    getTranslations(),
  ]);

  if (!doc) notFound();
  if (!doc.extraction_json) redirect(`/patients/${id}/documents/${docId}`);

  return (
    <AppLayout>
      <Breadcrumb
        crumbs={[
          { label: t("Patient.Documents"), href: `/patients/${id}/documents` },
          { label: doc.file_name || t("DocDetail.document"), href: `/patients/${id}/documents/${docId}` },
        ]}
        current={t("DocDetail.reviewCta")}
      />

      <VerifyForm docId={docId} patientId={id} extractionJson={doc.extraction_json} contentType={doc.content_type ?? ""} extractedText={doc.extracted_text ?? null} birthDate={patient?.birth_date ?? null} />
      <AiNotice />

    </AppLayout>
  );
}
