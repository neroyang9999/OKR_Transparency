import { isHandedOff, monthKey, type Entry, type Q4Plan } from "./model";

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
