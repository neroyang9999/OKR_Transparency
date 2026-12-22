import type { LocalizedText } from "../../lib/okr/types";

export type Entry = { score: number; note: string; noteLocalized?: LocalizedText; flag: boolean };
export type Kr = {
  id: string;
  /** Number in the source document, when it differs from the row position. */
  label?: string;
  title: string;
  short: string;
  owner: string;
  ownerHref?: string;
  goal: string;
  original: string;
  note?: string;
  extra?: string;
  timeline?: [string, string, string][];
};
export type Group = { id: string; cn: string; en: string; rows: Kr[] };
export type Reference = { date: string; note: string; source: string };
export type GoalChange = {
  kind: "改写" | "替换" | "移交";
  note: string;
  october?: Pick<Kr, "title" | "short" | "goal" | "original">;
};
export type Q4Plan = {
  groups: Group[];
  entries: Record<string, Entry>;
  changes: Record<string, GoalChange>;
  references: Record<string, Reference>;
  reports: Record<number, string>;
  actuals: Record<string, string>;
};
export type Change = { id: string; before: string; from: string; to: string };
export type Plan = {
  groups: Group[];
  entries: Record<string, Entry>;
  changes: Change[];
  teams: { team: string; objectives: {title: string; rows: {title: string; owner: string}[]}[] }[];
};

// Not "the current quarter": these name the imported Q1 plan and the Q4 report,
// whose December lives outside the archive. Changing them hides Q4's monthly
// scores. Read stages with quarterStatusOf() and landingQuarter() instead.
export const period = "2027-q1";
export const activePeriod = "2026-q4";
export function isHandedOff(plan: Q4Plan | undefined, id: string, month: number) {
  return month === 12 && plan?.changes[id]?.kind === "移交";
}
export function monthLabel(month: number, english: boolean) {
  return english ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][month - 1] : month + " 月";
}
export function monthSpan(start: number, english: boolean) {
  return [0, 1, 2].map(i => english ? monthLabel(start + i, true) : start + i).join(" → ") + (english ? "" : " 月");
}
export function quarterStatus(id: string, english: boolean, revision = false) {
  if (id === activePeriod) return english ? "In progress" : "进行中";
  if (id !== period) return english ? "Archived" : "已归档";
  if (revision) return english ? "In revision" : "修订中";
  return english ? "Planning" : "规划中";
}
export const quarterLabel = (id: string) => id.toUpperCase().replace("-", " ");
export function quarterHref(id: string, english: boolean, group?: string) {
  const params = new URLSearchParams({ period: id });
  if (group && id !== period) params.set("group", group);
  if (english) params.set("lang", "en");
  return "/engineering?" + params.toString();
}
export const monthKey = (id: string, month: number) => id + "@" + month;
export const validMonth = (value: string | undefined) => value === "1" || value === "3" ? Number(value) : 2;
export function currentEntry(entries: Plan["entries"], id: string) {
  return entries[monthKey(id, 3)] ?? entries[monthKey(id, 2)] ?? entries[monthKey(id, 1)];
}
export function teamObjectiveId(teamIndex: number, index: number) {
  return "Q1-G" + (teamIndex+1) + "-O" + (index+1);
}
export function engineeringLink(month: number, kr?: string) {
  const q = new URLSearchParams({ period, tab: "monthly", month: String(month) });
  if (kr) q.set("edit", kr);
  return "/engineering?" + q.toString();
}
