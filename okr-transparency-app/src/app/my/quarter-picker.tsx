"use client";

import { useCalendar } from "@/components/quarter-calendar";
import { hrefWithLang, type Lang } from "@/lib/i18n";
import type { Period } from "@/lib/periods";
import { actionQuarterCaption } from "./quarter";

export function ActionQuarterPicker({ selected, periods, lang }: {
  selected: string; periods: Period[]; lang: Lang;
}) {
  const { calendar } = useCalendar();
  const english = lang === "en";
  const choices = calendar?.periods ?? periods;
  return <select className="h-9 max-w-full cursor-pointer rounded-md border border-border bg-white px-2 text-sm font-medium text-slate-700"
    aria-label={english ? "Select quarter" : "选择季度"} value={selected}
    onChange={event => location.assign(hrefWithLang("/my?period=" + encodeURIComponent(event.target.value), lang))}>
    {!choices.some(p => p.id === selected) && <option value={selected}>{selected.toUpperCase().replace("-", " ")}</option>}
    {choices.map(p => <option key={p.id} value={p.id}>{p.shortLabel} · {actionQuarterCaption(p, english)}</option>)}
  </select>;
}
