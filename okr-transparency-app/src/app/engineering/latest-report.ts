import { isHandedOff, monthKey, monthLabel, type Entry, type Q4Plan } from "./model";

export type LatestReport = { month: number; entry: Entry };

export function latestReport(data: Q4Plan, id: string): LatestReport | undefined {
  for (const month of [12, 11, 10]) {
    // October predates the November revisions. Handed-off KRs stop reporting in December.
    if (isHandedOff(data, id, month) || (month === 10 && data.changes[id])) continue;
    const entry = data.entries[monthKey(id, month)];
    if (!entry || !Number.isFinite(entry.score) || entry.score < 0 || entry.score > 100) continue;
    if (typeof entry.note !== "string" || !entry.note.trim()) continue;
    if ("simulated" in entry && entry.simulated) continue;
    return { month, entry };
  }
}

export function latestReports(data: Q4Plan): Record<string, LatestReport | undefined> {
  return Object.fromEntries(data.groups.flatMap(group =>
    group.rows.map(({ id }) => [id, latestReport(data, id)])
  ));
}

const reportMonths = [10, 11, 12];

// The three months in one line. A score given against a replaced target is left out, as above.
export function reportTrend(data: Q4Plan, id: string, english: boolean) {
  return reportMonths.map(month => {
    if (isHandedOff(data, id, month)) return english ? "moved" : "移交";
    if (month === 10 && data.changes[id]) return "—";
    const entry = data.entries[monthKey(id, month)];
    return entry ? String(entry.score) : english ? "due" : "待填";
  }).join(" → ");
}

export function reportNotes(data: Q4Plan, id: string, english: boolean) {
  const latest = latestReport(data, id);
  if (!latest) return [];
  const earlier = reportMonths.filter(month => month < latest.month && !(month === 10 && data.changes[id]))
    .map(month => ({ month, entry: data.entries[monthKey(id, month)] }));
  if (earlier.length === 2 && latest.entry.score === 0 && earlier.every(({ entry }) => entry?.score === 0)) {
    return [english ? "0% for three months" : "连续三个月为 0"];
  }
  const before = earlier.at(-1);
  if (!before?.entry || before.month !== latest.month - 1 || before.entry.score <= latest.entry.score) return [];
  const points = Number((before.entry.score - latest.entry.score).toFixed(1));
  return [english ? `${points} pts below ${monthLabel(before.month, true)}` : `比 ${monthLabel(before.month, false)}低 ${points} 分`];
}
