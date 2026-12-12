"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { createFeststellung, deleteFeststellung, updateFeststellung, type S } from "@/lib/api";
import { MERKZEICHEN, SCHWERBEHINDERT_FROM, merkzeichenKey } from "@/lib/feststellung";

type Row = S<"FeststellungDto">;
const inputCls = "w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary bg-background";

function Form({ patientId, row, onClose }: { patientId: string; row?: Row; onClose: () => void }) {
  const t = useTranslations("Feststellung");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [gdb, setGdb] = useState(row?.gdb ? String(row.gdb) : "");
  const [validFrom, setValidFrom] = useState(row?.valid_from ?? "");
  const [validUntil, setValidUntil] = useState(row?.valid_until ?? "");
  const [ausweis, setAusweis] = useState(row?.ausweis_valid_until ?? "");
  const [marks, setMarks] = useState<string[]>(row?.merkzeichen ?? []);
  const [impairments, setImpairments] = useState((row?.impairments ?? []).join("\n"));
  const [authority, setAuthority] = useState(row?.authority ?? "");
  const [fileRef, setFileRef] = useState(row?.file_reference ?? "");
  const [note, setNote] = useState(row?.note ?? "");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const data = {
      gdb: gdb ? Number(gdb) : null, valid_from: validFrom || null, valid_until: validUntil || null,
      ausweis_valid_until: ausweis || null, merkzeichen: marks as S<"FeststellungCreateRequest">["merkzeichen"],
      impairments: impairments.split("\n"), authority: authority || null, file_reference: fileRef || null, note: note || null,
    };
    startTransition(async () => {
      try {
        if (row) await updateFeststellung(row.id, data);
        else await createFeststellung(patientId, data);
        onClose();
        router.refresh();
      } catch {
        setError(t("SaveError"));
      }
    });
  }

  function remove() {
    if (!row) return;
    startTransition(async () => {
      await deleteFeststellung(row.id).catch(() => setError(t("SaveError")));
      onClose();
      router.refresh();
    });
  }

  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between mb-4">
        <span className="text-sm font-semibold">{row ? t("EditTitle") : t("AddTitle")}</span>
        <button onClick={onClose} aria-label={t("Cancel")} className="text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
      </div>
      {error && <div className="rounded-lg bg-destructive/10 text-destructive px-4 py-3 text-sm mb-4">{error}</div>}
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1.5 block">
            <span className="text-sm font-medium">{t("Gdb")}</span>
            <select value={gdb} onChange={(e) => setGdb(e.target.value)} className={inputCls}>
              <option value="">{t("NoGdb")}</option>
              {[20, 30, 40, 50, 60, 70, 80, 90, 100].map((g) => <option key={g} value={g}>{t("GdbValue", { gdb: g })}</option>)}
            </select>
          </label>
          <label className="space-y-1.5 block">
            <span className="text-sm font-medium">{t("ValidFrom")}</span>
            <input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} className={inputCls} />
          </label>
          <label className="space-y-1.5 block">
            <span className="text-sm font-medium">{t("ValidUntil")}</span>
            <input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} className={inputCls} />
          </label>
          <label className="space-y-1.5 block">
            <span className="text-sm font-medium">{t("AusweisUntil")}</span>
            <input type="date" value={ausweis} onChange={(e) => setAusweis(e.target.value)} className={inputCls} />
          </label>
        </div>
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium">{t("Merkzeichen")}</legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
            {MERKZEICHEN.map(({ code, key }) => (
              <label key={code} className="flex items-start gap-2 rounded-md px-2 py-1 hover:bg-muted/50 cursor-pointer text-sm">
                <input type="checkbox" className="size-4 mt-0.5 shrink-0" checked={marks.includes(code)}
                  onChange={() => setMarks((m) => (m.includes(code) ? m.filter((x) => x !== code) : [...m, code]))} />
                <span><span className="font-medium">{code}</span> <span className="text-muted-foreground">{t(`merkzeichen.${key}`)}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="space-y-1.5 block">
          <span className="text-sm font-medium">{t("Impairments")}</span>
          <textarea rows={3} value={impairments} onChange={(e) => setImpairments(e.target.value)} className={inputCls}
            placeholder={t("ImpairmentsHint")} />
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1.5 block">
            <span className="text-sm font-medium">{t("Authority")}</span>
            <input type="text" value={authority} onChange={(e) => setAuthority(e.target.value)} className={inputCls} />
          </label>
          <label className="space-y-1.5 block">
            <span className="text-sm font-medium">{t("FileReference")}</span>
            <input type="text" value={fileRef} onChange={(e) => setFileRef(e.target.value)} className={inputCls} />
          </label>
        </div>
        <label className="space-y-1.5 block">
          <span className="text-sm font-medium">{t("Note")}</span>
          <input type="text" value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} />
        </label>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button type="submit" disabled={pending}
            className="rounded-lg bg-primary text-primary-foreground px-4 py-2 text-sm font-medium hover:bg-primary/90 disabled:opacity-50">
            {pending ? t("Saving") : t("Save")}
          </button>
          <button type="button" onClick={onClose} className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted">{t("Cancel")}</button>
          {row && (
            <button type="button" onClick={remove} disabled={pending}
              className="ml-auto inline-flex items-center gap-1 text-sm text-destructive hover:text-destructive/80 disabled:opacity-50">
              <Trash2 className="size-4" /> {t("Delete")}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

export function FeststellungSection({ patientId, rows }: { patientId: string; rows: Row[] }) {
  const t = useTranslations("Feststellung");
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const current = rows[0];

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{t("Title")}</h2>
        <button onClick={() => setEditing(editing === "new" ? null : "new")}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-3 py-1.5 text-sm font-medium hover:bg-primary/90">
          <Plus className="h-4 w-4" /> {t("AddTitle")}
        </button>
      </div>

      {editing && <Form key={editing === "new" ? "new" : editing.id} patientId={patientId}
        row={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}

      {!current ? (
        <p className="text-sm text-muted-foreground">{t("Empty")}</p>
      ) : (
        <div className="rounded-xl border bg-card p-5 space-y-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-3xl font-semibold tabular-nums">{current.gdb ? t("GdbValue", { gdb: current.gdb }) : "—"}</span>
            {current.valid_from && <span className="text-sm text-muted-foreground">{t("Since", { date: current.valid_from })}</span>}
            {current.gdb && current.gdb >= SCHWERBEHINDERT_FROM && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">{t("Schwerbehindert")}</span>
            )}
            <button onClick={() => setEditing(current)} className="ml-auto inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
              <Pencil className="size-3.5" /> {t("Edit")}
            </button>
          </div>
          {current.merkzeichen.length > 0 && (
            <ul className="space-y-1 text-sm">
              {current.merkzeichen.map((m) => (
                <li key={m}><span className="font-medium">{m}</span> <span className="text-muted-foreground">{t(`merkzeichen.${merkzeichenKey(m)}`)}</span></li>
              ))}
            </ul>
          )}
          {current.impairments.length > 0 && (
            <div className="text-sm">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{t("Impairments")}</p>
              <ul className="list-disc pl-5">{current.impairments.map((s) => <li key={s}>{s}</li>)}</ul>
            </div>
          )}
          <div className="text-sm text-muted-foreground">
            {[current.ausweis_valid_until && t("AusweisValue", { date: current.ausweis_valid_until }), current.authority,
              current.file_reference && `${t("FileReference")}: ${current.file_reference}`].filter(Boolean).join(" · ")}
          </div>
          {current.valid_until && (
            <p className="text-sm rounded-lg bg-muted px-3 py-2">{t("Befristet", { date: current.valid_until })}</p>
          )}
        </div>
      )}

      {rows.length > 1 && (
        <div className="rounded-xl border bg-card overflow-hidden">
          <h3 className="font-semibold px-5 pt-5 pb-3">{t("History")}</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-muted-foreground">
                <tr>
                  <th className="text-left px-4 py-2 font-medium">{t("ValidFrom")}</th>
                  <th className="text-left px-4 py-2 font-medium">{t("Gdb")}</th>
                  <th className="text-left px-4 py-2 font-medium">{t("Merkzeichen")}</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t">
                    <td className="px-4 py-2 tabular-nums">{r.valid_from ?? "—"}</td>
                    <td className="px-4 py-2 font-medium">{r.gdb ?? "—"}</td>
                    <td className="px-4 py-2">{r.merkzeichen.join(", ") || "—"}</td>
                    <td className="px-4 py-2 text-right">
                      <button onClick={() => setEditing(r)} aria-label={t("Edit")} className="text-muted-foreground hover:text-foreground">
                        <Pencil className="size-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
