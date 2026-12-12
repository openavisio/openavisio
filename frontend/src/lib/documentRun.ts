"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { S } from "@/lib/api";

export type DocumentRun = S<"DocumentRunDto">;

// One poller per Patient however many places show the run (sidebar, status line):
// it starts with the first listener and stops with the last.
const runs = new Map<string, DocumentRun>();
const listeners = new Map<string, Set<() => void>>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const asking = new Set<string>();

const BUSY_MS = 5_000;
// nothing in the pipeline: only an upload from another device could change that
const IDLE_MS = 30_000;

// The run this browser watched begin. Kept until its summary is dismissed, so the
// summary still stands there when the family comes back hours later.
// since: the start of a run this browser watched begin
async function getDocumentRun(patientId: string, since?: string): Promise<DocumentRun> {
  const res = await fetch(`/api/patients/${patientId}/documents/run${since ? `?since=${encodeURIComponent(since)}` : ""}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const watchKey = (patientId: string) => `docs.run.${patientId}`;
function watched(patientId: string): string | null {
  try { return localStorage.getItem(watchKey(patientId)); } catch { return null; }
}

async function poll(patientId: string) {
  // one question at a time: two places subscribing must not mean two requests
  if (asking.has(patientId)) return;
  clearTimeout(timers.get(patientId));
  timers.delete(patientId);
  if (!listeners.get(patientId)?.size) return;
  asking.add(patientId);
  let next = IDLE_MS;
  // a tab nobody looks at asks nothing
  if (!document.hidden) {
    try {
      const run = await getDocumentRun(patientId, watched(patientId) ?? undefined);
      if (run.in_progress > 0 && run.started_at && !watched(patientId)) {
        try { localStorage.setItem(watchKey(patientId), run.started_at); } catch {}
      }
      runs.set(patientId, run);
      listeners.get(patientId)?.forEach((cb) => cb());
      if (run.in_progress > 0) next = BUSY_MS;
    } catch {
      // the next round asks again
    }
  }
  asking.delete(patientId);
  if (listeners.get(patientId)?.size) timers.set(patientId, setTimeout(() => poll(patientId), next));
}

/** Ask now instead of at the next round: right after an upload, say. */
export function refreshDocumentRun(patientId: string) {
  void poll(patientId);
}

/** The summary was read: forget the watched run. */
export function dismissDocumentRun(patientId: string) {
  try { localStorage.removeItem(watchKey(patientId)); } catch {}
  runs.delete(patientId);
  listeners.get(patientId)?.forEach((cb) => cb());
  void poll(patientId);
}

/** Whether this browser saw the run begin, and so owes its summary. */
export function isWatchedRun(patientId: string): boolean {
  return watched(patientId) !== null;
}

export function useDocumentRun(patientId: string | null): DocumentRun | null {
  // a stable subscribe: React subscribes anew whenever its identity changes, and a fresh
  // closure per render meant a request per render, each answer causing the next render
  const subscribe = useCallback((cb: () => void) => {
    if (!patientId) return () => {};
    const set = listeners.get(patientId) ?? new Set();
    listeners.set(patientId, set);
    set.add(cb);
    // ask only if no round is scheduled: a second listener rides on the first one's
    if (!timers.has(patientId)) void poll(patientId);
    return () => {
      set.delete(cb);
      if (!set.size) { clearTimeout(timers.get(patientId)); timers.delete(patientId); }
    };
  }, [patientId]);
  return useSyncExternalStore(subscribe, () => (patientId ? runs.get(patientId) ?? null : null), () => null);
}
