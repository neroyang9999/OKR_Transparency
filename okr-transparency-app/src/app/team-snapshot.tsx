import { readFile } from "node:fs/promises";
import path from "node:path";
import Link from "next/link";
import { BookOpen } from "lucide-react";
import { readArchive, type ArchiveTeam } from "../lib/engineering/archive";
import { matchingTeam } from "../lib/engineering/past-progress";
import { plan, previewDir, previewEnabled } from "../lib/engineering/preview";
import type { Lang } from "../lib/i18n";
import { activePeriod, period as planningPeriod } from "./engineering/model";
import { TeamReferenceDrawer } from "./team-reference-drawer";

export function previewTeam(names: string[], requested?: string) {
  if (!requested) return;
  const key = (name: string) => name.toLowerCase().replace(/ team$/, "");
  return matchingTeam(names, requested) ?? names.find(name => key(name) === key(requested));
}

async function planningTeams(): Promise<ArchiveTeam[]> {
  let dictionary: Record<string,string> = {};
  try {
    dictionary = JSON.parse(await readFile(path.join(previewDir, "q1-teams-zh.json"), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return plan().teams.map(({team,objectives}) => ({
    name: team,
    objectives: objectives.map(({title,rows}) => ({
      title, summary: dictionary[title],
      results: rows.map(({title:text}) => ({ text, summary: dictionary[text] }))
    }))
  }));
}

// Resolve the reference independently. It never enters the team's period picker, draft or published data.
export async function TeamReference({team, lang, master, requested, returnHref}: {
  team: string; lang: Lang; master?: string; requested?: string; returnHref: string;
}) {
  if (!previewEnabled()) return null;
  const link = <Link href={returnHref + "&master=" + activePeriod} prefetch={false} scroll={false} replace
    className="ml-1 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-blue-700" aria-haspopup="dialog">
    <BookOpen size={14}/>{lang === "en" ? "Master reference" : "Master 参考"}
  </Link>;
  if (master !== activePeriod && master !== planningPeriod) return link;

  const archive = master === activePeriod ? (await readArchive()).find(q => q.period === activePeriod) : undefined;
  const teams = (master === planningPeriod ? await planningTeams() : archive?.teams ?? [])
    .filter(t => t.name !== "Engineering");
  const initialTeam = previewTeam(teams.map(t => t.name), requested || team);
  return <>
    {link}
    <TeamReferenceDrawer key={master} period={master} initialTeam={initialTeam} teams={teams}
      lang={lang} source={archive?.source} returnHref={returnHref}/>
  </>;
}
