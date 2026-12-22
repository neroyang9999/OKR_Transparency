import { NextResponse, type NextRequest } from "next/server";
import { readAdminConfig, type AdminConfig } from "./config";
import { teamQuarterConfig } from "../team-quarters";
import { quarterAccess } from "../team-organization";
import { resolveRequestAccess, type UserAccess } from "./permissions";

type ApiAccess =
  | { ok: true; config: AdminConfig; access: UserAccess }
  | { ok: false; response: NextResponse };

export async function requireApiAccess(request: NextRequest): Promise<ApiAccess> {
  const config = await readAdminConfig();
  const access = await resolveRequestAccess(request, config);

  if (!access) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Login required" }, { status: 401 })
    };
  }

  const period = request.nextUrl.searchParams.get("period") || config.defaultPeriodId;
  const effective = await teamQuarterConfig(config, period);
  return { ok: true, config: effective, access: quarterAccess(effective, access) };
}
