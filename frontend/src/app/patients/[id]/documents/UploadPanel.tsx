"use client";

import { useState, useEffect, useRef, useCallback, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Upload,
  Camera,
  FileText,
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCw,
  Plus,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { retryDocument } from "@/lib/api";
import { refreshDocumentRun } from "@/lib/documentRun";

const CONCURRENCY = 4;
const ACCEPTED = ".pdf,.jpg,.jpeg,.png";

// a local key only: crypto.randomUUID is missing over plain http
let nextId = 0;

type Status = "pending" | "uploading" | "done" | "error";

type FileEntry = {
  id: string;
  files: File[]; // several only for camera pages joined into one Document (#486)
  name: string;
  status: Status;
  progress?: number; // 0–100 while uploading
  error?: string;
};

// XHR instead of fetch: fetch has no upload-progress events (issue #62)
function uploadFile(patientId: string, files: File[], onProgress: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/upload/${patientId}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let msg = `HTTP ${xhr.status}`;
      try { msg = JSON.parse(xhr.responseText).error || msg; } catch {}
      const err = new Error(msg) as Error & { status?: number };
      err.status = xhr.status;
      reject(err);
    };
    xhr.onerror = () => reject(new Error("network error"));
    const fd = new FormData();
    files.forEach((f) => fd.append("file", f));
    xhr.send(fd);
  });
}

// compact: once there are documents the list is the page, and the drop zone shrinks to one line above it
export function UploadPanel({ patientId, demoMode = false, compact = false }: { patientId: string; demoMode?: boolean; compact?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const t = useTranslations("DocumentsPage");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const startedRef = useRef(new Set<string>());
  // camera pages wait here until the family says the document is complete
  const [pages, setPages] = useState<{ id: string; file: File; url: string }[]>([]);

  function addPage(files: FileList | null) {
    const file = files?.[0];
    if (file) setPages((prev) => [...prev, { id: String(nextId++), file, url: URL.createObjectURL(file) }]);
    if (cameraRef.current) cameraRef.current.value = ""; // the same input fires again for the next page
  }

  function removePage(id: string) {
    setPages((prev) => {
      const gone = prev.find((p) => p.id === id);
      if (gone) URL.revokeObjectURL(gone.url);
      return prev.filter((p) => p.id !== id);
    });
  }

  function uploadPages() {
    pages.forEach((p) => URL.revokeObjectURL(p.url));
    const files = pages.map((p) => p.file);
    setEntries((prev) => [...prev, {
      id: String(nextId++), files, status: "pending",
      name: files.length > 1 ? t("photoDocument", { count: files.length }) : files[0].name,
    }]);
    setPages([]);
  }

  // Demo instances: visitors don't upload their own files — they replay the
  // pipeline with the bundled sample. A previous sample run is deleted first so
  // every visitor gets the full show (the backend refuses everything else by hash).
  async function startSampleUpload() {
    const { getDocuments, deleteDocument } = await import("@/lib/api");
    const existing = await getDocuments(patientId).catch(() => []);
    const dup = existing.find((d) => d.file_name === "sample-followup-letter.pdf");
    if (dup) await deleteDocument(dup.id).catch(() => {});
    const blob = await (await fetch("/demo-sample.pdf")).blob();
    addFiles([new File([blob], "sample-followup-letter.pdf", { type: "application/pdf" })]);
  }

  function addFiles(files: FileList | File[]) {
    const newEntries: FileEntry[] = Array.from(files).map((file) => ({
      id: String(nextId++),
      files: [file],
      name: file.name,
      status: "pending",
    }));
    setEntries((prev) => [...prev, ...newEntries]);
  }

  // Concurrent upload runner — picks up pending slots whenever entries change
  useEffect(() => {
    const pending = entries.filter(
      (e) => e.status === "pending" && !startedRef.current.has(e.id)
    );
    const uploading = entries.filter((e) => e.status === "uploading");
    const slots = CONCURRENCY - uploading.length;
    if (slots <= 0 || pending.length === 0) return;

    const toStart = pending.slice(0, slots);
    toStart.forEach((e) => startedRef.current.add(e.id));

    setEntries((prev) =>
      prev.map((e) =>
        toStart.some((s) => s.id === e.id) ? { ...e, status: "uploading" } : e
      )
    );

    toStart.forEach((entry) => {
      uploadFile(patientId, entry.files, (pct) =>
        setEntries((prev) =>
          prev.map((e) => (e.id === entry.id ? { ...e, progress: pct } : e))
        )
      )
        .then(() =>
          setEntries((prev) =>
            prev.map((e) => (e.id === entry.id ? { ...e, status: "done", progress: 100 } : e))
          )
        )
        .catch((err) =>
          setEntries((prev) =>
            prev.map((e) =>
              e.id === entry.id
                ? { ...e, status: "error", error: err?.status === 409 ? t("duplicateUpload") : String(err?.message ?? err) }
                : e
            )
          )
        );
    });
  }, [entries, patientId, t]);

  // A long upload shows up in the list as it goes, not only when the last file is through
  const doneCount = entries.filter((e) => e.status === "done").length;
  useEffect(() => {
    if (doneCount > 0 && doneCount % 5 === 0) router.refresh();
    // the status line and the sidebar hear of the run at once, not at their next round
    if (doneCount > 0) {
      refreshDocumentRun(patientId);
      window.dispatchEvent(new Event("oa:record-changed"));
    }
  }, [doneCount, router, patientId]);

  // Refresh document list once all uploads finish without errors
  useEffect(() => {
    if (entries.length === 0) return;
    const active = entries.filter(
      (e) => e.status === "pending" || e.status === "uploading"
    );
    const failed = entries.filter((e) => e.status === "error");
    if (active.length === 0 && failed.length === 0) {
      router.refresh();
    }
  }, [entries, router]);

  function retryFailed() {
    const failedIds = new Set(
      entries.filter((e) => e.status === "error").map((e) => e.id)
    );
    startedRef.current = new Set(
      [...startedRef.current].filter((id) => !failedIds.has(id))
    );
    setEntries((prev) =>
      prev.map((e) =>
        e.status === "error" ? { ...e, status: "pending", error: undefined } : e
      )
    );
  }

  function dismiss() {
    setEntries([]);
    startedRef.current.clear();
  }

  const done = entries.filter((e) => e.status === "done").length;
  const failed = entries.filter((e) => e.status === "error").length;
  const active = entries.filter(
    (e) => e.status === "pending" || e.status === "uploading"
  ).length;
  const total = entries.length;

  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(true);
  }, []);
  const onDragLeave = useCallback(() => setDragging(false), []);
  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files) addFiles(e.dataTransfer.files);
  }, []);

  if (demoMode) {
    return (
      <div className="space-y-3 mb-6">
        <button
          type="button"
          data-demo-action="sample-click"
          onClick={startSampleUpload}
          className="flex py-3 md:h-28 w-full flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-border px-4 cursor-pointer transition-colors select-none text-center hover:border-primary/50 hover:bg-muted/30"
        >
          <Upload className="h-7 w-7 text-muted-foreground shrink-0" />
          <span className="text-sm font-medium">{t("demoUploadButton")}</span>
          <span className="text-xs text-muted-foreground">{t("demoUploadHint")}</span>
        </button>
        {entries.length > 0 && (
          <div className="space-y-1">
            {entries.map((entry) => (
              <div key={entry.id} className="flex items-center gap-2">
                <StatusIcon status={entry.status} />
                <span className="truncate flex-1 text-xs text-muted-foreground">{entry.name}</span>
                {entry.status === "error" && (
                  <span className="text-xs text-destructive">{entry.error}</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3 mb-6">
      <div className="flex gap-2">
        <button
          type="button"
          data-guide="upload"
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
          onClick={() => inputRef.current?.click()}
          className={`flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 cursor-pointer transition-colors select-none text-center ${compact ? "" : "md:h-28 md:flex-col md:gap-1.5"} ${
            dragging
              ? "border-primary bg-primary/5"
              : "border-border hover:border-primary/50 hover:bg-muted/30"
          }`}
        >
          <Upload className={`size-5 text-muted-foreground shrink-0 ${compact ? "" : "md:size-7"}`} />
          {/* nothing to drag on a phone */}
          <span className="text-sm font-medium md:hidden">{t("uploadTitle")}</span>
          <span className="text-sm font-medium max-md:hidden">{t("dropHint")}</span>
          <span className="text-xs text-muted-foreground max-md:hidden">{t("fileTypes")}</span>
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPTED}
          className="hidden"
          onChange={(e) => e.target.files && addFiles(e.target.files)}
        />
        <button
          type="button"
          onClick={() => cameraRef.current?.click()}
          aria-label={t("takePhoto")}
          className={`flex size-12 flex-col items-center justify-center gap-1.5 rounded-xl border px-2 text-sm font-medium hover:bg-muted/50 transition-colors shrink-0 ${compact ? "" : "md:size-28"}`}
        >
          <Camera className="h-6 w-6" />
          {!compact && <span className="hidden sm:inline">{t("takePhoto")}</span>}
        </button>
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => addPage(e.target.files)}
        />
      </div>

      {pages.length > 0 && (
        <div className="rounded-xl border bg-card p-4 space-y-3">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {pages.map((p, i) => (
              <div key={p.id} className="relative shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local blob preview */}
                <img src={p.url} alt={t("pageN", { n: i + 1 })} className="h-24 w-18 rounded-md border object-cover" />
                <span className="absolute bottom-1 left-1 rounded bg-background/90 px-1 text-xs">{i + 1}</span>
                <button
                  type="button"
                  onClick={() => removePage(p.id)}
                  aria-label={t("removePage", { n: i + 1 })}
                  className="absolute -right-1.5 -top-1.5 flex size-6 items-center justify-center rounded-full border bg-background shadow-sm hover:bg-muted"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => cameraRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted/50"
            >
              <Plus className="size-4" />
              {t("addPage")}
            </button>
            <button
              type="button"
              onClick={uploadPages}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              <Upload className="size-4" />
              {t("uploadPages", { count: pages.length })}
            </button>
          </div>
        </div>
      )}

      {total > 0 && (
        <div className="rounded-xl border bg-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">
              {active > 0
                ? t("uploading", { done, total })
                : failed > 0
                ? t("uploadResult", { done, failed })
                : t("uploadedBackground", { total })}
            </span>
            <div className="flex items-center gap-3">
              {failed > 0 && active === 0 && (
                <button
                  onClick={retryFailed}
                  className="flex items-center gap-1 text-xs font-medium text-orange-600 hover:text-orange-500"
                >
                  <RefreshCw className="h-3 w-3" />
                  {t("retryFailed")}
                </button>
              )}
              {active === 0 && (
                <button
                  onClick={dismiss}
                  className="text-xs text-muted-foreground hover:text-foreground"
                >
                  {t("dismiss")}
                </button>
              )}
            </div>
          </div>

          {active === 0 && done > 0 && (
            <p className="text-xs text-muted-foreground">
              {t("processingHint")}{" "}
              {/* #328: the live progress is only in the documents list */}
              {!pathname.endsWith("/documents") && (
                <Link href={`/patients/${patientId}/documents`} className="font-medium text-primary hover:underline">
                  {t("seeProgress")}
                </Link>
              )}
            </p>
          )}

          <div className="space-y-1 max-h-40 overflow-y-auto">
            {entries.map((entry) => (
              <div key={entry.id} className="flex items-center gap-2">
                <StatusIcon status={entry.status} />
                <span className="truncate flex-1 text-xs text-muted-foreground">
                  {entry.name}
                </span>
                {entry.status === "uploading" && (
                  <span className="flex items-center gap-2 shrink-0">
                    <span className="h-1 w-20 rounded-full bg-muted overflow-hidden">
                      <span
                        className="block h-full bg-primary transition-all"
                        style={{ width: `${entry.progress ?? 0}%` }}
                      />
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground w-8 text-right">
                      {entry.progress ?? 0}%
                    </span>
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StatusIcon({ status }: { status: Status }) {
  switch (status) {
    case "done":
      return <CheckCircle2 className="h-3.5 w-3.5 text-green-500 shrink-0" />;
    case "error":
      return <XCircle className="h-3.5 w-3.5 text-destructive shrink-0" />;
    case "uploading":
      return (
        <Loader2 className="h-3.5 w-3.5 text-primary animate-spin shrink-0" />
      );
    default:
      return <FileText className="h-3.5 w-3.5 text-muted-foreground shrink-0" />;
  }
}

export function RetryButton({ docId }: { docId: string }) {
  const t = useTranslations("DocumentsPage");
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function retry() {
    startTransition(async () => {
      await retryDocument(docId);
      router.refresh();
    });
  }

  return (
    <button
      onClick={retry}
      disabled={pending}
      className="inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium text-orange-600 hover:bg-orange-50 dark:hover:bg-orange-950/20 disabled:opacity-50 transition-colors"
    >
      <RefreshCw className={`h-4 w-4 ${pending ? "animate-spin" : ""}`} />
      {pending ? t("retrying") : t("retry")}
    </button>
  );
}

export function RetryAllButton({ failedDocIds }: { failedDocIds: string[] }) {
  const t = useTranslations("DocumentsPage");
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function retryAll() {
    startTransition(async () => {
      await Promise.all(failedDocIds.map((id) => retryDocument(id)));
      router.refresh();
    });
  }

  return (
    <button
      onClick={retryAll}
      disabled={pending}
      className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium text-orange-600 hover:bg-orange-50 dark:hover:bg-orange-950/20 disabled:opacity-50 transition-colors"
    >
      <RefreshCw className="h-3.5 w-3.5" />
      {pending ? t("retrying") : t("retryCount", { count: failedDocIds.length })}
    </button>
  );
}
