import type { Entry, Group, Kr, Plan, Q4Plan } from "./model";
import { localizedValue } from "../../lib/okr/bilingual";

type Localized = { translations?: Record<string, string> };

function translate(data: Localized) {
  const t = (value: string) => data.translations?.[value] ?? value;
  function title(kr: Pick<Kr, "title" | "short" | "goal" | "original">) {
    return { ...kr, title:t(kr.title), short:t(kr.short), goal:t(kr.goal) };
  }
  function groups(items: Group[]): Group[] {
    return items.map(group => ({
      ...group, cn: t(group.cn),
      rows: group.rows.map(kr => ({
        ...kr, ...title(kr), note: kr.note && t(kr.note), extra: kr.extra && t(kr.extra),
        timeline: kr.timeline?.map(([date, label, short]): [string,string,string] => [date, t(label), t(short)])
      }))
    }));
  }
  return { t, title, groups };
}

// The editor and optimistic concurrency checks always use the unmodified entries.
export function displayEntries(items: Record<string, Entry>, english: boolean, translations?: Record<string, string>) {
  return Object.fromEntries(Object.entries(items).map(([id, entry]) => {
    const original = entry.note;
    const fallback = english && !id.endsWith("@12") ? translations?.[original] ?? original : original;
    const note = localizedValue(fallback, entry.noteLocalized, english ? "en" : "zh");
    return [id, { ...entry, note }];
  }));
}

export function englishQ1(data: Plan & Localized): Plan {
  const { t, groups } = translate(data);
  return { ...data, groups: groups(data.groups), entries: displayEntries(data.entries, true, data.translations),
    changes: data.changes.map(change => ({...change, from: t(change.from), to: t(change.to)})) };
}

export function localizedQ4(data: Q4Plan & Localized, english: boolean): Q4Plan {
  const entries = displayEntries(data.entries, english, data.translations);
  if (!english) return { ...data, entries };
  const { t, title, groups } = translate(data);
  return { ...data, groups: groups(data.groups), entries,
    references: Object.fromEntries(Object.entries(data.references).map(([id, ref]) => [id,{...ref, note:t(ref.note)}])),
    changes: Object.fromEntries(Object.entries(data.changes).map(([id, change]) => [
      id, {...change, note:t(change.note), october:change.october && title(change.october)}
    ])) };
}
