import { readAdminConfig } from "./config";
import { getAccessForSessionUser, getCurrentSessionUser } from "./permissions";
import { previewEnabled } from "../engineering/preview";

export async function getPageAccess(requestedPeriod?: string) {
  const [adminConfig, sessionUser] = await Promise.all([
    readAdminConfig(),
    getCurrentSessionUser()
  ]);

  const access = getAccessForSessionUser(adminConfig, sessionUser);
  // Only explicit drill-downs from the local board use its team and period model.
  if (access && previewEnabled() && requestedPeriod === "2027-q1") {
    const { previewConfig } = await import("../engineering/projection");
    const preview = previewConfig();
    return { adminConfig: preview, sessionUser, access: getAccessForSessionUser(preview, sessionUser) };
  }
  return { adminConfig, sessionUser, access };
}
