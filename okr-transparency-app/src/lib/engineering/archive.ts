import { readFile } from "node:fs/promises";
import path from "node:path";
import { cache } from "react";
import { engineeringLive, previewDir, previewEnabled, snapshotDir } from "./preview";
import { activePeriod, period, quarterHref } from "../../app/engineering/model";
import { matchingTeam, type PastQuarter } from "./past-progress";

type Result = { text: string; summary?: string; owner?: string; actual?: string; actualTranslation?: string; completion?: string; variance?: string; varianceTranslation?: string };
export type ArchiveTeam = { name: string; source?: string; objectives: { title: string; summary?: string; results: Result[] }[] };
type ArchiveQuarter = { period: string; source: string; teams: ArchiveTeam[] };

const dictionary = cache(async (file: "history-english" | "history-translations"): Promise<Record<string, string>> => {
  try {
    return JSON.parse(await readFile(path.join(previewEnabled() ? previewDir : snapshotDir(), file + ".json"), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
});

export async function reportedActuals(actuals: Record<string, string>, english: boolean) {
  if (english) return actuals;
  const translations = await dictionary("history-translations");
  return Object.fromEntries(Object.entries(actuals).map(([key, value]) => [key, translations[value] ?? value]));
}

// Derive review notes from matching source rows without changing reported scores.
export function flagDiscrepancies(periodId: string, data: PastQuarter, teams: ArchiveTeam[]) {
  const endMonth = Number(periodId.at(-1)) * 3;
  for (const team of data.teams) {
    const master = teams.find(t => t.name === team.name);
    const owners = new Set(team.items.map(item => item.owner));
    for (const item of team.items) {
      for (const entry of item.entries) {
        const owner = entry?.target.match(/\[([^\]]+)\]\s*$/)?.[1];
        if (entry && owner && item.owner && owner !== item.owner && owners.has(owner)) {
          entry.review = {
            kind: "owner",
            zh: `署名待核 · Master 署名 ${item.owner}，月报署名 ${owner}。`,
            en: `Owner needs review. Master lists ${item.owner}. The monthly report lists ${owner}.`
          };
        }
      }
      const [, prior, final] = item.entries;
      if (final?.score == null || final.conflict) continue;
      const fraction = prior?.actual.match(/^(\d+)\/(\d+)$/);
      const percent = final.actual.match(/^(\d+(?:\.\d+)?)%$/);
      const target = final.target.match(/\d+(?:\.\d+)?%/)?.[0];
      if (prior?.score != null && prior.score !== final.score && prior.target === final.target && target &&
          fraction && percent && Number(fraction[2]) > 0 && Number(fraction[1]) * 100 === Number(percent[1]) * Number(fraction[2])) {
        final.review = {
          kind: "basis",
          zh: `评分口径待核 · 目标均为 ${target}。${endMonth-1} 月实绩 ${prior.actual}，${endMonth} 月实绩 ${final.actual}，原表分别计 ${prior.score}% 和 ${final.score}%。保留两月原分，不计算涨跌。`,
          en: `Scoring needs review. Both months targeted ${target}. Actuals of ${prior.actual} and ${final.actual} received scores of ${prior.score}% and ${final.score}%. The scores are preserved and excluded from the change.`
        };
      }
      for (const result of master?.objectives[item.o - 1]?.results ?? []) {
        const prefix = result.text.match(/^\[(\d+(?:\.\d+)?)%\]KR(\d+): /);
        if (!prefix || Number(prefix[2]) !== item.kr || result.text.slice(prefix[0].length) !== item.goal ||
            Number(prefix[1]) === final.score) continue;
        final.review = {
          kind: "score",
          zh: `分数冲突 · Master 标注 [${prefix[1]}%]，${endMonth} 月月报为 ${final.score}%。月报均值保留 ${final.score}%，不计算该项涨跌。`,
          en: `Scores differ. Master shows [${prefix[1]}%] and the final report shows ${final.score}%. The report average uses ${final.score}%. This KR is excluded from the change.`
        };
      }
    }
  }
  return data;
}

export async function readPastProgress(periodId: string, teams: ArchiveTeam[]): Promise<PastQuarter | null> {
  if (!previewEnabled() && !engineeringLive()) return null;
  try {
    const file = await readFile(path.join(previewEnabled() ? previewDir : snapshotDir(), "history-progress.json"), "utf8");
    const progress: Record<string, PastQuarter> = JSON.parse(file);
    const data = progress[periodId];
    if (!data) return null;
    // The Q3 Hardware export used weekly figures in place of a disputed September report.
    // Keep the company report in details only, never as a confirmed quarter-end score.
    if (periodId === "2026-q3") {
      const hardware = data.teams.find(team => team.name === "Hardware");
      if (hardware) {
        hardware.sources[2] = data.conflictSource ?? null;
        for (const item of hardware.items) {
          const entry = item.entries[2];
          if (!entry?.conflict) continue;
          const {score, actual, analysis} = entry.conflict;
          item.entries[2] = { target:entry.target, score:null, reportedScore:score, actual, analysis, note:"" };
        }
      }
    }
    const [headings, translations] = await Promise.all([dictionary("history-english"), dictionary("history-translations")]);
    for (const team of data.teams) for (const item of team.items) {
      item.goalTranslation = translations[item.goal];
      for (const e of item.entries) {
        if (!e) continue;
        if (e.target) e.targetTranslation = translations[e.target];
        if (e.actual) e.actualTranslation = translations[e.actual];
        if (e.analysis) e.analysisTranslation = translations[e.analysis];
      }
    }
    const titles = data.teams.flatMap(team => [
      ...team.objectives.map(o => o.title),
      ...team.items.flatMap(item => [item.title, item.difference, ...item.entries.flatMap(e => [e?.title, e?.change])])
    ]);
    data.english = Object.fromEntries(titles.flatMap(t => t && headings[t] ? [[t, headings[t]]] : []));
    return flagDiscrepancies(periodId, data, teams);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function readArchive(): Promise<ArchiveQuarter[]> {
  if (!previewEnabled() && !engineeringLive()) return [];
  try {
    const archive: ArchiveQuarter[] = JSON.parse(await readFile(path.join(previewEnabled() ? previewDir : snapshotDir(), "history.json"), "utf8"));
    const [headings, translations] = await Promise.all([dictionary("history-english"), dictionary("history-translations")]);
    for (const quarter of archive) {
      if (quarter.period === "2026-q2" || quarter.period === "2026-q3") {
        quarter.teams = quarter.teams.filter(team => ["Software", "Hardware", "Hardware Engineering",
          "Advanced Technology", "Advanced Technologies"].includes(team.name));
      }
      if (quarter.period !== activePeriod) {
        quarter.source = "";
        for (const team of quarter.teams) delete team.source;
      }
    }
    for (const { teams } of archive) for (const team of teams) for (const o of team.objectives) {
      o.summary = translations[o.title] ?? headings[o.title];
      for (const r of o.results) {
        r.summary = translations[r.text] ?? headings[r.text];
        if (r.actual) r.actualTranslation = translations[r.actual];
        if (r.variance) r.varianceTranslation = translations[r.variance];
      }
    }
    return archive;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

// Client-side team filters can change after rendering. Only send names for other quarters.
export function quarterChoices(archive: ArchiveQuarter[], english: boolean, group?: string) {
  return [
    { id: period, href: quarterHref(period, english) },
    ...archive.map(item => {
      const teams = item.teams.map(team => team.name);
      return { id: item.period, teams, href: quarterHref(item.period, english, item.period === activePeriod ? undefined : matchingTeam(teams, group)) };
    })
  ];
}
