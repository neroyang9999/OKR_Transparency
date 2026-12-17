import { NextResponse, type NextRequest } from "next/server";
import type { RosterSummary } from "@/lib/admin/ap-roster";
import { readAdminConfig, readAdminEvents } from "@/lib/admin/config";
import { canManageAdmin, resolveRequestAccess } from "@/lib/admin/permissions";
import { readFirestoreDocument } from "@/lib/storage/firestore";
import { isFirestoreStorageEnabled } from "@/lib/storage/mode";

export async function GET(request: NextRequest) {
  const config = await readAdminConfig();
  const access = await resolveRequestAccess(request, config);
  if (!canManageAdmin(access)) {
    return NextResponse.json({ error: "Admin session required" }, { status: 401 });
  }
  const [events, apRoster] = await Promise.all([readAdminEvents(), readRosterSummary().catch(() => undefined)]);
  return NextResponse.json({ events, apRoster }, { headers: { "Cache-Control": "private, no-store" } });
}

async function readRosterSummary(): Promise<RosterSummary | undefined> {
  if (!isFirestoreStorageEnabled()) return;
  const document = await readFirestoreDocument<{ summary?: RosterSummary }>("okrAdmin/apRoster");
  if (!document?.summary) return;

  const { runId, fetchedAt, total, applied, additions, review } = document.summary;
  if (!Number.isInteger(runId) || typeof fetchedAt !== "string" || !Number.isFinite(Date.parse(fetchedAt)) ||
      !Number.isInteger(total) || typeof applied !== "boolean" || !Array.isArray(additions) || !Array.isArray(review)) return;
  if (additions.some(({ email, name, team }) => typeof email !== "string" || typeof name !== "string" || typeof team !== "string") ||
      review.some(({ email, reason }) => typeof email !== "string" || typeof reason !== "string")) return;
  return {
    runId, fetchedAt, total, applied,
    additions: additions.map(({ email, name, team }) => ({ email, name, team })),
    review: review.map(({ email, reason }) => ({ email, reason }))
  };
}
