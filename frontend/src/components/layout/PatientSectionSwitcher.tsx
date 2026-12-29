"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ChevronDown, ChevronRight, LayoutGrid, Printer, Settings, Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { PATIENT_SECTIONS, PATIENT_SECTION_GROUPS, UNGROUPED_PATIENT_SECTIONS } from "@/lib/patientSections";

// Mobile-only section switcher: the current section name is the nav. Tapping it
// opens a dropdown (anchored right below it) of all the patient's sections, so
// the bottom bar stays calm (ADR 030, #80). The sections come in the same
// groups as in the sidebar: a coloured group row, its sections beneath, and
// only one group open — the one you are in, until you tap another.
// Renders nothing off patient pages.
export function PatientSectionSwitcher() {
  const pathname = usePathname();
  const tp = useTranslations("Patient");
  const tn = useTranslations("Nav");
  const [open, setOpen] = useState(false);
  // undefined: follow the current page; null: all shut
  const [fold, setFold] = useState<string | null>();

  const m = pathname.match(/^\/patients\/([^/]+)(?:\/([^/]+))?/);
  const patientId = m && m[1] !== "new" ? m[1] : null;
  if (!patientId) return null;
  const segment = m![2] ?? null; // null => overview

  const items = [
    { segment: null as string | null, href: `/patients/${patientId}`, label: tp("Overview"), Icon: LayoutGrid, tint: "bg-primary/10 text-primary" },
    ...PATIENT_SECTIONS.map((s) => ({ segment: s.segment, href: `/patients/${patientId}/${s.segment}`, label: tp(s.key), Icon: s.Icon, tint: s.tint })),
    // not a section, but without it the switcher said "Overview" on the handout page
    { segment: "handout", href: `/patients/${patientId}/handout`, label: tp("Handout"), Icon: Printer, tint: "bg-muted text-muted-foreground" },
    { segment: "manage", href: `/patients/${patientId}/manage`, label: tp("Manage"), Icon: Settings, tint: "bg-muted text-muted-foreground" },
  ];
  const current = items.find((i) => i.segment === segment) ?? items[0];
  const fixed = ["handout", "manage"];
  const ungrouped = UNGROUPED_PATIENT_SECTIONS.map((u) => u.segment);
  const currentGroup = PATIENT_SECTION_GROUPS.find((g) => segment && g.segments.includes(segment))?.key ?? null;
  const openGroup = fold === undefined ? currentGroup : fold;

  const link = (i: (typeof items)[number], nested = false) => {
    const active = i.segment === current.segment;
    return (
      <Link
        key={i.href}
        href={i.href}
        className={`flex items-center gap-3 rounded-lg px-2 py-2.5 text-sm ${nested ? "ml-4" : ""} ${active ? "bg-accent font-semibold" : "hover:bg-accent"}`}
      >
        <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${nested ? "text-muted-foreground" : i.tint}`}>
          <i.Icon className="size-4" />
        </span>
        <span className="flex-1 truncate">{i.label}</span>
        {active && <Check className="size-4 shrink-0 text-primary" />}
      </Link>
    );
  };

  return (
    <div className="lg:hidden relative">
      <button
        type="button"
        onClick={() => { setFold(undefined); setOpen((o) => !o); }}
        aria-expanded={open}
        className="flex w-full items-center gap-2 rounded-xl border bg-card px-4 py-2.5 text-left"
      >
        <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${current.tint}`}>
          <current.Icon className="size-4" />
        </span>
        <span className="flex-1 truncate font-semibold">{current.label}</span>
        <ChevronDown className={`size-5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <>
          {/* backdrop catches outside taps */}
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            className="absolute inset-x-0 top-full z-50 mt-2 max-h-[70vh] overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
            onClick={() => setOpen(false)}
          >
            {items.filter((i) => i.segment === null || ungrouped.includes(i.segment)).map((i) => link(i))}
            {PATIENT_SECTION_GROUPS.map((g) => {
              const shown = openGroup === g.key;
              return (
                <div key={g.key}>
                  <button
                    type="button"
                    aria-expanded={shown}
                    // the panel closes on any click; a group only opens or shuts
                    onClick={(e) => { e.stopPropagation(); setFold(shown ? null : g.key); }}
                    className={`flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left text-sm hover:bg-accent ${currentGroup === g.key ? "font-semibold" : ""}`}
                  >
                    <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted ${g.color}`}>
                      <g.Icon className="size-4" />
                    </span>
                    <span className="flex-1 truncate">{tn(g.key)}</span>
                    <ChevronRight className={`size-4 shrink-0 text-muted-foreground transition-transform ${shown ? "rotate-90" : ""}`} />
                  </button>
                  {shown && g.segments.map((seg) => link(items.find((i) => i.segment === seg)!, true))}
                </div>
              );
            })}
            {items.filter((i) => i.segment !== null && fixed.includes(i.segment)).map((i) => link(i))}
          </div>
        </>
      )}
    </div>
  );
}
