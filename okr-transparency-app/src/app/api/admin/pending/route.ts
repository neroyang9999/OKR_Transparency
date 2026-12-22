import { NextResponse, type NextRequest } from "next/server";
import { readAdminConfig } from "@/lib/admin/config";
import { canManageAdmin, resolveRequestAccess } from "@/lib/admin/permissions";
import { decemberMissing } from "@/lib/engineering/live-months";
import { engineeringLive, q4Plan } from "@/lib/engineering/preview";
import { workspaceEnabled } from "@/lib/quarter-access";
import { activePeriod } from "../../../engineering/model";

export const runtime = "nodejs";

/** The names and emails of everyone who still owes an update, so administrators only. */
export async function GET(request: NextRequest) {
  if (!workspaceEnabled()) return new NextResponse(null, { status: 404 });
  const config = await readAdminConfig();
  const access = await resolveRequestAccess(request, config);
  if (!canManageAdmin(access)) {
    return NextResponse.json({ error: "Admin session required" }, { status: 401 });
  }
  const { workspacePending } = await import("@lab/store.mjs");
  const [pending, december] = await Promise.all([
    workspacePending(),
    // 2026 Q4 is reported on the Engineering master, outside the workspace.
    engineeringLive() ? decemberMissing(config, q4Plan()) : []
  ]);
  const body = pending && december.length
    ? { ...pending, closing: [{ period: activePeriod, calendarMonth: 12, items: december }, ...pending.closing] } : pending;
  return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
}
