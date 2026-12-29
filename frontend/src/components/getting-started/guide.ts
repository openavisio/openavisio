import type { S } from "@/lib/api";

export type Progress = S<"GettingStarted">;
export const paths = {
  upload: "documents", calendar: "calendar", medications: "medications",
  chat: "", forms: "intake-forms", handout: "handout?v=steckbrief",
};
export type Topic = keyof typeof paths;
export const topics = Object.keys(paths) as Topic[];

export function available(state: Progress, topic: Topic) {
  if (topic === "chat") return state.assistant;
  if (topic === "handout") return true;
  return state.can_edit && (topic !== "forms" || state.assistant);
}

export function items(s: Progress) {
  const list = [{ name: "record", done: true, topic: null as Topic | null }];
  if (s.can_edit) {
    list.push({ name: "uploaded", done: s.uploaded, topic: "upload" });
    if (s.assistant) list.push({ name: "reviewed", done: s.reviewed, topic: "upload" });
  }
  if (s.assistant) list.push({ name: "asked", done: s.asked, topic: "chat" });
  if (s.can_edit) list.push({ name: s.reminders ? "reminder" : "scheduled", done: s.scheduled, topic: "calendar" });
  return list;
}

export type Preferences = {
  disabled?: boolean;
  later?: number;
  skip?: boolean;
  hideList?: boolean;
  dismissed?: string[];
};

// Only explicit display preferences. No account names, clinical data or usage log.
export function readPreferences(key: string): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

export function readTopic(key: string) {
  try {
    const topic = sessionStorage.getItem(key);
    return topics.find(t => t === topic);
  } catch { return undefined; }
}

export function tomorrow() {
  const date = new Date();
  date.setHours(24, 0, 0, 0);
  return date.getTime();
}
