import { NextResponse, type NextRequest } from "next/server";
import { requireApiAccess } from "@/lib/admin/api-access";
import { loadPersonNames } from "@/lib/admin/person-names";
import { searchOkrs } from "@/lib/okr/search";
import { readPeriodSnapshot } from "@/lib/okr/drafts";
import { confidenceLevels, okrTypes, type ConfidenceLevel, type OkrType } from "@/lib/okr/types";
import { resolveViewerPeriod } from "@/lib/period-stages";

export async function GET(request: NextRequest) {
  const authorization = await requireApiAccess(request);
  if (!authorization.ok) return authorization.response;

  const params = request.nextUrl.searchParams;
  const confidence = params.get("confidence") ?? "";
  const type = params.get("type") ?? "";

  if (confidence && !confidenceLevels.includes(confidence as ConfidenceLevel)) {
    return NextResponse.json({ error: "Invalid confidence filter" }, { status: 400 });
  }
  if (type && !okrTypes.includes(type as OkrType)) {
    return NextResponse.json({ error: "Invalid type filter" }, { status: 400 });
  }

  const { config } = authorization;
  const q = params.get("q") ?? "";
  const [snapshot, names] = await Promise.all([
    readPeriodSnapshot(resolveViewerPeriod(params.get("period"), config, authorization.access.role)),
    q.trim() ? loadPersonNames(config) : undefined
  ]);
  const results = searchOkrs(snapshot.records, {
    q,
    team: params.get("team") ?? "",
    confidence: confidence as ConfidenceLevel | "",
    type: type as OkrType | ""
  }, names);

  return NextResponse.json({ meta: snapshot.meta, count: results.length, results });
}
