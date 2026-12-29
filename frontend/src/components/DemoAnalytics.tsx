"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

// Only fixed labels leave the demo. Never forward a location, referrer, patient
// identifier, title, form value or Umami's default browser context.
type Step = "start" | "record" | "calendar" | "documents" | "medications" |
  "sample-click" | "chat-open" | "login-failed" | "other-section" | "login" | "privacy";
type Tracker = { track: (payload: Record<string, string>) => Promise<unknown> };
let tracker: Tracker | undefined;
let website = "";
const pending: Step[] = [];

function allowed() {
  try {
    return navigator.doNotTrack !== "1" && !localStorage.getItem("umami.disabled");
  } catch {
    return false;
  }
}

export function demoStep(step: Step) {
  if (!allowed()) return;
  if (!tracker) {
    if (pending.length < 20) pending.push(step);
    return;
  }
  const payload = { website, hostname: location.hostname, url: "/demo/" + step };
  // Page views preserve Umami's visit counts. Actions are events only.
  if (!["sample-click", "chat-open", "login-failed"].includes(step)) {
    void tracker.track(payload).catch(() => {});
  }
  void tracker.track({ ...payload, name: "demo-" + step }).catch(() => {});
}

export function DemoRecordView() {
  const sent = useRef(false);
  useEffect(() => {
    if (!sent.current) demoStep("record");
    sent.current = true;
  }, []);
  return null;
}

export function DemoAnalytics({ src, id }: { src: string; id: string }) {
  const path = usePathname();
  const last = useRef("");
  useEffect(() => {
    if (last.current === path) return;
    last.current = path;
    if (path === "/login") {
      demoStep(new URLSearchParams(location.search).get("demo") === "1" ? "start" : "login");
    } else if (path === "/privacy") {
      demoStep("privacy");
    } else if (path.startsWith("/patients/")) {
      const section = path.split("/")[3];
      if (section === "calendar" || section === "documents" || section === "medications") {
        demoStep(section);
      } else if (section) demoStep("other-section");
    }
  }, [path]);

  useEffect(() => {
    function click(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      const action = event.target.closest("[data-demo-action]")?.getAttribute("data-demo-action");
      if (action === "sample-click" || action === "chat-open") demoStep(action);
    }
    document.addEventListener("click", click, true);
    return () => document.removeEventListener("click", click, true);
  }, []);

  return <Script src={src} data-website-id={id} data-auto-track="false"
    referrerPolicy="no-referrer" onReady={() => {
      website = id;
      tracker = (window as Window & { umami?: Tracker }).umami;
      if (tracker) pending.splice(0).forEach(demoStep);
    }} />;
}
