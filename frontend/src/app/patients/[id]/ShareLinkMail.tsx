"use client";

import { useState, useTransition } from "react";
import { Check, Mail } from "lucide-react";
import { useTranslations } from "next-intl";
import { sendShareLinkEmailAction } from "./share-link-actions";

/** Mail the link just created to one address (#33). Copying it stays the main way. */
export function ShareLinkMail({ patientId, linkId, url }: { patientId: string; linkId: string; url: string }) {
  const t = useTranslations("ShareLinks");
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function send(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    startTransition(async () => {
      const r = await sendShareLinkEmailAction(patientId, linkId, url, email.trim());
      if (r.error) setError(r.error);
      else {
        setSentTo((prev) => [...prev, email.trim()]);
        setEmail("");
      }
    });
  }

  return (
    <form onSubmit={send} className="space-y-2">
      <label className="block text-sm text-muted-foreground" htmlFor={`share-mail-${linkId}`}>{t("mailLabel")}</label>
      <div className="flex items-center gap-2">
        <input
          id={`share-mail-${linkId}`}
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t("mailPlaceholder")}
          className="flex-1 rounded-lg border bg-background px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={pending || !email.trim()}
          className="flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
        >
          <Mail className="size-4" />
          {pending ? t("mailSending") : t("mailSend")}
        </button>
      </div>
      <p className="text-xs text-muted-foreground">{t("mailHint")}</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {sentTo.map((to) => (
        <p key={to} role="status" className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400">
          <Check className="size-4" />
          {t("mailSent", { email: to })}
        </p>
      ))}
    </form>
  );
}
