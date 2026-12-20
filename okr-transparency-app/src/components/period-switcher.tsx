"use client";

import {HistoricalPicker} from "./quarter-calendar";
import {useAppIdentity} from "./auth-provider";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { guardNavigation } from "@/app/engineering/month-editor";
import { periodHref, periodLabel, periods, type Period } from "@/lib/periods";
import { periodStageLabel } from "@/lib/period-stages";
import { t, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function PeriodSwitcher({
  selectedPeriod,
  selectedTeam,
  selectedMemberEmail,
  lang,
  mode,
  periodsOverride,
  compact = false
}: {
  selectedPeriod: string;
  selectedTeam: string;
  selectedMemberEmail?: string;
  lang: Lang;
  mode?: string;
  periodsOverride?: Period[];
  compact?: boolean;
}) {
  const identity=useAppIdentity();
  if(identity.localWorkspace&&!mode&&!selectedMemberEmail)return <HistoricalPicker path="/" selected={selectedPeriod} lang={lang} team={selectedTeam}/>;
  const availablePeriods = periodsOverride ?? periods;
  if (compact) {
    return (
      <select aria-label={lang === "zh" ? "选择季度" : "Select quarter"} value={selectedPeriod}
        className="h-9 cursor-pointer rounded-md border border-slate-200 bg-white px-2 text-sm font-medium hover:text-blue-600"
        onChange={event => window.location.assign(periodHref(event.target.value, selectedTeam, lang, mode, selectedMemberEmail))}>
        {availablePeriods.map(period => <option key={period.id} value={period.id}>{period.shortLabel}</option>)}
      </select>
    );
  }
  const currentIndex = Math.max(0, availablePeriods.findIndex((period) => period.id === selectedPeriod));
  const newerPeriod = availablePeriods[currentIndex - 1];
  const olderPeriod = availablePeriods[currentIndex + 1];

  return (
    <div className="flex min-w-0 items-center">
      <div className="flex h-10 max-w-full items-center rounded-md border border-border bg-white shadow-subtle">
        <PeriodArrow
          direction="newer"
          period={newerPeriod}
          selectedTeam={selectedTeam}
          selectedMemberEmail={selectedMemberEmail}
          lang={lang}
          mode={mode}
        />
        {availablePeriods.map((period) => (
          <PeriodTab
            key={period.id}
            period={period}
            selected={period.id === selectedPeriod}
            selectedTeam={selectedTeam}
            selectedMemberEmail={selectedMemberEmail}
            lang={lang}
            mode={mode}
          />
        ))}
        <PeriodArrow
          direction="older"
          period={olderPeriod}
          selectedTeam={selectedTeam}
          selectedMemberEmail={selectedMemberEmail}
          lang={lang}
          mode={mode}
        />
      </div>
    </div>
  );
}

function PeriodTab({
  period,
  selected,
  selectedTeam,
  selectedMemberEmail,
  lang,
  mode
}: {
  period: Period;
  selected: boolean;
  selectedTeam: string;
  selectedMemberEmail?: string;
  lang: Lang;
  mode?: string;
}) {
  return (
    <Link
      href={periodHref(period.id, selectedTeam, lang, mode, selectedMemberEmail)}
      onNavigate={selected ? event => event.preventDefault() : guardNavigation(lang === "en")}
      prefetch={false}
      className={cn(
        "grid h-10 min-w-40 place-items-center border-l border-border px-5 text-sm font-medium transition-colors",
        selected ? "bg-blue-50/70 text-blue-600" : "text-slate-700 hover:bg-slate-50"
      )}
      aria-current={selected ? "page" : undefined}
    >
      <span className="flex items-center gap-1.5">
        {periodLabel(period, lang)}
        <PeriodStageTag period={period} lang={lang} />
      </span>
    </Link>
  );
}

/** Two periods can be open at once; the stage tells people which one takes OKRs and which takes check-ins. */
export function PeriodStageTag({ period, lang }: { period: Period; lang: Lang }) {
  if (period.status !== "setting" && period.status !== "closing" && period.status !== "planned") return null;
  return (
    <span className={cn(
      "rounded-full px-1.5 py-0.5 text-[11px] font-medium leading-none",
      period.status === "setting" && "bg-violet-50 text-violet-700",
      period.status === "closing" && "bg-amber-50 text-amber-700",
      period.status === "planned" && "bg-slate-100 text-slate-500"
    )}>
      {periodStageLabel(period.status, lang)}
    </span>
  );
}

function PeriodArrow({
  direction,
  period,
  selectedTeam,
  selectedMemberEmail,
  lang,
  mode
}: {
  direction: "newer" | "older";
  period?: Period;
  selectedTeam: string;
  selectedMemberEmail?: string;
  lang: Lang;
  mode?: string;
}) {
  const icon = direction === "newer"
    ? <ChevronLeft className="h-4 w-4" />
    : <ChevronRight className="h-4 w-4" />;
  const label = direction === "newer" ? t(lang, "newerPeriod") : t(lang, "olderPeriod");
  const tooltip = period ? periodLabel(period, lang) : t(lang, "noMorePeriods");
  const tooltipClassName = cn(
    "pointer-events-none absolute top-[-38px] z-40 whitespace-nowrap rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white opacity-0 shadow-lg transition group-hover:opacity-100",
    "after:absolute after:top-full after:h-0 after:w-0 after:border-x-4 after:border-t-4 after:border-x-transparent after:border-t-slate-900",
    /** The older arrow is the last control on the row, so its tooltip is right-anchored rather
     *  than centred: centring overhangs the 40px button by ~38px, which on a wide page sits
     *  flush against the viewport and gives the whole document a horizontal scrollbar. The
     *  pointer follows the anchor so it still lands on the middle of the 40px button. */
    direction === "newer"
      ? "left-1/2 -translate-x-1/2 after:left-1/2 after:-translate-x-1/2"
      : "right-0 after:right-5 after:translate-x-1/2"
  );

  if (!period) {
    return (
      <span
        className="group relative grid h-10 w-10 shrink-0 place-items-center text-slate-300"
        aria-label={lang === "en" ? `${label} unavailable` : `${label}不可用`}
      >
        {icon}
        <span className={tooltipClassName}>{tooltip}</span>
      </span>
    );
  }

  return (
    <Link
      href={periodHref(period.id, selectedTeam, lang, mode, selectedMemberEmail)}
      onNavigate={guardNavigation(lang === "en")}
      prefetch={false}
      className="group relative grid h-10 w-10 shrink-0 place-items-center border-l border-border text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-950"
      aria-label={label}
    >
      {icon}
      <span className={tooltipClassName}>{tooltip}</span>
    </Link>
  );
}
