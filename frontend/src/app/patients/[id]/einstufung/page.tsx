import { AppLayout } from "@/components/layout/AppLayout";
import { getEinstufungen, getEinstufungScale, getFeststellungen, getPatient } from "@/lib/api";
import { getTranslations } from "next-intl/server";
import { Breadcrumb } from "@/components/Breadcrumb";
import { AlertCircle } from "lucide-react";
import { AddEinstufungPanel } from "./AddEinstufungPanel";
import { EinstufungView } from "./EinstufungView";
import { FeststellungSection } from "./FeststellungSection";
import { AiNotice } from "@/components/AiNotice";

export default async function EinstufungPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await getTranslations("Einstufung");
  // one round trip, like the expenses page: serialising these pushed first paint
  const [patient, data] = await Promise.all([
    getPatient(id).catch(() => null),
    Promise.all([getEinstufungen(id), getEinstufungScale(id), getFeststellungen(id)]).catch(() => null),
  ]);
  const fetchError = data === null;
  const [rows, scale, feststellungen] = data ?? [[], null, []];

  if (!patient) {
    return (
      <AppLayout>
        <div className="text-center py-12 text-muted-foreground">{t("NotFound")}</div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <Breadcrumb
        crumbs={[{ label: `${patient.given_name} ${patient.family_name}`, href: `/patients/${id}` }]}
        current={t("Title")}
        className="mb-6"
      />
      {/* ADR 065: the GdB sits beside the Pflegegrad, each with its own history */}
      <AddEinstufungPanel patientId={id}>
        <h2 className="text-lg font-semibold">{t("SectionTitle")}</h2>
      </AddEinstufungPanel>

      {fetchError ? (
        <div className="flex items-center gap-2 rounded-lg bg-destructive/10 text-destructive px-4 py-3 text-sm">
          <AlertCircle className="size-4 shrink-0" />
          {t("LoadError")}
        </div>
      ) : (
        <>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("Empty")}</p>
          ) : (
            <EinstufungView rows={rows} scale={scale} />
          )}
          <div className="mt-10">
            <FeststellungSection patientId={id} rows={feststellungen} />
          </div>
        </>
      )}
      {(rows.length > 0 || feststellungen.length > 0) && <AiNotice />}
    </AppLayout>
  );
}
