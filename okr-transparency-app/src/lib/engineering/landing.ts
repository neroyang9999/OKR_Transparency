import { redirect } from "next/navigation";
import { activePeriod, period, quarterHref } from "../../app/engineering/model";
import { getPageAccess } from "../admin/page-access";
import { getCalendar, landingQuarter } from "../quarter-workspace";
import { engineeringLive, previewEnabled } from "./preview";

// Leave team, report and editor deep links in their original routing path.
export async function openCurrentQuarter(query: { lang?: string }) {
  if (Object.keys(query).some(key => key !== "lang")) return;
  const live = engineeringLive();
  if (!previewEnabled() && !live) return;
  const { access, adminConfig } = await getPageAccess();
  if (!access) return;
  const calendar = await getCalendar();
  const visible = [activePeriod, period].filter(id => !live || access.role === "super_admin" ||
    !adminConfig.periods.some(p => p.id === id && p.status === "planned"));
  const current = calendar ? landingQuarter(calendar)?.id : visible[0];
  // A link with a language still sets it for someone who never chose one.
  if (current) redirect(quarterHref(current) + (query.lang ? "&lang=" + (query.lang === "en" ? "en" : "zh") : ""));
}
