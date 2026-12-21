import type { ArchiveTeam } from "./archive";

export type ReportEntry = {
  target: string;
  targetTranslation?: string;
  actual: string;
  actualTranslation?: string;
  analysis: string;
  analysisTranslation?: string;
  score: number | null;
  raw?: string;
  reportedScore?: number;
  title?: string;
  change?: string;
  note: string;
  review?: { kind: "owner" | "score" | "basis"; zh: string; en: string };
  conflict?: { score: number; actual: string; analysis: string };
};

export type PastKr = {
  o: number;
  kr: number;
  goal: string;
  goalTranslation?: string;
  title: string;
  owner?: string;
  difference?: string;
  omitted?: boolean;
  entries: (ReportEntry | null)[];
};

export type PastTeam = {
  name: string;
  label: string;
  sources: (string | null)[];
  objectives: { title: string; original: string }[];
  items: PastKr[];
};

export type PastQuarter = { start: number; teams: PastTeam[]; conflictSource?: string; english?: Record<string,string> };

const aliases = [
  ["Software", "Software Engineering"], ["Hardware", "Hardware Engineering"],
  ["Advanced Technology", "Advanced Technologies"], ["QA", "QA Team"], ["System & Infra", "System & Infra Team"]
];

export function matchingTeam(names: string[], requested?: string | null) {
  if (!requested || names.includes(requested)) return requested || undefined;
  const group = aliases.find(group => group.includes(requested));
  return names.find(name => group?.includes(name));
}

// Omitted Master-only goals are outside the published denominator. Incomplete
// reports and mixed sources never become an engineering-wide average.
export function reportSummary(items: PastKr[], index: number) {
  let total = 0;
  let count = 0;
  let references = 0;
  const listed = items.filter(kr => !kr.omitted);
  for (const kr of listed) {
    const entry = kr.entries[index];
    if (entry?.score == null) continue;
    count++;
    total += entry.score;
    if (entry.conflict) references++;
  }
  const reference = references > 0 && count === references;
  const complete = count > 0 && count === listed.length && (references === 0 || reference);
  const reviews = listed.flatMap(({ o, kr, entries }) => {
    const review = entries[index]?.review;
    return review ? [{o, kr, ...review}] : [];
  });
  return { mean: complete ? total / count : null, count, references, reference, listed: listed.length, reviews };
}

export function reportDelta(item: PastKr, index: number) {
  const previous = item.entries[index - 1];
  const current = item.entries[index];
  if (item.omitted || previous?.score == null || current?.score == null || previous.conflict || current.conflict || current.change) return null;
  if (current.review && current.review.kind !== "owner") return null;
  return current.score - previous.score;
}

// Compare matched KRs, never differences of two independently calculated report means.
export function comparableChange(items: PastKr[], index: number) {
  const values = items.map(item => reportDelta(item, index)).filter(value => value !== null);
  const complete = [index - 1, index].every(i => {
    const summary = reportSummary(items, i);
    return summary.mean !== null && !summary.reference;
  });
  return {
    count: values.length,
    delta: complete && values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
  };
}

// Number against the unfiltered Master. Some archive sections omit the KR prefix.
export function numbered(text: string, fallback: string) {
  const match = text.match(/^(\[[^\]]+\])?\s*\(?(KR|O)\s*(\d+)\)?\s*[:：·]?\s*/i);
  const label = match ? match[2].toUpperCase() + match[3] : fallback;
  const goal = (match ? text.slice(match[0].length) : text).trim();
  return { label, goal, body: (match?.[1] ? match[1] + " " : "") + goal };
}

export function archiveRows(team: ArchiveTeam, report?: PastTeam) {
  return team.objectives.map((source, index) => {
    const objective = numbered(source.title, "O" + (index + 1));
    const rows = source.results.map((result, i) => {
      const kr = numbered(result.text, "KR" + (i + 1));
      const id = objective.label + "-" + kr.label;
      // Do not attach someone else's score after renumbering or a target change.
      const matches = report?.items.filter(item =>
        "O" + item.o === objective.label && "KR" + item.kr === kr.label && item.goal.trim() === kr.goal
      );
      const item = matches?.length === 1 ? matches[0] : undefined;
      const final = item?.omitted ? undefined : item?.entries[2];
      const score = final?.score ?? null;
      const status: "reference" | "owner" | "score" | "basis" | "missing" | "reported" = final?.conflict ? "reference" : final?.review?.kind ?? (score == null ? "missing" : "reported");
      return { id, kr, result, item, final, score, status, owner: result.owner || item?.owner };
    });
    return { source, objective, rows };
  });
}

export type ArchiveRow = ReturnType<typeof archiveRows>[number]["rows"][number];

// Only show an average when every KR has an undisputed closing score.
export function closingMean(rows: ArchiveRow[]) {
  if (!rows.length) return null;
  let sum = 0;
  for (const row of rows) {
    if (row.score == null || (row.status !== "reported" && row.status !== "owner")) return null;
    sum += row.score;
  }
  return sum / rows.length;
}
