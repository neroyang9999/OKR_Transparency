import {workspaceEnabled} from "@/lib/quarter-access"
import { NextResponse, type NextRequest } from "next/server";
import { AdminConfigConflictError, readAdminConfig, validateAdminConfigUpdate, writeAdminConfig, type AdminConfig } from "@/lib/admin/config";
import { canManageAdmin, resolveRequestAccess } from "@/lib/admin/permissions";
import { loadPersonNames } from "@/lib/admin/person-names";
import { APP_VERSION } from "@/lib/app-version";
import type { PersonName } from "@/lib/person-names";
import { getStorageMode } from "@/lib/storage/mode";

export async function GET(request: NextRequest) {
  const currentConfig = await readAdminConfig();
  const access = await resolveRequestAccess(request, currentConfig);
  if (!canManageAdmin(access)) {
    return NextResponse.json({ error: "Admin session required" }, { status: 401 });
  }
  const names = await loadPersonNames(currentConfig);
  const personNames = Object.fromEntries(currentConfig.users.map((user) => {
    const { zh, en, pinyin }: PersonName = names.user(user);
    return [user.email, { zh, en, pinyin }];
  }));
  return NextResponse.json({
    config: currentConfig,
    personNames,
    system: { appVersion: APP_VERSION, storageMode: getStorageMode() }
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(request: NextRequest) {
  const currentConfig = await readAdminConfig();
  const access = await resolveRequestAccess(request, currentConfig);
  if (!canManageAdmin(access)) {
    return NextResponse.json({ error: "Admin session required" }, { status: 401 });
  }
  const body = await request.json() as AdminConfig | { config: AdminConfig; expectedRevision?: number };
  const config = "config" in body ? body.config : body;
  const expectedRevision = "config" in body ? body.expectedRevision : config.revision;
  try {
    if (expectedRevision !== currentConfig.revision) throw new AdminConfigConflictError(currentConfig.revision);
    // Organization history can only be appended through the dated change endpoint.
    if (currentConfig.organizationChanges) config.organizationChanges = currentConfig.organizationChanges;
    else delete config.organizationChanges;
    if (workspaceEnabled()) {
      const changedRoster = JSON.stringify(currentConfig.teams) !== JSON.stringify(config.teams) ||
        currentConfig.users.some(old => {
          const user = config.users.find(u => u.email === old.email);
          return !user || JSON.stringify(old.teams) !== JSON.stringify(user.teams) ||
            JSON.stringify(old.leaderTeams ?? []) !== JSON.stringify(user.leaderTeams ?? []);
        });
      if (changedRoster) return NextResponse.json({ error: "请通过季度团队管理调整归属。已有账号请停用，保留历史身份。" }, { status: 422 });
    }
    const errors = validateAdminConfigUpdate(config, access?.email ?? "");
    if (errors.length > 0) return NextResponse.json({ error: errors[0], errors }, { status: 422 });
    if(workspaceEnabled() && config.periods.some(p=>!currentConfig.periods.some(c=>c.id===p.id))) return NextResponse.json({error:"请在周期管理创建季度"},{status:422})
    const savedConfig = await writeAdminConfig(config, access?.displayName ?? "Admin", expectedRevision);
    return NextResponse.json({ config: savedConfig });
  } catch (error) {
    if (!(error instanceof AdminConfigConflictError)) throw error;
    return NextResponse.json({
      error: error.message,
      code: "CONFIG_CONFLICT",
      currentRevision: error.currentRevision
    }, { status: 409 });
  }
}
