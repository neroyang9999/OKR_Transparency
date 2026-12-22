import { NextResponse, type NextRequest } from "next/server";
import { readAdminConfig } from "@/lib/admin/config";
import { canManageAdmin, resolveRequestAccess } from "@/lib/admin/permissions";
import { workspaceEnabled } from "@/lib/quarter-access";

export const runtime = "nodejs";

/** The names and emails of everyone who still owes an update, so administrators only. */
export async function GET(request: NextRequest) {
  if (!workspaceEnabled()) return new NextResponse(null, { status: 404 });
  const access = await resolveRequestAccess(request, await readAdminConfig());
  if (!canManageAdmin(access)) {
    return NextResponse.json({ error: "Admin session required" }, { status: 401 });
  }
  const { workspacePending } = await import("@lab/store.mjs");
  return NextResponse.json(await workspacePending(), { headers: { "Cache-Control": "private, no-store" } });
}
