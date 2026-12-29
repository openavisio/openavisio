"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useIsMobile } from "@/hooks/use-mobile";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useLocale, useTranslations } from "next-intl";
import {
  FileText, ClipboardCheck, Eye, Search, X, Download, Loader2,
  LayoutGrid, LayoutList, SlidersHorizontal, Table2, ChevronDown, ChevronRight,
  ArrowLeft, Folder, Link2, RefreshCw, Trash2,
  ArrowDownWideNarrow, ArrowUpDown, ArrowUpNarrowWide, Building2, CalendarDays, CheckCheck, Layers,
} from "lucide-react";
import { getDocumentNovelty, getDocuments, retryDocument, type S } from "@/lib/api";
import { refreshDocumentRun, useDocumentRun } from "@/lib/documentRun";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDate, statusBadgeColor } from "@/lib/utils";
import { RetryButton } from "./UploadPanel";
import { FavoriteButton } from "./FavoriteButton";
import { DeleteDocumentButton } from "./[docId]/DeleteDocumentButton";
import { deleteDocumentAction } from "./[docId]/actions";
import { ShareLinkCreator } from "./ShareLinkCreator";

type Doc = S<"DocumentDto">;

const RANGES = { "3m": 91, "12m": 365, all: Infinity } as const;
type RangeKey = keyof typeof RANGES;

// Every non-terminal pipeline status set by backend/app/workers/pipeline.py.
// Miss one and the poll stops mid-run, leaving the row stuck until a manual
// reload. Terminal: completed, failed.
const IN_PROGRESS = new Set([
  "pending", "ocr_processing", "ocr_done", "classifying", "classified", "extracting", "extracted", "embedding",
]);

// the statuses in which a stage is actually at work on the letter
const RUNNING = new Set(["ocr_processing", "classifying", "extracting", "embedding"]);

// One colour per Correspondent, so "the fifth SPZ report" is visible at a glance
const CORRESPONDENT_COLORS = [
  { dot: "bg-sky-500", border: "border-l-sky-500", top: "border-t-sky-500" },
  { dot: "bg-emerald-500", border: "border-l-emerald-500", top: "border-t-emerald-500" },
  { dot: "bg-violet-500", border: "border-l-violet-500", top: "border-t-violet-500" },
  { dot: "bg-amber-500", border: "border-l-amber-500", top: "border-t-amber-500" },
  { dot: "bg-rose-500", border: "border-l-rose-500", top: "border-t-rose-500" },
  { dot: "bg-teal-500", border: "border-l-teal-500", top: "border-t-teal-500" },
  { dot: "bg-orange-500", border: "border-l-orange-500", top: "border-t-orange-500" },
  { dot: "bg-indigo-500", border: "border-l-indigo-500", top: "border-t-indigo-500" },
];
type CorrespondentColor = (typeof CORRESPONDENT_COLORS)[number];
const NO_CORRESPONDENT: CorrespondentColor = { dot: "bg-muted-foreground/40", border: "border-l-border", top: "border-t-border" };

// The letterhead name varies from letter to letter: a department after the comma,
// "– Pflegekasse", the legal form. Dropping those joins most variants of one Correspondent.
function correspondentOf(doc: Doc): string {
  return simplifyCorrespondent(doc.correspondent?.name || doc.detected_provider || doc.insights?.provider || "");
}
function simplifyCorrespondent(raw: string): string {
  return raw.split(",")[0].split(/\s[–-]\s/)[0].replace(/\s+(gGmbH|GmbH|gAG|AG|e\.\s?V\.|mbH)$/i, "").trim();
}

// Colours by how many letters a Correspondent has, so the most frequent eight never share one.
function correspondentColors(docs: Doc[]): (d: Doc) => CorrespondentColor {
  const count = new Map<string, number>();
  docs.forEach((d) => { const s = correspondentOf(d); if (s) count.set(s, (count.get(s) ?? 0) + 1); });
  const rank = new Map([...count.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([s], i) => [s, i]));
  return (d) => {
    const i = rank.get(correspondentOf(d));
    return i === undefined ? NO_CORRESPONDENT : CORRESPONDENT_COLORS[i % CORRESPONDENT_COLORS.length];
  };
}
export type Novelty = {
  new: { diagnoses: number; medications: number; observations: number };
  known: number;
  repeats: { id: string; label: string | null; issued_date: string | null } | null;
};
// A per-viewer choice kept in this browser; the first value is the default.
const remembered = new Set<() => void>();
function subscribeRemembered(cb: () => void) {
  remembered.add(cb);
  window.addEventListener("storage", cb);
  return () => { remembered.delete(cb); window.removeEventListener("storage", cb); };
}
function readRemembered(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function useRemembered<T extends string>(key: string, values: readonly T[], fallback: T = values[0]): [T, (v: T) => void] {
  const stored = useSyncExternalStore(subscribeRemembered, () => readRemembered(key), () => null);
  const value = values.includes(stored as T) ? (stored as T) : fallback;
  const set = (v: T) => {
    try { localStorage.setItem(key, v); } catch {}
    remembered.forEach((cb) => cb());
  };
  return [value, set];
}

function NoveltyLine({ n }: { n?: Novelty | null }) {
  const locale = useLocale();
  const t = useTranslations("DocumentsPage");
  if (n === undefined) return null;
  // null: still loading; a bar where the line will be, not a skeleton for the whole card
  if (n === null) return <span className="block h-3 w-40 animate-pulse rounded bg-muted" aria-hidden />;
  const parts = [
    n.new.diagnoses && t("newDiagnoses", { count: n.new.diagnoses }),
    n.new.medications && t("newMedications", { count: n.new.medications }),
    n.new.observations && t("newObservations", { count: n.new.observations }),
  ].filter(Boolean);
  const repeats = n.repeats && t("repeats", {
    label: simplifyCorrespondent(n.repeats.label ?? "") || "?", date: n.repeats.issued_date ? formatDate(n.repeats.issued_date, locale) : "",
  });
  if (!parts.length && !n.known) return null;
  return (
    <p className="text-xs">
      {parts.length ? (
        <span className="font-medium text-emerald-700 dark:text-emerald-400">{t("newPrefix")} {parts.join(", ")}</span>
      ) : (
        <span className="font-medium text-muted-foreground">{t("nothingNew")}</span>
      )}
      {repeats && <span className="text-muted-foreground">{" · "}{repeats}</span>}
    </p>
  );
}

// A caregiver-readable heading. The file name is often a scanner artefact
// ("img20240405_08273634.pdf"), so it is the last resort, not the first.
function docTitle(doc: Doc, t: (k: string) => string, tc: { (k: string): string; has(k: string): boolean }): string {
  if (doc.type) return doc.type;
  if (doc.document_classification && tc.has(`class_${doc.document_classification}`)) {
    return tc(`class_${doc.document_classification}`);
  }
  return doc.description || doc.file_name || t("unnamed");
}

// From this many documents on the list opens compact: a table, older years folded.
const COMPACT_FROM = 30;

const at = (iso: string) => new Date(iso).getTime();

// There is no Batch (ADR 008). A run is what is still in the pipeline plus what was
// uploaded just before it, reaching back while two uploads lie under half an hour apart.
const RUN_GAP_MS = 30 * 60_000;
function currentRun(docs: Doc[], active: Doc[]): Doc[] {
  let start = Math.min(...active.map((d) => at(d.created_at)));
  for (const d of [...docs].sort((a, b) => at(b.created_at) - at(a.created_at))) {
    if (at(d.created_at) >= start) continue;
    if (start - at(d.created_at) > RUN_GAP_MS) break;
    start = at(d.created_at);
  }
  return docs.filter((d) => at(d.created_at) >= start);
}

// The GPU stages take one document at a time (#152), so the pace of the last few is
// the pace of the rest. The median gap, since a person verifying a letter touches it too.
function minutesLeft(run: Doc[], waiting: number): number | null {
  const ends = run
    .filter((d) => !IN_PROGRESS.has(d.processing_status) && d.updated_at)
    .map((d) => at(d.updated_at!))
    .sort((a, b) => b - a)
    .slice(0, 8);
  if (ends.length < 4) return null;
  const gaps = ends.slice(0, -1).map((e, i) => e - ends[i + 1]).sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  return Math.max(1, Math.round((median * waiting) / 60_000));
}

// One bar for the whole run instead of a spinner on every card: how far, how long
// still, which letter right now. The queue itself waits folded underneath.
function ProcessingPanel({ docs, active, patientId, title }: { docs: Doc[]; active: Doc[]; patientId: string; title: (d: Doc) => string }) {
  const locale = useLocale();
  const t = useTranslations("DocumentsPage");
  const [open, setOpen] = useState(false);
  const run = currentRun(docs, active);
  const done = run.length - active.length;
  const failed = run.filter((d) => d.processing_status === "failed").length;
  const left = minutesLeft(run, active.length);
  // between two stages a letter waits for its turn at the GPU, oldest first (ADR 067)
  const started = (d: Doc) => RUNNING.has(d.processing_status) && !!d.pipeline_stage;
  const queue = [...active].sort((a, b) => Number(started(b)) - Number(started(a)) || at(a.created_at) - at(b.created_at));
  const current = queue.find(started);
  // what just came out, newest first: the run is seen to deliver while it is still going
  const finished = run
    .filter((d) => !IN_PROGRESS.has(d.processing_status) && d.updated_at)
    .sort((a, b) => at(b.updated_at!) - at(a.updated_at!))
    .slice(0, 5);
  const stage = (d: Doc) => (started(d) ? t(`stage_${d.pipeline_stage}`) : t("runQueued"));
  return (
    <section className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4" aria-live="polite">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="flex items-center gap-2 font-medium">
          <Loader2 className="size-4 shrink-0 animate-spin self-center text-primary" />
          {t("runProgress", { done, total: run.length })}
          {failed > 0 && <span className="text-sm font-normal text-destructive">{t("runFailed", { count: failed })}</span>}
        </p>
        <p className="text-sm text-muted-foreground">
          {left === null ? t("runEstimating")
            : left < 60 ? t("runLeftMin", { min: left })
            : t("runLeftHours", { h: Math.floor(left / 60), min: left % 60 })}
        </p>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar" aria-valuemin={0} aria-valuemax={run.length} aria-valuenow={done}
      >
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(done / run.length) * 100}%` }} />
      </div>
      <p className="truncate text-sm text-muted-foreground">
        {current ? t("runCurrent", { name: current.file_name || t("unnamed"), stage: stage(current) }) : t("runWaiting")}
      </p>
      {finished.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("runFinished")}</p>
          <ul className="divide-y rounded-lg border bg-card text-sm">
            {finished.map((d) => (
              <li key={d.id}>
                <Link href={`/patients/${patientId}/documents/${d.id}`} className="flex items-center gap-2 px-3 py-1.5 hover:bg-muted/50">
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium">{correspondentOf(d) || t("unknownCorrespondent")}</span>
                    <span className="text-muted-foreground">{" · "}{title(d)}</span>
                  </span>
                  <span className={`shrink-0 text-xs ${d.processing_status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>
                    {d.processing_status === "failed" ? t("failed") : d.issued_date ? formatDate(d.issued_date, locale) : t("noDate")}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <button
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="inline-flex min-h-0 items-center gap-1 font-medium text-primary hover:underline"
        >
          {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          {t("runQueue", { count: active.length })}
        </button>
        <span>{t("runBackground")}</span>
      </div>
      {open && (
        <ul className="max-h-56 divide-y overflow-y-auto rounded-lg border bg-card text-sm">
          {queue.map((d) => (
            <li key={d.id} className="flex items-center gap-2 px-3 py-1.5">
              <FileText className="size-3.5 shrink-0 text-muted-foreground" />
              <Link href={`/patients/${patientId}/documents/${d.id}`} className="min-w-0 flex-1 truncate hover:underline">
                {d.file_name || t("unnamed")}
              </Link>
              <span className={`shrink-0 text-xs ${started(d) ? "text-primary" : "text-muted-foreground"}`}>{stage(d)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type SortKey = "doc" | "added";

function docDate(doc: Doc, sortBy: SortKey = "doc"): Date {
  return new Date(sortBy === "added" ? doc.created_at : (doc.issued_date ?? doc.created_at));
}

const STATUSES = {
  all: () => true,
  review: (d: Doc) => d.verification_status === "extracted",
  failed: (d: Doc) => d.processing_status === "failed",
  favs: (d: Doc) => !!d.is_favorite,
} as const;
type StatusKey = keyof typeof STATUSES;

// A year, a Correspondent or "no date": folded to a heading, with its months inside
type Section = { key: string; label: string; count: number; groups: { label: string | null; docs: Doc[] }[] };

// Whoever works through the letters one by one comes back from each to the same
// list: same filters, same order, same open sections, at the letter they left.
// Kept per tab and per Patient (sessionStorage), so a new visit starts fresh.
type SavedView = {
  q?: string; type?: string; corr?: string; range?: RangeKey; sortBy?: SortKey; oldestFirst?: boolean;
  status?: StatusKey; toggled?: Record<string, boolean>; openFolder?: string | null; last?: string | null;
};
// read once per visit of the list: what the list writes while it is open must not feed back into it
const savedViews = new Map<string, string | null>();
const noStore = () => () => {};
function readSavedView(key: string): string | null {
  if (!savedViews.has(key)) {
    try { savedViews.set(key, sessionStorage.getItem(key)); } catch { savedViews.set(key, null); }
  }
  return savedViews.get(key) ?? null;
}
function parseSavedView(raw: string | null | undefined): SavedView {
  try { return (raw && JSON.parse(raw)) || {}; } catch { return {}; }
}

export function DocumentsExplorer(props: { patientId: string; initialDocuments: Doc[] }) {
  const viewKey = `docs-view:${props.patientId}`;
  // undefined while the server's HTML is being hydrated: the server cannot know the tab's memory
  const raw = useSyncExternalStore(noStore, () => readSavedView(viewKey), () => undefined);
  useEffect(() => () => { savedViews.delete(viewKey); }, [viewKey]);
  return <Explorer key={raw ? "restored" : "fresh"} {...props} viewKey={viewKey} saved={parseSavedView(raw)} canSave={raw !== undefined} />;
}

function Explorer({
  patientId,
  initialDocuments,
  viewKey,
  saved,
  canSave,
}: {
  patientId: string;
  initialDocuments: Doc[];
  viewKey: string;
  saved: SavedView;
  canSave: boolean;
}) {
  const t = useTranslations("DocumentsPage");
  const tc = useTranslations("DocDetail");  // class_* labels live with the detail page
  const locale = useLocale();
  // the whole list, and next to it the hits of a content search; the run panel counts on the whole
  const [all, setAll] = useState<Doc[]>(initialDocuments);
  const [hits, setHits] = useState<Doc[] | null>(null);
  const docs = hits ?? all;
  const [q, setQ] = useState(saved.q ?? "");
  const [type, setType] = useState(saved.type ?? "");
  const [corr, setCorr] = useState(saved.corr ?? "");
  const [range, setRange] = useState<RangeKey>(saved.range ?? "all");
  const [sortBy, setSortBy] = useState<SortKey>(saved.sortBy ?? "doc");
  // newest first unless the viewer turns the list around
  const [oldestFirst, setOldestFirst] = useState(Boolean(saved.oldestFirst));
  const [status, setStatus] = useState<StatusKey>(saved.status ?? "all");
  // sections the viewer opened or folded by hand; the rest follow the default
  const [toggled, setToggled] = useState<Record<string, boolean>>(saved.toggled ?? {});
  // by Correspondent the list is folders: one is opened at a time
  const [openFolder, setOpenFolder] = useState<string | null>(saved.openFolder ?? null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const sel: Selection = {
    has: (id) => picked.has(id),
    toggle: (id) => setPicked((prev) => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; }),
  };
  const [filtersOpen, setFiltersOpen] = useState(false);

  const returnTo = saved.last ?? null;
  useEffect(() => {
    if (!canSave) return;
    try {
      const last = parseSavedView(sessionStorage.getItem(viewKey)).last ?? null;
      sessionStorage.setItem(viewKey, JSON.stringify({ q, type, corr, range, sortBy, oldestFirst, status, toggled, openFolder, last }));
    } catch {}
  }, [canSave, viewKey, q, type, corr, range, sortBy, oldestFirst, status, toggled, openFolder]);
  const rememberDocument = (e: React.MouseEvent) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>("[data-doc-id]")?.dataset.docId;
    if (!id) return;
    try {
      sessionStorage.setItem(viewKey, JSON.stringify({ ...parseSavedView(sessionStorage.getItem(viewKey)), last: id }));
    } catch {}
  };
  // once the restored list is on the page, bring the letter back into view and mark it briefly
  useEffect(() => {
    if (!returnTo) return;
    const row = document.querySelector<HTMLElement>(`[data-doc-id="${CSS.escape(returnTo)}"]`);
    if (!row) return;
    row.scrollIntoView({ block: "center" });
    row.setAttribute("data-returned", "");
    const timer = setTimeout(() => row.removeAttribute("data-returned"), 2500);
    return () => clearTimeout(timer);
  }, [returnTo]);
  // loaded after the list: it waits on the model's grouping, the list must not
  const [novelty, setNovelty] = useState<Record<string, Novelty> | null>(null);
  useEffect(() => {
    getDocumentNovelty(patientId).then(setNovelty).catch(() => setNovelty({}));
  }, [patientId]);
  const [chosenView, setView] = useRemembered("docs.view", ["cards", "table", "preview"] as const, initialDocuments.length >= COMPACT_FROM ? "table" : "cards");
  const [groupBy, setGroupBy] = useRemembered("docs.groupBy", ["month", "correspondent"] as const);
  const router = useRouter();
  const isMobile = useIsMobile();
  // a table squeezed to a phone's width helps nobody; there it is cards or preview
  const view = isMobile && chosenView === "table" ? "cards" : chosenView;
  const [searching, setSearching] = useState(false);
  const qRef = useRef(q);
  useEffect(() => { qRef.current = q; }, [q]);

  // server refresh (upload finished → router.refresh) replaces the base list
  const [base, setBase] = useState(initialDocuments);
  if (base !== initialDocuments) {
    setBase(initialDocuments);
    setAll(initialDocuments);
  }

  // content search: debounced round-trip to the backend `q` filter
  useEffect(() => {
    const trimmed = q.trim();
    const handle = setTimeout(() => {
      if (!trimmed) { setHits(null); setSearching(false); return; }
      getDocuments(patientId, { q: trimmed })
        .then((d) => { if (qRef.current === q) setHits(d); })
        .catch(() => {})
        .finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(handle);
  }, [q, patientId]);

  // live processing status: poll while any document is still in the pipeline
  const active = useMemo(() => all.filter((d) => IN_PROGRESS.has(d.processing_status)), [all]);
  const hasActive = active.length > 0;
  const reload = useCallback(() => {
    getDocuments(patientId).then(setAll).catch(() => {});
    const trimmed = qRef.current.trim();
    if (trimmed) getDocuments(patientId, { q: trimmed }).then((d) => { if (qRef.current.trim() === trimmed) setHits(d); }).catch(() => {});
  }, [patientId]);
  // The whole list is dear: every letter's insights are decrypted for it. So it is fetched
  // when the run's counts move (the cheap poll every screen shares), not every five seconds.
  const run = useDocumentRun(patientId);
  const runCounts = run ? `${run.total}:${run.done}:${run.failed}` : "";
  const seenCounts = useRef("");
  useEffect(() => {
    // the first counts describe the list the server just rendered
    if (runCounts && seenCounts.current && seenCounts.current !== runCounts) reload();
    if (runCounts) seenCounts.current = runCounts;
  }, [runCounts, reload]);
  useEffect(() => {
    if (!hasActive) return;
    // a retry or an upload started something: the shared poll should not wait out its idle round
    refreshDocumentRun(patientId);
    // between two letters only the stage moves; a slow round keeps "now: …" roughly true
    const id = setInterval(reload, 20_000);
    return () => clearInterval(id);
  }, [hasActive, patientId, reload]);

  // a letter joins the list once it is read: before that it has neither Correspondent nor date
  const settled = useMemo(() => docs.filter((d) => !IN_PROGRESS.has(d.processing_status)), [docs]);

  // #199: the pipeline's class, not the free-text title, so a renamed document stays filterable
  const types = useMemo(() => {
    const m = new Map<string, number>();
    settled.forEach((d) => d.document_classification && m.set(d.document_classification, (m.get(d.document_classification) ?? 0) + 1));
    const label = (c: string) => (tc.has(`class_${c}`) ? tc(`class_${c}`) : c);
    return [...m.entries()].map(([c, n]) => [c, label(c), n] as const).sort((a, b) => a[1].localeCompare(b[1]));
  }, [settled, tc]);

  const correspondents = useMemo(() => {
    const m = new Map<string, { name: string; count: number }>();
    settled.forEach((d) => {
      if (!d.correspondent) return;
      const e = m.get(d.correspondent.id);
      m.set(d.correspondent.id, { name: d.correspondent.name, count: (e?.count ?? 0) + 1 });
    });
    return [...m.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name));
  }, [settled]);

  const [now] = useState(() => Date.now());
  const cutoff = now - RANGES[range] * 86_400_000;
  const filtered = settled.filter(
    (d) =>
      (!type || d.document_classification === type) &&
      (!corr || d.correspondent?.id === corr) &&
      (range === "all" || docDate(d, sortBy).getTime() >= cutoff) &&
      STATUSES[status](d)
  );

  const monthFmt = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" });
  const sections: Section[] = [];
  const colorOf = correspondentColors(settled);
  const sorted = [...filtered].sort((a, b) => (docDate(b, sortBy).getTime() - docDate(a, sortBy).getTime()) * (oldestFirst ? -1 : 1));
  if (groupBy === "correspondent") {
    const byCorrespondent = new Map<string, Doc[]>();
    sorted.forEach((d) => byCorrespondent.set(correspondentOf(d), [...(byCorrespondent.get(correspondentOf(d)) ?? []), d]));
    [...byCorrespondent.entries()]
      .sort((a, b) => b[1].length - a[1].length)
      .forEach(([name, list]) => sections.push({
        key: name, label: name || t("unknownCorrespondent"), count: list.length, groups: [{ label: null, docs: list }],
      }));
  } else {
    // by letter date, an undated letter would sink into its upload month and be lost there
    const undated = sortBy === "doc" ? sorted.filter((d) => !d.issued_date) : [];
    // years in the chosen direction, each with its months as timeline anchors
    sorted.filter((d) => !undated.includes(d)).forEach((d) => {
      const year = String(docDate(d, sortBy).getFullYear());
      const month = monthFmt.format(docDate(d, sortBy));
      let section = sections[sections.length - 1];
      if (section?.key !== year) sections.push(section = { key: year, label: year, count: 0, groups: [] });
      section.count++;
      const last = section.groups[section.groups.length - 1];
      if (last?.label === month) last.docs.push(d);
      else section.groups.push({ label: month, docs: [d] });
    });
    // what has no date comes last in either direction: nothing to place it by, and it must not bury the first year
    if (undated.length) sections.push({ key: "undated", label: t("noDate"), count: undated.length, groups: [{ label: null, docs: undated }] });
  }

  const hasFilters = q.trim() || type || corr || range !== "all" || status !== "all";
  const reset = () => { setQ(""); setType(""); setCorr(""); setRange("all"); setStatus("all"); };

  // a short or filtered list lies open; a long one shows its first section and the headings of the rest
  const expandAll = filtered.length < COMPACT_FROM || !!hasFilters;
  const sectionId = (s: Section) => `${groupBy}:${s.key}`;
  const isOpen = (s: Section, i: number) => folderMode || (toggled[sectionId(s)] ?? (expandAll || i === 0));

  // folders only while nobody searches: a search wants its hits in front of it, not behind a click
  const folderMode = groupBy === "correspondent" && !q.trim();
  const folder = folderMode && sections.some((s) => s.key === openFolder) ? openFolder : null;
  const shown = folderMode ? sections.filter((s) => s.key === folder) : sections;
  // what is picked and still there: a deleted or re-filtered-away letter drops out by itself
  const chosen = filtered.filter((d) => picked.has(d.id));
  // "select all" means all that is in front of the user: inside a folder, that folder
  const inView = folderMode ? shown.flatMap((s) => s.groups.flatMap((g) => g.docs)) : filtered;

  const statusChips = (Object.keys(STATUSES) as StatusKey[])
    .map((k) => [k, settled.filter(STATUSES[k]).length] as const)
    .filter(([k, n]) => k !== "failed" || n > 0 || status === "failed");

  const activeFilters = [type, corr, range !== "all"].filter(Boolean).length;
  // what narrows the list: each control lights up once it does
  const filterControls = (
    <>
      <Choice icon={FileText} label={t("colKind")} value={type} onChange={setType} active={!!type}>
        <option value="">{t("allTypes")}</option>
        {types.map(([slug, name, count]) => (
          <option key={slug} value={slug}>{name} ({count})</option>
        ))}
      </Choice>
      <Choice icon={Building2} label={t("colCorrespondent")} value={corr} onChange={setCorr} active={!!corr}>
        <option value="">{t("allCorrespondents")}</option>
        {correspondents.map(([id, { name, count }]) => (
          <option key={id} value={id}>{name} ({count})</option>
        ))}
      </Choice>
      <Choice icon={CalendarDays} label={t("colDate")} value={range} onChange={(v) => setRange(v as RangeKey)} active={range !== "all"}>
        <option value="all">{t("rangeAll")}</option>
        <option value="12m">{t("range12m")}</option>
        <option value="3m">{t("range3m")}</option>
      </Choice>
    </>
  );
  // how the list is laid out: the same letters, shown differently
  const viewControls = (
    <>
      <div className="inline-flex items-center rounded-lg border border-input bg-card p-0.5">
        {([["cards", LayoutList], ["table", Table2], ["preview", LayoutGrid]] as const).map(([k, Icon]) => (
          <button
            key={k}
            onClick={() => setView(k)}
            title={t(`view_${k}`)}
            aria-label={t(`view_${k}`)}
            aria-pressed={view === k}
            // a segment of the switch, as tall as its text neighbours, not a 44px touch button
            className={`min-h-0 min-w-0 rounded-md px-2 py-1.5 transition-colors ${k === "table" ? "hidden md:block" : ""} ${
              view === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Icon className="size-4" />
          </button>
        ))}
      </div>
      <Choice wide icon={ArrowUpDown} label={t("sortLabel")} value={sortBy} onChange={(v) => setSortBy(v as typeof sortBy)}>
        <option value="doc">{t("sortByDocDate")}</option>
        <option value="added">{t("sortByAdded")}</option>
      </Choice>
      <button
        onClick={() => setOldestFirst((v) => !v)}
        title={t(oldestFirst ? "orderOldest" : "orderNewest")}
        aria-label={t("orderFlip")}
        aria-pressed={oldestFirst}
        // sits beside the sort choice as its direction, as tall as the selects
        className={`min-h-0 min-w-0 rounded-lg border px-2 py-1.5 transition-colors ${
          oldestFirst ? "border-primary bg-primary/10 text-primary" : "border-input bg-card text-muted-foreground hover:text-foreground"
        }`}
      >
        {oldestFirst ? <ArrowUpNarrowWide className="size-4" /> : <ArrowDownWideNarrow className="size-4" />}
      </button>
      <Choice wide icon={Layers} label={t("groupLabel")} value={groupBy} onChange={(v) => setGroupBy(v as typeof groupBy)}>
        <option value="month">{t("groupByMonth")}</option>
        <option value="correspondent">{t("groupByCorrespondent")}</option>
      </Choice>
    </>
  );
  const allPicked = inView.length > 0 && inView.every((d) => picked.has(d.id));

  return (
    <div className="space-y-3">
      {hasActive && <ProcessingPanel docs={all} active={active} patientId={patientId} title={(d) => docTitle(d, t, tc)} />}

      {/* first line: find, and how to look at it */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-36">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <input
            type="search"
            value={q}
            onChange={(e) => { setQ(e.target.value); setSearching(true); }}
            placeholder={t("searchPlaceholder")}
            className="w-full rounded-lg border border-input bg-card pl-9 pr-3 py-1.5 text-sm"
          />
        </div>
        <div className="flex items-center gap-2 max-md:hidden">
          <button
            onClick={() => setPicked(allPicked ? new Set() : new Set(inView.map((d) => d.id)))}
            disabled={inView.length === 0}
            aria-pressed={allPicked}
            className={`inline-flex min-h-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm font-medium transition-colors disabled:opacity-50 ${
              allPicked ? "border-primary bg-primary/10" : "border-input bg-card hover:bg-muted"
            }`}
          >
            <CheckCheck className="size-4 text-muted-foreground" />
            {t("selEvery")}
          </button>
          {viewControls}
        </div>
        {/* a phone gets one button; the rest waits in a sheet */}
        <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
          <SheetTrigger className="md:hidden inline-flex items-center gap-1.5 rounded-lg border border-input bg-card px-3 py-1.5 text-sm font-medium">
            <SlidersHorizontal className="size-4" />
            {t("filters")}
            {activeFilters > 0 && (
              <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">{activeFilters}</span>
            )}
          </SheetTrigger>
          <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <SheetTitle className="pb-1 text-base">{t("filters")}</SheetTitle>
            <div className="flex flex-col gap-3 [&_label]:w-full [&_select]:max-w-none [&_select]:flex-1">
              {filterControls}
              <div className="flex flex-wrap gap-2">{viewControls}</div>
              <button
                onClick={() => setFiltersOpen(false)}
                className="mt-1 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground"
              >
                {t("showDocs", { count: filtered.length })}
              </button>
            </div>
          </SheetContent>
        </Sheet>
      </div>

      {/* second line: what is shown. The counts first, they answer "how much is waiting for me" */}
      {settled.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-2 md:rounded-xl md:bg-muted/50 md:p-2">
          <div className="flex min-w-0 gap-1.5 overflow-x-auto max-md:pb-0.5">
            {statusChips.map(([k, n]) => (
              <button
                key={k}
                onClick={() => setStatus(k)}
                aria-pressed={status === k}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm font-medium transition-colors ${
                  status === k
                    ? "border-primary bg-primary text-primary-foreground"
                    : k === "failed" ? "border-destructive/40 text-destructive hover:bg-destructive/10"
                    : k === "review" && n > 0 ? "border-amber-500/50 text-amber-700 hover:bg-amber-500/10 dark:text-amber-400"
                    : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {t(`status_${k}`)}
                <span className="tabular-nums opacity-80">{n}</span>
              </button>
            ))}
          </div>
          {/* the three move as one: all beside the counts, or all on the line below */}
          <div className="flex items-center gap-2 max-md:hidden">{filterControls}</div>
          {(hasFilters || searching) && (
            <div className="flex items-center gap-3 text-xs text-muted-foreground md:ml-auto">
              <span>{searching ? t("searching") : t("countShown", { shown: filtered.length, total: settled.length })}</span>
              {hasFilters && (
                <button onClick={reset} className="inline-flex min-h-0 items-center gap-1 rounded-lg border border-input bg-card px-2 py-1 font-medium text-foreground hover:bg-muted">
                  <X className="h-3 w-3" />
                  {t("reset")}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {filtered.length === 0 ? (
        // nothing settled yet while a run is on: the panel above says all there is to say
        (settled.length > 0 || !hasActive) && (
          <div className="text-center py-12 text-muted-foreground">
            {docs.length === 0 ? t("noDocuments") : t("noMatches")}
          </div>
        )
      ) : (
        <>
        {folderMode && folder === null && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {sections.map((s) => {
              const docsOf = s.groups.flatMap((g) => g.docs);
              const toReview = docsOf.filter(STATUSES.review).length;
              const latest = docsOf.find((d) => d.issued_date)?.issued_date;
              return (
                <button
                  key={s.key}
                  onClick={() => setOpenFolder(s.key)}
                  className={`flex min-w-0 flex-col items-start gap-1 rounded-xl border border-t-4 bg-card p-3 text-left transition-colors hover:bg-muted/50 ${colorOf(docsOf[0]).top}`}
                >
                  <Folder className="size-5 text-muted-foreground" />
                  <span className="line-clamp-2 text-sm font-semibold">{s.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {t("sectionCount", { count: s.count })}{latest && ` · ${t("folderLatest", { date: formatDate(latest, locale) })}`}
                  </span>
                  {toReview > 0 && (
                    <span className="text-xs font-medium text-amber-700 dark:text-amber-400">{t("folderReview", { count: toReview })}</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
        {folder !== null && (
          <button
            onClick={() => setOpenFolder(null)}
            className="inline-flex min-h-0 items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            <ArrowLeft className="size-4" />
            {t("folderAll")}
          </button>
        )}
        {/* the month tables scroll sideways together on a phone, not each on its own */}
        <div className={view === "table" ? "-mx-1 overflow-x-auto px-1" : ""} onClickCapture={rememberDocument}>
        <div className={`space-y-4 ${view === "table" ? "min-w-[44rem] md:min-w-[64rem]" : ""}`}>
          {shown.map((section, i) => (
            <section key={section.key} id={`docs-section-${i}`} className="scroll-mt-20 space-y-3">
              <button
                onClick={() => setToggled((prev) => ({ ...prev, [sectionId(section)]: !isOpen(section, i) }))}
                aria-expanded={isOpen(section, i)}
                className="flex min-h-0 w-full items-center gap-2 rounded-md py-1 text-left hover:bg-muted/50"
              >
                {isOpen(section, i)
                  ? <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                  : <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
                <span className="shrink-0 text-sm font-semibold">{section.label}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{t("sectionCount", { count: section.count })}</span>
                <div className="h-px flex-1 bg-border" />
              </button>
          {/* a table already has a date column: one per year, not one per month */}
          {isOpen(section, i) && (view === "table"
            ? [{ label: null, docs: section.groups.flatMap((g) => g.docs) }]
            : section.groups
          ).map((group) => (
            <div key={group.label ?? ""} className="space-y-3">
              {group.label && (
                <div className="flex items-center gap-3 pt-1 pl-6">
                  <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground shrink-0">
                    {group.label}
                  </span>
                  <div className="h-px flex-1 bg-border" />
                </div>
              )}
              {view === "table" && <DocTable docs={group.docs} patientId={patientId} novelty={novelty} colorOf={colorOf} title={(d) => docTitle(d, t, tc)} sel={sel} />}
              {view === "preview" && <DocGrid docs={group.docs} patientId={patientId} novelty={novelty} colorOf={colorOf} title={(d) => docTitle(d, t, tc)} sel={sel} />}
              {view === "cards" && group.docs.map((doc) => {
                const ins = doc.insights;
                const issuer = doc.detected_provider || ins?.provider || doc.correspondent?.name;
                const counts = [
                  ins?.observations && t("countObservations", { count: ins.observations }),
                  ins?.medications && t("countMedications", { count: ins.medications }),
                  ins?.diagnoses && t("countDiagnoses", { count: ins.diagnoses }),
                  ins?.recommendations && t("countRecommendations", { count: ins.recommendations }),
                ].filter(Boolean);
                return (
            <div key={doc.id} data-doc-id={doc.id} className={`overflow-hidden rounded-xl border border-l-4 bg-card data-[returned]:ring-2 data-[returned]:ring-primary ${colorOf(doc).border}`}>
             <div className="flex items-stretch">
              {/* On a phone one tap opens the document; download and favourite live there */}
              <div
                onClick={isMobile ? () => router.push(`/patients/${patientId}/documents/${doc.id}`) : undefined}
                className="min-w-0 flex-1"
              >
                {/* the Correspondent is how a letter is recognised; kind and date stand quietly under it */}
                <div className="flex items-start gap-2 border-b bg-muted/40 px-4 py-2.5">
                  <Pick doc={doc} sel={sel} className="mt-1" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold" title={issuer || undefined}>{correspondentOf(doc) || t("unknownCorrespondent")}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {[docTitle(doc, t, tc), doc.issued_date ? formatDate(doc.issued_date, locale) : t("noDate")].join(" · ")}
                    </p>
                  </div>
                  {!isMobile && (
                    <FavoriteButton docId={doc.id} patientId={patientId} initial={!!doc.is_favorite} />
                  )}
                </div>
                <div className="min-w-0 space-y-1.5 p-4">

                  {/* a text hit shows where the word stands, in place of the summary (ADR 057) */}
                  {doc.snippet && (
                    <p className="text-sm text-muted-foreground line-clamp-2">
                      {doc.snippet[0]}<mark className="rounded bg-amber-500/20 px-0.5 text-foreground">{doc.snippet[1]}</mark>{doc.snippet[2]}
                    </p>
                  )}

                  {/* phone: a taste of the summary, nothing else. desktop: the lot. */}
                  {!doc.snippet && ins?.summary && (
                    <p className="text-sm text-muted-foreground line-clamp-2 lg:hidden">
                      {ins.summary.length > 100 ? `${ins.summary.slice(0, 100).trimEnd()}…` : ins.summary}
                    </p>
                  )}
                  {!doc.snippet && ins?.summary && (
                    <p className="hidden text-sm text-muted-foreground line-clamp-2 lg:block">{ins.summary}</p>
                  )}

                  {novelty === null ? <NoveltyLine n={null} /> : novelty[doc.id] ? <NoveltyLine n={novelty[doc.id]} /> : counts.length > 0 && (
                    <div className="hidden text-xs text-muted-foreground lg:block">{counts.join(" · ")}</div>
                  )}

                  {/* phone: a failed letter can be retried right here */}
                  {doc.processing_status === "failed" && (
                    <div className="lg:hidden" onClick={(e) => e.stopPropagation()}><RetryButton docId={doc.id} /></div>
                  )}

                  <div className="hidden text-xs text-muted-foreground/70 truncate lg:block">
                    {doc.file_name && `${doc.file_name} · `}
                    {t("added", { date: formatDate(doc.created_at, locale) })}
                  </div>
                </div>
              </div>
              {/* Flush action panel: the buttons are the card's right edge, no
                  gutter around them. Each stretches to share the card's height,
                  so top and bottom sit exactly on the border. Desktop only. */}
              <div className="hidden w-40 shrink-0 flex-col divide-y border-l lg:flex [&>*]:min-h-11 [&>*]:flex-1 [&>*]:rounded-none [&>*]:border-0 [&>*]:justify-center">
                {doc.processing_status === "failed" && (
                  <span className={`inline-flex items-center justify-center text-xs font-medium ${statusBadgeColor("failed")}`}>
                    {t("failed")}
                  </span>
                )}

                {doc.processing_status === "failed" && <RetryButton docId={doc.id} />}

                {doc.verification_status === "extracted" && (
                  <Link
                    href={`/patients/${patientId}/documents/${doc.id}/verify`}
                    className="inline-flex items-center gap-2 text-sm font-medium bg-amber-500/10 text-amber-700 dark:text-amber-400 hover:bg-amber-500/20 transition-colors"
                  >
                    <ClipboardCheck className="h-4 w-4" />
                    {t("verify")}
                  </Link>
                )}

                <Link
                  href={`/patients/${patientId}/documents/${doc.id}`}
                  className="inline-flex items-center gap-2 text-sm font-medium bg-blue-500/10 text-blue-700 dark:text-blue-400 hover:bg-blue-500/20 transition-colors"
                >
                  <Eye className="h-4 w-4" />
                  {t("view")}
                </Link>

                <a
                  href={`/api/documents/${doc.id}/file`}
                  className="inline-flex items-center gap-2 text-sm font-medium text-foreground hover:bg-muted transition-colors"
                >
                  <Download className="h-4 w-4" />
                  {t("download")}
                </a>

                <DeleteDocumentButton
                  docId={doc.id}
                  patientId={patientId}
                  stayOnList
                  className="gap-2 bg-transparent text-sm font-medium text-destructive shadow-none hover:bg-destructive/10"
                />
              </div>
             </div>
             {/* phone: the same action bar as under a preview tile */}
             <div className="border-t lg:hidden"><DocActions doc={doc} patientId={patientId} spread /></div>
            </div>
                );
              })}
            </div>
          ))}
            </section>
          ))}
        </div>
        </div>
        </>
      )}

      {chosen.length > 0 && (
        <SelectionBar
          patientId={patientId}
          chosen={chosen}
          shownCount={inView.length}
          onAll={() => setPicked((prev) => new Set([...prev, ...inView.map((d) => d.id)]))}
          onClear={() => setPicked(new Set())}
          onChanged={reload}
        />
      )}
    </div>
  );
}

// A dropdown that says what it is about: an icon in front, and a tint once it narrows the list.
function Choice({ icon: Icon, label, value, onChange, active, wide, children }: {
  icon: typeof Search; label: string; value: string; onChange: (v: string) => void; active?: boolean; wide?: boolean; children: React.ReactNode;
}) {
  return (
    <label className={`inline-flex items-center gap-1.5 rounded-lg border pl-2.5 text-sm transition-colors ${
      active ? "border-primary bg-primary/10" : "border-input bg-card"
    }`}>
      <Icon className={`size-4 shrink-0 ${active ? "text-primary" : "text-muted-foreground"}`} />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className={`${wide ? "" : "max-w-28"} cursor-pointer truncate rounded-lg bg-transparent py-1.5 pr-1.5 text-sm text-foreground [&>option]:bg-card`}
      >
        {children}
      </select>
    </label>
  );
}

type Selection = { has: (id: string) => boolean; toggle: (id: string) => void };

function Pick({ doc, sel, className = "" }: { doc: Doc; sel: Selection; className?: string }) {
  const t = useTranslations("DocumentsPage");
  return (
    <input
      type="checkbox"
      checked={sel.has(doc.id)}
      onChange={() => sel.toggle(doc.id)}
      onClick={(e) => e.stopPropagation()}
      aria-label={t("selPick", { name: doc.file_name || t("unnamed") })}
      className={`size-4 shrink-0 cursor-pointer ${className}`}
    />
  );
}

// What can be done to several letters at once: share them as one link, retry the failed
// ones, delete them. It rides at the bottom edge so a long list does not hide it.
function SelectionBar({ patientId, chosen, shownCount, onAll, onClear, onChanged }: {
  patientId: string; chosen: Doc[]; shownCount: number; onAll: () => void; onClear: () => void; onChanged: () => void;
}) {
  const t = useTranslations("DocumentsPage");
  const ts = useTranslations("ShareLinks");
  const router = useRouter();
  const [dialog, setDialog] = useState<"share" | "delete" | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const failed = chosen.filter((d) => d.processing_status === "failed");
  const btn = "inline-flex min-h-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm font-medium transition-colors disabled:opacity-50";

  function done() {
    router.refresh();
    onChanged();
  }
  function retry() {
    startTransition(async () => {
      for (const d of failed) await retryDocument(d.id).catch(() => {});
      done();
    });
  }
  function remove() {
    setError(null);
    startTransition(async () => {
      // one after the other: the first refusal stops the rest and is shown
      for (const d of chosen) {
        const r = await deleteDocumentAction(d.id, patientId);
        if (r.error) { setError(r.error); done(); return; }
      }
      setDialog(null);
      onClear();
      done();
    });
  }

  return (
    <>
      <div className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-2 pr-16 shadow-lg lg:bottom-4" role="toolbar">
        <span className="px-1 text-sm font-medium">{t("selCount", { count: chosen.length })}</span>
        {shownCount > 0 && chosen.length < shownCount && (
          <button onClick={onAll} className="min-h-0 text-sm font-medium text-primary hover:underline">{t("selAll", { count: shownCount })}</button>
        )}
        <span className="flex-1" />
        <button onClick={() => setDialog("share")} className={`${btn} hover:bg-muted`}>
          <Link2 className="size-4" />{t("selShare")}
        </button>
        {failed.length > 0 && (
          <button onClick={retry} disabled={pending} className={`${btn} text-orange-600 hover:bg-orange-500/10`}>
            <RefreshCw className={`size-4 ${pending ? "animate-spin" : ""}`} />{t("selRetry", { count: failed.length })}
          </button>
        )}
        <button onClick={() => setDialog("delete")} className={`${btn} border-destructive/40 text-destructive hover:bg-destructive/10`}>
          <Trash2 className="size-4" />{t("delete")}
        </button>
        <button onClick={onClear} aria-label={t("selClear")} title={t("selClear")} className="inline-flex size-8 min-h-0 min-w-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
          <X className="size-4" />
        </button>
      </div>

      <Dialog open={dialog === "share"} onOpenChange={(v) => !v && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{ts("shareWithSpecialist")}</DialogTitle>
            <DialogDescription>{t("selShareHint", { count: chosen.length })}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 px-6 pb-6">
            <ShareLinkCreator patientId={patientId} selected={chosen.map((d) => d.id)} onDone={() => { setDialog(null); onClear(); }} />
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "delete"} onOpenChange={(v) => !pending && !v && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("selDeleteTitle", { count: chosen.length })}</DialogTitle>
            <DialogDescription>{t("selDeleteWarning")}</DialogDescription>
          </DialogHeader>
          {error && <p className="px-6 text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDialog(null)} disabled={pending}>{t("cancel")}</Button>
            <Button variant="destructive" size="sm" onClick={remove} disabled={pending}>
              {pending ? t("deleting") : t("selDelete", { count: chosen.length })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function DocTable({ docs, patientId, novelty, colorOf, title, sel }: {
  docs: Doc[]; patientId: string; novelty: Record<string, Novelty> | null;
  colorOf: (d: Doc) => CorrespondentColor; title: (d: Doc) => string; sel: Selection;
}) {
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations("DocumentsPage");
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      {/* one table per month: fixed columns keep them aligned with each other */}
      {/* every column a fixed width: a share of what is left squeezed "what is new" to nothing;
          on a phone kind and status give way; the minimum width sits on the shared scroll area */}
      <table className="w-full table-fixed text-sm">
        <colgroup>
          <col className="w-9" />
          <col className="w-24" />
          <col className="w-44" />
          <col className="hidden w-36 md:table-column" />
          <col className="w-64" />
          <col className="hidden w-32 md:table-column" />
          <col className="w-40" />
        </colgroup>
        <thead className="text-left text-xs text-muted-foreground">
          <tr className="border-b">
            <th />
            <th className="px-3 py-2 font-medium">{t("colDate")}</th>
            <th className="px-3 py-2 font-medium">{t("colCorrespondent")}</th>
            <th className="hidden px-3 py-2 font-medium md:table-cell">{t("colKind")}</th>
            <th className="px-3 py-2 font-medium">{t("colNew")}</th>
            <th className="hidden px-3 py-2 font-medium md:table-cell">{t("colStatus")}</th>
            <th className="px-3 py-2"><span className="sr-only">{t("colActions")}</span></th>
          </tr>
        </thead>
        <tbody>
          {docs.map((d) => (
            <tr
              key={d.id}
              data-doc-id={d.id}
              onClick={() => router.push(`/patients/${patientId}/documents/${d.id}`)}
              className="cursor-pointer border-b transition-colors last:border-0 hover:bg-primary/5 data-[returned]:bg-primary/10"
            >
              <td className="py-2 pl-3" onClick={(e) => e.stopPropagation()}><Pick doc={d} sel={sel} className="block" /></td>
              <td className="whitespace-nowrap px-3 py-2">{d.issued_date ? formatDate(d.issued_date, locale) : "—"}</td>
              <td className="px-3 py-2">
                <span className="flex min-w-0 items-center gap-2" title={correspondentOf(d) || undefined}>
                  <span className={`size-2.5 shrink-0 rounded-full ${colorOf(d).dot}`} />
                  <span className="truncate">{correspondentOf(d) || "—"}</span>
                </span>
              </td>
              <td className="hidden truncate px-3 py-2 md:table-cell" title={title(d)}>
                <Link href={`/patients/${patientId}/documents/${d.id}`} className="hover:underline">{title(d)}</Link>
              </td>
              <td className="overflow-hidden px-3 py-2"><NoveltyLine n={novelty === null ? null : novelty[d.id]} /></td>
              <td className="hidden px-3 py-2 text-xs leading-tight text-muted-foreground md:table-cell">
                {d.processing_status === "failed" ? t("failed")
                  : d.verification_status !== "extracted" ? ""
                  : !d.open_diagnoses && d.insights?.diagnoses ? t("diagnosesDone") : t("unverified")}
              </td>
              <td className="px-2 py-1"><DocActions doc={d} patientId={patientId} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// first page small for a PDF, the picture itself for an image, nothing for the rest
function preview(d: Doc): string | null {
  if (d.content_type === "application/pdf") return `/api/documents/${d.id}/pages/0?width=320`;
  if (d.content_type?.startsWith("image/")) return `/api/documents/${d.id}/file`;
  return null;
}

function DocGrid({ docs, patientId, novelty, colorOf, title, sel }: {
  docs: Doc[]; patientId: string; novelty: Record<string, Novelty> | null;
  colorOf: (d: Doc) => CorrespondentColor; title: (d: Doc) => string; sel: Selection;
}) {
  const locale = useLocale();
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {docs.map((d) => (
        <div key={d.id} data-doc-id={d.id} className={`relative flex flex-col overflow-hidden rounded-xl border border-t-4 bg-card hover:shadow-md data-[returned]:ring-2 data-[returned]:ring-primary ${colorOf(d).top}`}>
        <Pick doc={d} sel={sel} className="absolute left-2 top-2 z-[1] rounded shadow" />
        <Link href={`/patients/${patientId}/documents/${d.id}`} className="block flex-1">
          {preview(d) ? (
            // eslint-disable-next-line @next/next/no-img-element -- an authenticated route, not a static asset
            <img src={preview(d)!} alt="" loading="lazy" className="aspect-[3/4] w-full border-b bg-muted object-cover object-top" />
          ) : (
            <div className="flex aspect-[3/4] w-full items-center justify-center border-b bg-muted text-muted-foreground">
              <FileText className="size-8" />
            </div>
          )}
          <div className="space-y-1 p-2">
            <p className="truncate text-sm font-semibold">{correspondentOf(d) || title(d)}</p>
            <p className="truncate text-xs text-muted-foreground">
              {[correspondentOf(d) && title(d), d.issued_date && formatDate(d.issued_date, locale)].filter(Boolean).join(" · ")}
            </p>
            <NoveltyLine n={novelty === null ? null : novelty[d.id]} />
          </div>
        </Link>
        <div className="border-t"><DocActions doc={d} patientId={patientId} spread /></div>
        </div>
      ))}
    </div>
  );
}

// Prüfen, ansehen, herunterladen, löschen as icons: in the table a row at the end,
// under a preview tile a bar of equal cells tinted like the cards' action column
function DocActions({ doc, patientId, spread }: { doc: Doc; patientId: string; spread?: boolean }) {
  const t = useTranslations("DocumentsPage");
  const cell = spread
    ? "inline-flex h-9 items-center justify-center transition-colors"
    : "inline-flex size-8 items-center justify-center rounded-md transition-colors";
  return (
    <div
      className={spread ? "grid auto-cols-fr grid-flow-col divide-x" : "flex items-center justify-end gap-0.5"}
      onClick={(e) => e.stopPropagation()}
    >
      {doc.verification_status === "extracted" && (
        <Link href={`/patients/${patientId}/documents/${doc.id}/verify`} title={t("verify")} aria-label={t("verify")}
              className={`${cell} ${spread ? "bg-amber-500/10" : ""} text-amber-700 hover:bg-amber-500/20 dark:text-amber-400`}>
          <ClipboardCheck className="size-4" />
        </Link>
      )}
      <Link href={`/patients/${patientId}/documents/${doc.id}`} title={t("view")} aria-label={t("view")}
            className={`${cell} ${spread ? "bg-blue-500/10" : ""} text-blue-700 hover:bg-blue-500/20 dark:text-blue-400`}>
        <Eye className="size-4" />
      </Link>
      <a href={`/api/documents/${doc.id}/file`} title={t("download")} aria-label={t("download")} className={`${cell} hover:bg-muted`}>
        <Download className="size-4" />
      </a>
      <DeleteDocumentButton docId={doc.id} patientId={patientId} stayOnList iconOnly
        className={`${spread ? "h-9 w-full rounded-none" : "size-8"} bg-transparent p-0 text-destructive shadow-none hover:bg-destructive/10 [&_svg]:size-4`} />
    </div>
  );
}
