"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, LockKeyhole } from "lucide-react";
import { useState } from "react";
import type { ArchiveTeam } from "../lib/engineering/archive";
import type { Lang } from "../lib/i18n";
import { numbered } from "../lib/engineering/past-progress";
import { Overlay } from "./engineering/board";
import { activePeriod, period as planningPeriod, quarterLabel } from "./engineering/model";
import { Wording } from "./engineering/wording";

export function TeamReferenceDrawer({ period, teams, initialTeam, returnHref, lang, source }: {
  period: string; teams: ArchiveTeam[]; initialTeam?: string; returnHref: string; lang: Lang; source?: string;
}) {
  const router = useRouter();
  const [name,setName] = useState(initialTeam ?? "");
  const team = teams.find(item => item.name === name);
  const en = lang === "en";
  return <div className="contents [--edge:#dce4ef] [--ink:#18283f]">
    <Overlay side title={en ? "Master reference" : "Master 参考"}
      close={() => router.replace(returnHref, {scroll:false})}>
      <div className="mb-3 flex items-center gap-2 text-xs text-slate-500">
        <LockKeyhole size={14}/>{en ? "Read only · Separate from team submissions" : "只读 · 独立于团队填报"}
        {source && <a href={source} target="_blank" rel="noopener noreferrer"
          className="ml-auto inline-flex items-center gap-1 text-blue-700">
          {en ? "Source" : "查看原表"}<ExternalLink size={13}/>
        </a>}
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center rounded-lg border border-slate-200 p-0.5 text-sm">
          {[activePeriod,planningPeriod].map(id =>
            <Link key={id} href={returnHref + "&master=" + id + (name ? "&refTeam=" + encodeURIComponent(name) : "")}
              prefetch={false} scroll={false} replace aria-current={id === period ? "page" : undefined}
              className="rounded-md px-2.5 py-1.5 font-medium text-slate-600 hover:text-blue-700 aria-[current=page]:bg-blue-50 aria-[current=page]:text-blue-700">
              {quarterLabel(id)}
            </Link>
          )}
        </div>
        <select aria-label={en ? "Reference team" : "参考团队"} value={name}
          onChange={event => setName(event.target.value)}
          className="h-10 min-w-36 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm">
          <option value="" disabled>{en ? "Choose a team" : "选择参考团队"}</option>
          {teams.map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
        </select>
      </div>
      {!team ? <p className="text-slate-500">{en ? "Choose a team to view its goals for this quarter." : "选择子团队，查看该季度的目标与关键结果。"}</p>
        : !team.objectives.length ? <p>{en ? "No OKRs in the source document." : "原表暂无该团队的目标。"}</p>
        : team.objectives.map((o,i) => {
          const objective = numbered(o.title,"O" + (i+1));
          return <section key={i} className="mb-4">
            <div className="flex items-baseline gap-2 rounded-md bg-slate-100 px-3 py-2 font-semibold">
              <span className="shrink-0 text-xs text-slate-500">{objective.label}</span>
              <Wording original={objective.body} translation={o.summary} english={en}/>
            </div>
            <ul className="divide-y divide-slate-100">
              {o.results.map((r,j) => {
                const kr = numbered(r.text,"KR" + (j+1));
                return <li key={j} className="flex items-baseline gap-3 px-3 py-3 leading-6">
                  <span className="shrink-0 text-xs text-slate-500">{kr.label}</span>
                  <Wording original={kr.body} translation={r.summary} english={en}/>
                </li>;
              })}
            </ul>
          </section>;
        })}
    </Overlay>
  </div>;
}
