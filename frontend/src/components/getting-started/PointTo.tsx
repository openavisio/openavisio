"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { MousePointer2, X } from "lucide-react";

// Move the hint beside the real control, without taking over its click or submit.
export function PointTo({ target, hint }: { target: string; hint: string }) {
  const t = useTranslations("GettingStarted");
  const [showing, setShowing] = useState(false);
  const [missing, setMissing] = useState(false);
  const [ready, setReady] = useState(false);
  const bubble = useRef<HTMLDivElement>(null);

  // Next can briefly mount the guide in a loading boundary before the page.
  // Only enable the action once the matching control has actually mounted.
  useEffect(() => {
    function check() {
      const found = !!document.querySelector(`[data-guide="${target}"]`);
      setReady(found);
    }
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = window.setTimeout(() => setMissing(true), 3000);
    check();
    return () => { observer.disconnect(); clearTimeout(timer); };
  }, [target]);

  function show() {
    const element = document.querySelector<HTMLElement>(`[data-guide="${target}"]`);
    if (!element) return;
    element.scrollIntoView({ block: "center", behavior: "instant" });
    element.focus({ preventScroll: true });
    setShowing(true);
  }
  useEffect(() => {
    const tip = bubble.current;
    const active = document.querySelector<HTMLElement>(`[data-guide="${target}"]`);
    if (!showing || !active || !tip) return;
    const original = active.getAttribute("aria-describedby");
    const outline = active.style.outline;
    const offset = active.style.outlineOffset;
    active.setAttribute("aria-describedby", "first-step-tip");
    active.style.outline = "3px solid var(--primary)";
    active.style.outlineOffset = "4px";
    function hide() { setShowing(false); }
    function key(e: KeyboardEvent) { if (e.key === "Escape") hide(); }
    const position = () => {
      if (!active.isConnected) return hide();
      const rect = active.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > innerHeight) return hide();
      const above = rect.top - tip.offsetHeight - 14;
      tip.style.top = (above >= 10 ? above : rect.bottom + 14) + "px";
      tip.style.left = Math.max(12, Math.min(rect.left, innerWidth - tip.offsetWidth - 12)) + "px";
    };
    position();
    active.addEventListener("click", hide);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    document.addEventListener("keydown", key);
    return () => {
      active.style.outline = outline;
      active.style.outlineOffset = offset;
      if (original === null) active.removeAttribute("aria-describedby");
      else active.setAttribute("aria-describedby", original);
      active.removeEventListener("click", hide);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      document.removeEventListener("keydown", key);
    };
  }, [showing, target]);

  return <>
    <button className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground" disabled={!ready} onClick={show}>
      <MousePointer2 className="size-4"/>{t("locate")}
    </button>
    {!ready && missing && <span role="status">{t("noTarget")}</span>}
    {showing && createPortal(<div ref={bubble} id="first-step-tip" role="status"
      className="fixed z-50 flex w-80 max-w-[calc(100vw-24px)] items-start gap-2 rounded-2xl border border-primary bg-card p-4 text-sm text-card-foreground shadow-lg print:hidden">
      <span>{hint}</span>
      <button aria-label={t("close")} className="shrink-0 p-1" onClick={() => setShowing(false)}><X className="size-4"/></button>
    </div>, document.body)}
  </>;
}
