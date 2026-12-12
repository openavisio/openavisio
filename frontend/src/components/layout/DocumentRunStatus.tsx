"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { CheckCircle2, ChevronRight, Loader2, X } from "lucide-react";
import { dismissDocumentRun, isWatchedRun, useDocumentRun } from "@/lib/documentRun";

// On every screen of a Patient: how far the uploads are while they run, and what came
// of them once they are through. Without it a hundred letters were being read and
// nothing outside the documents list said so.
export function DocumentRunStatus() {
  const t = useTranslations("DocumentRun");
  const pathname = usePathname();
  const m = pathname.match(/^\/patients\/([^/]+)(\/[^/]+)?/);
  const patientId = m && m[1] !== "new" ? m[1] : null;
  const run = useDocumentRun(patientId);
  if (!patientId || !run || run.total === 0) return null;

  const documents = `/patients/${patientId}/documents`;
  if (run.in_progress > 0) {
    // the documents page has the full panel
    if (m?.[2] === "/documents") return null;
    return (
      <Link
        href={documents}
        className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-sm transition-colors hover:bg-primary/10"
      >
        <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
        <span className="min-w-0 truncate font-medium">{t("progress", { done: run.done, total: run.total })}</span>
        <span className="h-1.5 min-w-12 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
          <span className="block h-full rounded-full bg-primary transition-all" style={{ width: `${(run.done / run.total) * 100}%` }} />
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      </Link>
    );
  }

  // through: said once, to the browser that saw the run begin, until it is closed
  if (!isWatchedRun(patientId)) return null;
  return (
    <div className="flex items-center gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm" role="status">
      <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
      <p className="min-w-0 flex-1">
        <span className="font-medium">{t("finished", { count: run.total })}</span>
        {run.to_review > 0 && <span className="text-muted-foreground">{" · "}{t("toReview", { count: run.to_review })}</span>}
        {run.failed > 0 && <span className="text-destructive">{" · "}{t("failed", { count: run.failed })}</span>}
      </p>
      <Link
        href={documents}
        onClick={() => dismissDocumentRun(patientId)}
        className="shrink-0 font-medium text-primary hover:underline"
      >
        {t("open")}
      </Link>
      <button
        onClick={() => dismissDocumentRun(patientId)}
        aria-label={t("dismiss")}
        className="inline-flex size-7 min-h-0 min-w-0 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

/** Beside "Documents" in the sidebar: a spinner and how many are still being read. */
export function DocumentRunBadge({ patientId, dot = false }: { patientId: string; dot?: boolean }) {
  const t = useTranslations("DocumentRun");
  const run = useDocumentRun(patientId);
  if (!run || run.in_progress === 0) return null;
  // collapsed to icons there is room for a dot, not for a number
  if (dot) return <span className="absolute right-1 top-1 size-2 animate-pulse rounded-full bg-primary" title={t("inProgress", { count: run.in_progress })} />;
  return (
    <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs tabular-nums text-primary" title={t("inProgress", { count: run.in_progress })}>
      <Loader2 className="size-3 animate-spin" />
      {run.in_progress}
    </span>
  );
}
