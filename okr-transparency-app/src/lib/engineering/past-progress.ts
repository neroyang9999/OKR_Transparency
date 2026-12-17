export type ReportEntry = {
  target: string;
  targetTranslation?: string;
  actual: string;
  analysis: string;
  score: number | null;
  raw?: string;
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

export function selectHistoryTeam(query: URLSearchParams, group: string, monthly: boolean) {
  query.set("tab", monthly ? "monthly" : "plan");
  if (group) query.set("group", group);
  else query.delete("group");
  if (group && monthly) query.set("scope", group);
  else query.delete("scope");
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

export function splitObjectives(teams: PastTeam[]) {
  const groups = teams.flatMap(team => team.objectives.map((objective, index) => ({
    team, objective, number: index + 1, items: team.items.filter(kr => kr.o === index + 1)
  })));
  // Keep every objective with its KRs, splitting only between objectives.
  const weight = (group: typeof groups[number]) => group.items.length + 0.7;
  const half = groups.reduce((sum, group) => sum + weight(group), 0) / 2;
  let left = 0, cut = 1, best = Infinity;
  for (let index = 0; index < groups.length - 1; index++) {
    left += weight(groups[index]);
    const difference = Math.abs(half - left);
    if (difference < best) { cut = index + 1; best = difference; }
  }
  return [groups.slice(0, cut), groups.slice(cut)].filter(column => column.length);
}
