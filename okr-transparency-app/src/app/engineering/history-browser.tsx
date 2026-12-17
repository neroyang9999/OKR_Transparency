"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ExternalLink, Search } from "lucide-react";
import type { Lang } from "@/lib/i18n";
import type { ArchiveTeam } from "@/lib/engineering/archive";
import { matchingTeam, type reportSummary } from "@/lib/engineering/past-progress";
import { quarterHref } from "./model";

function numbered(text: string, fallback: string) {
  // Preserve the original numbering, including skipped KRs and completion prefixes.
  const match = text.match(/^(\[[^\]]+\])?\s*\(?(KR|O)\s*(\d+)\)?\s*[:：·]?\s*/i);
  return match ? { label: match[2] + match[3], body: (match[1] ? match[1] + " " : "") + text.slice(match[0].length) }
    : { label: fallback, body: text };
}

export function HistoryBrowser({ period, teams, selected, lang, results }: {
  period: string; teams: ArchiveTeam[]; selected?: string; lang: Lang;
  results?: Record<string, ReturnType<typeof reportSummary>> | null;
}) {
  const [query, setQuery] = useState("");
  const params = useSearchParams();
  const group = matchingTeam(teams.map(t => t.name), params.get("group") ?? params.get("scope") ?? (params.has("tab") ? undefined : selected));
  const month = params.get("month");
  const zh = lang === "zh";
  const term = query.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(term);
  const filtered = teams.map(team => matches(team.name) ? team : {
    ...team,
    objectives: team.objectives.filter(o => matches(o.title) || matches(o.summary ?? "") || o.results.some(r => matches(Object.values(r).join(" "))))
  }).filter(t => t.objectives.length || matches(t.name));
  const current = filtered.find(t => t.name === group) ?? filtered[0];
  const result = current && results?.[current.name];
  const hasMetrics = current?.objectives.some(o => o.results.some(r => r.owner));
  const count = (team: ArchiveTeam) => team.objectives.reduce((n, o) => n + o.results.length, 0);

  return (
    <div className="grid items-start gap-4 md:grid-cols-[260px_1fr]">
      <aside className="rounded-xl border border-slate-200 bg-white p-3 md:sticky md:top-3 md:max-h-[calc(100vh-24px)] md:overflow-auto">
        <label className="mb-3 flex items-center gap-2 rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-500 focus-within:border-blue-400">
          <Search size={16} />
          <input type="search" placeholder={zh ? "搜索本季度团队或 OKR" : "Search teams or OKRs"} value={query}
            aria-label={zh ? "搜索本季度团队或 OKR" : "Search teams or OKRs"} onChange={e => setQuery(e.target.value)}
            className="min-w-0 flex-1 text-slate-800 outline-none" />
        </label>
        <nav aria-label={zh ? "历史团队" : "Teams"} className="flex gap-1 overflow-x-auto md:flex-col">
          {filtered.map(team => (
            <Link key={team.name} prefetch={false} onNavigate={() => window.scrollTo(0, 0)}
              href={quarterHref(period, !zh, team.name) + (results && month ? "&month=" + encodeURIComponent(month) : "")}
              aria-current={current === team ? "page" : undefined}
              className="flex shrink-0 items-center justify-between gap-3 rounded-md px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-50 aria-[current=page]:bg-blue-50 aria-[current=page]:font-semibold aria-[current=page]:text-blue-700">
              {team.name}
              <span className="shrink-0 text-xs font-normal tabular-nums text-slate-500">{count(team) ? count(team) + " KR" : "—"}</span>
            </Link>
          ))}
        </nav>
      </aside>
      <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-800">
        {!current ? <p className="p-6 text-sm text-slate-500">{zh ? "本季度没有匹配的团队或目标" : "No matches this quarter"}</p> : <>
          <div className="flex flex-wrap items-center gap-3 px-5 py-4">
            <h2 className="text-xl font-semibold">{current.name}</h2>
            <span className="text-sm text-slate-500">
              {term && (zh ? "匹配目标 · " : "Matches · ")}
              {current.objectives.length} {zh ? "个目标" : "objectives"} · {count(current)} KR
            </span>
            {result && <Link prefetch={false} className="inline-flex items-center gap-1 text-sm text-blue-700 hover:underline"
              href={quarterHref(period, !zh, current.name) + "&tab=monthly&scope=" + encodeURIComponent(current.name)}>
              {result.reference ? (zh ? "季末周报均值" : "Weekly average") : (zh ? "季末月报均值" : "Final month average")} {result.mean === null ? (zh ? "暂无记录" : "No data") : Number(result.mean.toFixed(1)) + "%"}
              {result.reference && (zh ? "（参考）" : " (reference)")} →
            </Link>}
            {current.source && <a className="ml-auto inline-flex items-center gap-1 text-sm text-blue-700" href={current.source} target="_blank" rel="noopener noreferrer">
              {zh ? "团队原文" : "Team document"}<ExternalLink size={14} />
            </a>}
          </div>
          {!current.objectives.length && <p className="border-t p-5 text-sm text-slate-500">{zh ? "原表未填写该团队的 OKR。" : "The source lists this team without OKRs."}</p>}
          {hasMetrics && <div className="hidden grid-cols-[minmax(0,1fr)_6rem_11rem_5rem] gap-3 border-t border-slate-100 px-5 py-2 text-[13px] text-slate-500 xl:grid">
            <span>{zh ? "关键结果" : "Key results"}</span>
            <span>{zh ? "负责人" : "Owner"}</span>
            <span>{zh ? "实际进展" : "Actual"}</span>
            <span className="text-right">{zh ? "完成度" : "Completion"}</span>
          </div>}
          {current.objectives.map((o, i) => {
            const title = numbered(o.title, "O" + (i + 1));
            return <div key={o.title}>
              <h3 className="flex items-baseline gap-3 bg-slate-100 px-5 py-3 text-base font-semibold leading-6 text-slate-900">
                <span className="w-9 shrink-0 text-sm font-medium text-slate-500">{title.label}</span>
                {!zh && o.summary ? <details><summary>{o.summary}</summary><p className="text-sm font-normal">{title.body}</p></details> : title.body}
              </h3>
              <ul className="mx-5 divide-y divide-slate-100">
                {o.results.map((r, j) => {
                  const row = numbered(r.text, "KR" + (j + 1));
                  const review = result?.reviews.find(issue => title.label === "O" + issue.o && row.label === "KR" + issue.kr);
                  return <li key={j} className="flex items-baseline gap-3 py-3 text-sm leading-6">
                    <span className="w-9 shrink-0 text-xs text-slate-500">{row.label}</span>
                    <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      {!zh && r.summary ? <>
                        <p>{r.summary}</p>
                        <details className="text-[13px] text-slate-500">
                          <summary>Original wording</summary><p className="whitespace-pre-line">{row.body}</p>
                        </details>
                      </> : <p className="whitespace-pre-line">{row.body}</p>}
                      {review && <p className="mt-1 text-[13px] text-amber-800">{review[lang]}</p>}
                      {r.owner && <p className="mt-1 flex flex-wrap gap-x-5 text-[13px] text-slate-500 xl:hidden">
                        <span>{zh ? "负责人" : "Owner"} {r.owner}</span>
                        {r.completion && <span>{zh ? "完成度" : "Completion"} {r.completion}</span>}
                        {r.actual && <span>{r.actual.replaceAll("\n", " · ")}</span>}
                      </p>}
                      {r.variance && <p className="mt-1 text-[13px] text-slate-500">{r.variance}</p>}
                    </div>
                    {hasMetrics && <div className="hidden shrink-0 grid-cols-[6rem_11rem_5rem] gap-3 text-slate-600 xl:grid">
                      <span>{r.owner || "—"}</span>
                      <span className="whitespace-pre-line text-[13px]">{r.actual || "—"}</span>
                      <span className="text-right font-medium">{r.completion || "—"}</span>
                    </div>}
                  </li>;
                })}
              </ul>
            </div>;
          })}
        </>}
      </section>
    </div>
  );
}
