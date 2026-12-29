"use client";

import { useEffect, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { reportProblem } from "@/lib/api";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Where a report goes when this Deployment names no operator: the project itself.
const PROJECT_MAIL = "info@openavisio.app";
const EVENT = "openavisio:report-problem";

/** Open the report dialog from anywhere; a document id adds how that document was read. */
export function openProblemReport(documentId?: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { documentId } }));
}

/** A text link that opens the dialog; usable from server components. */
export function ReportProblemLink({ documentId, className }: { documentId?: string; className?: string }) {
  const t = useTranslations("ReportProblem");
  return (
    <button type="button" onClick={() => openProblemReport(documentId)} className={className ?? "hover:text-foreground hover:underline"}>
      {t("Title")}
    </button>
  );
}

// One dialog for the whole app (ADR 053): the account menu, the mobile menu and
// the Verify page all open this one. It sends the user's words, the page and,
// for a document, counts of what was read. It never sends content.
export function ReportProblem() {
  const t = useTranslations("ReportProblem");
  const [open, setOpen] = useState(false);
  const [documentId, setDocumentId] = useState<string | undefined>();
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"write" | "sent" | "unsent" | "failed">("write");
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const onOpen = (e: Event) => {
      setDocumentId((e as CustomEvent<{ documentId?: string }>).detail?.documentId);
      setState("write");
      setOpen(true);
    };
    window.addEventListener(EVENT, onOpen);
    return () => window.removeEventListener(EVENT, onOpen);
  }, []);

  function send() {
    const page = window.location.pathname;
    startTransition(async () => {
      try {
        const r = await reportProblem({ message, page, document_id: documentId ?? null });
        setState(r.sent ? "sent" : "unsent");
        if (r.sent) setMessage("");
      } catch {
        setState("failed");
      }
    });
  }

  const mailto = () =>
    `mailto:${PROJECT_MAIL}?subject=${encodeURIComponent(t("MailSubject"))}` +
    `&body=${encodeURIComponent(`${message}\n\n---\n${window.location.host}${window.location.pathname}`)}`;

  return (
    <Dialog open={open} onOpenChange={(v) => !pending && setOpen(v)}>
      <DialogContent data-testid="report-problem">
        <DialogHeader>
          <DialogTitle>{t("Title")}</DialogTitle>
          <DialogDescription>{state === "sent" ? t("Sent") : t("Hint")}</DialogDescription>
        </DialogHeader>
        {state !== "sent" && (
          <div className="space-y-3">
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={5}
              maxLength={4000}
              autoFocus
              aria-label={t("Label")}
              placeholder={t("Placeholder")}
              className="w-full rounded-lg border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            />
            <p className="text-xs text-muted-foreground">{documentId ? t("AttachedDocument") : t("Attached")}</p>
            {state === "unsent" && (
              <p role="alert" className="text-sm">
                {t("Unsent")}{" "}
                <a href={mailto()} className="font-medium text-primary hover:underline">{t("SendAsMail", { mail: PROJECT_MAIL })}</a>
              </p>
            )}
            {state === "failed" && <p role="alert" className="text-sm text-destructive">{t("Failed")}</p>}
          </div>
        )}
        <DialogFooter>
          <button type="button" onClick={() => setOpen(false)} className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted">
            {state === "sent" ? t("Close") : t("Cancel")}
          </button>
          {state !== "sent" && (
            <button
              type="button"
              onClick={send}
              disabled={pending || message.trim().length < 3}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {pending ? t("Sending") : t("Send")}
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
