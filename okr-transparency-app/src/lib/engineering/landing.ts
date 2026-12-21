import { redirect } from "next/navigation";
import { activePeriod, period, quarterHref } from "../../app/engineering/model";
import { getPageAccess } from "../admin/page-access";
import { getCalendar } from "../quarter-workspace";
import { engineeringLive, previewEnabled } from "./preview";

// Leave team, report and editor deep links in their original routing path.
export async function openLatestPlan(query: { lang?: string }) {
  if (Object.keys(query).some(key => key !== "lang")) return;
  const live = engineeringLive();
  if (!previewEnabled() && !live) return;
  const { access, adminConfig } = await getPageAccess();
  if (!access) return;
  const calendar = await getCalendar();
  const published = calendar?.periods.filter(p => p.source === "workspace" && p.hasMaster && p.status !== "planned") ?? [];
  const snapshots = [period, activePeriod].filter(id => !live || access.role === "super_admin" ||
    !adminConfig.periods.some(p => p.id === id && p.status === "planned"));
  const latest = [...published.map(p => p.id), ...snapshots].sort().at(-1);
  if (latest) redirect(quarterHref(latest, (query.lang ?? adminConfig.settings.defaultLanguage) === "en"));
}
