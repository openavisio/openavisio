"use client";

import { useState, useTransition } from "react";
import { Link2, Check, Copy, ShieldAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { createShareLinkAction } from "../share-link-actions";
import { ShareLinkMail } from "../ShareLinkMail";

const EXPIRY_OPTIONS = [7, 30, 90];

/** Expiry, the button, and the link shown once: everything after "which documents". */
export function ShareLinkCreator({ patientId, selected, onCreated, onDone }: {
  patientId: string; selected: string[]; onCreated?: () => void; onDone: () => void;
}) {
  const t = useTranslations("ShareLinks");
  const [expiry, setExpiry] = useState(30);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  function create() {
    setError("");
    startTransition(async () => {
      const r = await createShareLinkAction(patientId, selected, expiry);
      if (r.error) setError(r.error);
      else {
        setCreatedUrl(r.url ?? "");
        setCreatedId(r.id ?? null);
        onCreated?.();
      }
    });
  }

  async function copy() {
    if (!createdUrl) return;
    await navigator.clipboard.writeText(createdUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (createdUrl !== null) {
    return (
      <div className="space-y-3">
        <div className="flex items-start gap-2 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 px-3 py-2 text-xs">
          <ShieldAlert className="size-4 shrink-0 mt-0.5" />
          <span>{t("copyOnceWarning")}</span>
        </div>
        <div className="flex items-center gap-2">
          <input
            readOnly
            value={createdUrl}
            className="flex-1 rounded-lg border bg-muted px-3 py-2 text-sm font-mono"
            onFocus={(e) => e.currentTarget.select()}
          />
          <button
            onClick={copy}
            className="flex items-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-3 py-2 text-sm font-medium hover:bg-primary/90"
          >
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
            {copied ? t("copied") : t("copy")}
          </button>
        </div>
        {createdId && createdUrl && <ShareLinkMail patientId={patientId} linkId={createdId} url={createdUrl} />}
        <button onClick={onDone} className="text-sm text-muted-foreground hover:text-foreground">
          {t("done")}
        </button>
      </div>
    );
  }

  return (
    <>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex items-center gap-3">
        <label className="text-sm text-muted-foreground">{t("expiry")}</label>
        <select
          value={expiry}
          onChange={(e) => setExpiry(Number(e.target.value))}
          className="rounded-lg border bg-background px-2 py-1.5 text-sm"
        >
          {EXPIRY_OPTIONS.map((d) => (
            <option key={d} value={d}>{t("days", { count: d })}</option>
          ))}
        </select>
      </div>
      <button
        onClick={create}
        disabled={pending || selected.length === 0}
        className="flex items-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-3 py-2 text-sm font-medium hover:bg-primary/90 disabled:opacity-50"
      >
        <Link2 className="size-4" />
        {pending ? t("creating") : t("createLink")}
      </button>
    </>
  );
}
