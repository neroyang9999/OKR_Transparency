import type { AdminConfig, AdminPeriod } from "./admin/config";
import { getPageAccess } from "./admin/page-access";
import { getCalendar, landingQuarter } from "./quarter-workspace";
import { periodsForViewer, sortNewestFirst } from "./period-stages";
import { notFound } from "next/navigation";
import { actionQuarterStage } from "../app/my/quarter";
import { organizationForQuarter, quarterAccess } from "./team-organization";
import { directEngineering, isSoftware } from "../../local/team-structure.mjs";

// Project the shared calendar into the team editor without changing the stored
// admin config. The shared workspace already owns its own quarters and writes.
export async function teamQuarterConfig(config: AdminConfig, period?: string): Promise<AdminConfig> {
  config = organizationForQuarter(config, period);
  const calendar = await getCalendar();
  if (!calendar) return config;
  const periods = new Map(config.periods.map(p => [p.id, p]));
  for (const row of calendar.periods) {
    if (row.source === "workspace") continue;
    const existing = periods.get(row.id);
    const stage = actionQuarterStage(row);
    if (existing) {
      if (stage === "archived" && existing.status !== "planned") {
        periods.set(row.id, { ...existing, status: "locked" });
      }
    } else if (row.source === "engineering") {
      const status: AdminPeriod["status"] = stage === "active" ? "active" : stage === "planning" ? "setting" : "locked";
      periods.set(row.id, { id: row.id, label: row.shortLabel, labelEn: row.shortLabel, shortLabel: row.shortLabel, status });
    }
  }
  return { ...config, periods: sortNewestFirst([...periods.values()]) };
}

export async function getTeamPageAccess(period?: string) {
  const page = await getPageAccess(period);
  const calendar = page.access && await getCalendar();
  if (!page.access) return { ...page, quarters: null };
  const landing = calendar && landingQuarter(calendar);
  const selected = period ?? (landing && landing.source !== "workspace" ? landing.id : page.adminConfig.defaultPeriodId);
  const projected = await teamQuarterConfig(page.adminConfig, selected);
  // Pages without a link open on this quarter too, not on the one the old settings still call current.
  // A requested quarter must not become the default: the default is visible to everyone.
  const adminConfig = !period && projected.periods.some((item) => item.id === selected) ? { ...projected, defaultPeriodId: selected } : projected;
  const access = directEngineering(selected)
    ? quarterAccess(adminConfig, { ...page.access, teams: page.access.teams.filter(name => !isSoftware(name)) }) : page.access;
  if (!calendar) return { ...page, access, adminConfig, quarters: null };
  const visible = new Set(periodsForViewer(adminConfig, page.access.role).map(p => p.id));
  if (period && !visible.has(period)) notFound();
  const quarters = calendar.periods.filter(row => row.source === "workspace" || visible.has(row.id));
  return { ...page, access, adminConfig, quarters };
}
