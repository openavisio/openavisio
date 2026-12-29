"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { BookOpen, CalendarDays, CheckCircle2, Circle, ClipboardList, FileUp, HelpCircle, MessageCircle, Pill, Printer, X } from "lucide-react";
import { useDocumentRun, type DocumentRun } from "@/lib/documentRun";
import { available, items, paths, readPreferences, readTopic, tomorrow, topics, type Preferences, type Progress, type Topic } from "./guide";
import { PointTo } from "./PointTo";

const icons = { upload: FileUp, calendar: CalendarDays, medications: Pill, forms: ClipboardList, chat: MessageCircle, handout: Printer };
const primary = "inline-flex min-h-10 items-center justify-center rounded-xl bg-primary px-4 py-2 font-semibold text-primary-foreground";
const link = "inline-flex min-h-10 items-center gap-1 font-medium text-primary hover:underline";
const panel = "rounded-2xl border bg-card p-4 sm:p-5 space-y-3";
const row = "flex flex-wrap items-center gap-x-4 gap-y-1";
const label = "font-semibold text-lg leading-tight";

export function GettingStarted() {
  const path = usePathname();
  const match = /^\/patients\/([0-9a-f-]{36})(?:\/(documents(?:\/[0-9a-f-]{36}(?:\/verify)?)?|calendar|medications|intake-forms|handout))?$/i.exec(path);
  if (!match) return null;
  return <RecordGuide key={path} id={match[1]} section={match[2] || ""} />;
}

function RecordGuide({ id, section }: { id: string; section: string }) {
  const run = useDocumentRun(section && section !== "documents" ? null : id);
  const [progress, setProgress] = useState<Progress>();
  useEffect(() => {
    let request: AbortController | undefined;
    function refresh() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      fetch(`/api/patients/${id}/getting-started`, { cache: "no-store", signal: controller.signal })
        .then(res => res.ok ? res.json() : undefined)
        .then(data => { if (!controller.signal.aborted) setProgress(data); })
        .catch(() => { if (!controller.signal.aborted) setProgress(undefined); });
    }
    refresh();
    window.addEventListener("oa:record-changed", refresh);
    return () => { request?.abort(); window.removeEventListener("oa:record-changed", refresh); };
  }, [id, run?.done, run?.in_progress, run?.failed]);
  if (!progress) return null;
  return <Guide key={progress.account} id={id} section={section} state={progress} run={run}/>;
}

function Guide({ id, section, state, run }: {
  id: string; section: string; state: Progress; run: DocumentRun | null;
}) {
  const t = useTranslations("GettingStarted");
  const home = "/patients/" + id;
  const key = "oa.guide." + state.account;
  const current = key + "." + id;
  const [prefs, setPrefs] = useState(() => readPreferences(key));
  const [active, setActive] = useState(() => readTopic(current));
  const [menu, setMenu] = useState(false);
  const [finished] = useState(() => {
    try { return sessionStorage.getItem(current + ".confirmed") === "1"; }
    catch { return false; }
  });
  useEffect(() => {
    if (active !== "upload" || !section.endsWith("/verify")) return;
    function confirmed() {
      try { sessionStorage.setItem(current + ".confirmed", "1"); } catch { /* optional */ }
    }
    window.addEventListener("oa:confirmed", confirmed);
    return () => window.removeEventListener("oa:confirmed", confirmed);
  }, [active, section, current]);
  const [today, setToday] = useState(() => Date.now());
  useEffect(() => {
    if (!prefs.later || prefs.later <= today) return;
    const timer = window.setTimeout(() => setToday(Date.now()), Math.max(0, prefs.later - Date.now()));
    return () => clearTimeout(timer);
  }, [prefs.later, today]);
  const sleeping = (prefs.later ?? 0) > today;
  const dismissed = Array.isArray(prefs.dismissed) ? prefs.dismissed : [];
  function change(patch: Preferences) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* in-memory fallback */ }
  }
  function select(topic?: Topic) {
    setActive(topic);
    setMenu(false);
    try {
      sessionStorage.removeItem(current + ".confirmed");
      if (topic) sessionStorage.setItem(current, topic);
      else sessionStorage.removeItem(current);
    } catch { /* ordinary page hints still work */ }
  }
  function stop() {
    change({ disabled: true });
    select();
  }
  function choose(topic: Topic) {
    change({ skip: true, disabled: false, later: 0, hideList: false });
    select(topic);
  }
  const enabled = !prefs.disabled && !sleeping;
  const overview = !section;
  const choices = topics.filter(topic => available(state, topic));
  const task = active && choices.includes(active) ? active : undefined;
  const route = section.split("/")[0];
  const context = choices.find(topic => paths[topic].split("?")[0] === route);
  const guided = task && task === context;
  const fresh = !state.uploaded && !state.asked && !state.scheduled;
  const checklist = items(state);
  const count = checklist.filter(item => item.done).length;
  const welcome = enabled && overview && !prefs.skip && !task && fresh;
  const showList = enabled && overview && !prefs.hideList && (prefs.hideList === false || !state.reviewed) && !welcome;
  const hint = enabled && context && (guided || (!overview && !dismissed.includes(context)));
  const href = (topic: Topic) => home + (paths[topic] ? "/" + paths[topic] : "");
  const target = section.endsWith("/verify") ? "confirm" :
    section.includes("/") ? "review" : context;
  const pending = context === "upload" && section === "documents" && !!run?.in_progress;
  const hasReview = context === "upload" && section === "documents" && state.review_id;
  const completed = guided && section === "documents" && finished && state.reviewed && !pending && !hasReview;
  const failed = context === "upload" && section === "documents" && !!run?.failed && !pending && !hasReview;
  const heading = pending ? "processing" : hasReview ? "review" : completed ? "completed" : target;
  const copy = heading ? t(heading + "Hint") : "";
  const stage = completed || target === "confirm" ? 3 : hasReview || target === "review" ? 2 : 1;

  return <div className="space-y-3 text-sm print:hidden" data-testid="getting-started">
    {menu ? <section className={panel}>
      <div className="flex items-center justify-between gap-2">
        <h2 className={label}>{t("choose")}</h2>
        <button aria-label={t("close")} className="p-2" onClick={() => setMenu(false)}><X className="size-5"/></button>
      </div>
      {!state.can_edit && <p>{t("readonly")}</p>}
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {choices.map(topic => {
          const Icon = icons[topic];
          return <Link key={topic} href={href(topic)} prefetch={false} onClick={() => choose(topic)}
            className="flex items-center gap-3 rounded-xl border p-3 font-semibold hover:border-primary hover:bg-primary/5">
            <Icon className="size-5 shrink-0 text-primary"/>{t(topic)}
          </Link>;
        })}
      </div>
      <div className={row}>
        {!enabled && <button className={link} onClick={() => { change({ disabled: false, later: 0, skip: false, dismissed: [], hideList: false }); select(); }}>{t("resume")}</button>}
        {enabled && <button className={link} onClick={() => { change({ hideList: showList || welcome }); setMenu(false); }}>{t(showList || welcome ? "hide" : "show")}</button>}
        {enabled && <button className={link} onClick={stop}>{t("off")}</button>}
      </div>
      <p className="text-xs text-muted-foreground">{t("browser")}</p>
    </section> : <>
      {welcome && <section className={panel + " bg-gradient-to-br from-primary/5 to-card"}>
        <h2 className={label + " flex items-center gap-2"}><BookOpen className="size-5 shrink-0 text-primary"/>{t("welcome")}</h2>
        <p>{t("ready")}</p>
        <div className={row}>
          <button className={primary} onClick={() => setMenu(true)}>{t("start")}</button>
          <button className={link} onClick={() => change({ later: tomorrow() })}>{t("later")}</button>
          <button className={link} onClick={() => change({ skip: true, hideList: true })}>{t("own")}</button>
        </div>
      </section>}
      {hint && heading && context && (target !== "review" || section === "documents/" + state.review_id) && <section className={panel + " border-l-4 border-l-primary"} aria-live="polite">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <span className="font-semibold text-primary">{guided && context === "upload" && state.assistant ? t("step", { step: stage }) : t("tip")}</span>
          <h2 className={label}>{t(heading)}</h2>
        </div>
        <p>{copy} {context === "calendar" && state.reminders && t("mailHint")}</p>
        {failed && <p className="text-destructive">{t("failed")}</p>}
        {context === "chat" && !state.uploaded && <p>{t("chatEmpty")}</p>}
        <div className={row}>
          {hasReview && <Link className={primary} href={home + "/documents/" + state.review_id}>{t("reviewLink")}</Link>}
          {!hasReview && !pending && !completed && target && <PointTo key={target} target={target} hint={copy}/>}
          {context === "medications" && <Link className={link} href={href("upload")} onClick={() => choose("upload")}>{t("upload")}</Link>}
          {completed && <Link className={primary} href={home} onClick={() => select()}>{t("back")}</Link>}
          {guided && <button className={link} onClick={() => setMenu(true)}>{t("guideAgain")}</button>}
          <button className={link} onClick={() => { change({ dismissed: [...new Set([...dismissed, context])] }); select(); }}>{guided ? t("end") : t("dismiss")}</button>
        </div>
      </section>}
      {showList && <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={label}>{t("list")}</h2><span>{t("count",{done:count,total:checklist.length})}</span>
        </div>
        <div role="progressbar" aria-label={t("list")} aria-valuenow={count} aria-valuemin={0} aria-valuemax={checklist.length}
          className="flex gap-1.5">
          {checklist.map((item, index) => <span key={item.name} className={`h-1.5 flex-1 rounded-full ${index < count ? "bg-primary" : "bg-muted"}`}/>)}
        </div>
        <ul className="grid gap-x-5 sm:grid-cols-2">
          {checklist.map(({name,done,topic}) => <li key={name} className="flex min-h-10 items-center gap-2">
            {done ? <CheckCircle2 className="size-4 shrink-0 text-primary"/> : <Circle className="size-4 shrink-0 text-muted-foreground"/>}
            <span className="sr-only">{done ? t("done") : t("todo")}</span>
            {topic && !done ? <Link className={link} href={href(topic)} onClick={() => choose(topic)}>{t(name)}</Link> : t(name)}
          </li>)}
        </ul>
        <p className="text-muted-foreground">{t("listHint")}</p>
        <button className={link} onClick={() => change({ hideList:true })}>{t("hide")}</button>
      </section>}
      <button className={link + " text-xs"} onClick={() => setMenu(true)}><HelpCircle className="size-4"/>{t("help")}</button>
    </>}
  </div>;
}
