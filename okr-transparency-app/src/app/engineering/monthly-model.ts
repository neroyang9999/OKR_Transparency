import { isHandedOff, monthKey, type Entry, type GoalChange, type Kr, type Q4Plan, type Reference } from "./model";

/** `by` names the administrator who filed the entry. It is absent when the owner filed it. */
export type FiledEntry = Entry & { by?: string };

export function filedBy(entry: FiledEntry | undefined, english: boolean) {
  if (!entry?.by) return "";
  return english ? "Filed by " + entry.by : "由 " + entry.by + " 代填";
}

export type Row = {
  kr: Kr;
  number: number;
  current?: Entry;
  prior?: Entry;
  change: number | null;
  handedOff: boolean;
  exception?: GoalChange;
  reference?: Reference;
};

export function monthRow(kr: Kr, number: number, month: number, entries: Record<string, Entry>, q4?: Q4Plan): Row {
  const change = q4?.changes[kr.id];
  const handedOff = isHandedOff(q4, kr.id, month);
  const exception = month === 11 || handedOff ? change : undefined;
  const current = handedOff ? undefined : entries[monthKey(kr.id, month)];
  const prior = month === (q4 ? 10 : 1) ? undefined : entries[monthKey(kr.id, month - 1)];
  return {
    kr: month === 10 && change?.october ? { ...kr, ...change.october } : kr,
    number, current, prior, exception, handedOff,
    reference: month === 12 && !handedOff ? q4?.references[kr.id] : undefined,
    change: current && prior && !exception ? current.score - prior.score : null
  };
}

export function reviewRows(rows: Row[], elapsed: number) {
  return {
    watch: rows.filter(row => row.current?.flag || (row.change !== null && row.change <= 0)),
    below: rows.filter(row => row.current && row.exception?.kind !== "移交" && row.current.score < elapsed),
    due: rows.filter(row => !row.current && !row.handedOff)
  };
}

export function meanOf(rows: Row[], field: "current" | "prior" = "current") {
  const values = rows.flatMap(row => !row.handedOff && row[field] ? [row[field].score] : []);
  return values.length ? values.reduce((sum, n) => sum + n, 0) / values.length : null;
}

// Published totals describe each report as it was. Individual deltas require the same target.
export function summarize(rows: Row[], publishedPair: boolean) {
  const eligible = rows.filter(row => !row.handedOff);
  const filled = eligible.filter(row => row.current);
  const comparable = filled.filter(row => row.change !== null);
  const flat = comparable.filter(row => row.change === 0);
  const lost = comparable.filter(row => Number(row.change) < 0).sort((a, b) => Number(a.change) - Number(b.change));
  const current = meanOf(filled);
  const mixed = !publishedPair && filled.length > 0 && comparable.length !== filled.length;
  const base = publishedPair ? eligible : comparable;
  const previous = meanOf(base, "prior");
  const end = meanOf(base);
  const diff = end == null || previous == null ? null : end - previous;
  const comparablePrior = meanOf(comparable, "prior");
  const comparableCurrent = meanOf(comparable);
  const comparableDiff = comparableCurrent == null || comparablePrior == null ? null : comparableCurrent - comparablePrior;
  return { eligible, filled, comparable, flat, lost, current, previous, diff, mixed, comparablePrior, comparableCurrent, comparableDiff };
}

// Published reports stop at month-end. Q1 is a simulation at the selected month-end.
export function quarterTime(month: number, now: Date) {
  const simulated = month <= 3;
  const year = simulated ? 2027 : 2026;
  const start = Date.UTC(year, simulated ? 0 : 9, 1);
  const end = Date.UTC(year, simulated ? 3 : 12, 1);
  const monthEnd = Date.UTC(year, month, 1);
  const day = 86400000;
  const shanghaiTomorrow = (Math.floor((now.getTime() + 8 * 3600000) / day) + 1) * day;
  const through = simulated ? monthEnd : Math.min(monthEnd, shanghaiTomorrow);
  const date = new Date(through - day);
  return {
    elapsed: Math.max(0, Math.round(100 * (through - start) / (end - start))),
    asOf: (date.getUTCMonth() + 1) + "/" + date.getUTCDate()
  };
}
