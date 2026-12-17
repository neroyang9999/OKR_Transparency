import { afterEach, describe, expect, it, vi } from "vitest";
import { getPageAccess } from "../admin/page-access";

const fixture = vi.hoisted(() => ({
  user: { email: "preview@example.invalid", displayName: "Application Lead", enabled: true,
    role: "team_leader", teams: ["Application Team"], ownerAliases: ["Application Lead"] }
}));

vi.mock("../admin/config", () => ({
  readAdminConfig: async () => ({ defaultPeriodId: "2026-q3", users: [fixture.user] })
}));
vi.mock("../admin/permissions", async importOriginal => ({
  ...await importOriginal<typeof import("../admin/permissions")>(),
  getCurrentSessionUser: async () => ({ email: fixture.user.email, name: fixture.user.displayName })
}));
vi.mock("./preview", async importOriginal => ({
  ...await importOriginal<typeof import("./preview")>(),
  plan: () => ({ teams: [{ team: "QA" }] })
}));

function localPreview() {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("OKR_STORAGE", "file");
  vi.stubEnv("OKR_ENGINEERING_PREVIEW", "1");
  vi.stubEnv("K_SERVICE", "");
}

afterEach(() => {
  fixture.user.enabled = true;
  vi.unstubAllEnvs();
});

describe("engineering preview isolation", () => {
  it("keeps the original action center and team permissions outside explicit engineering links", async () => {
    localPreview();
    for (const period of [undefined, "2026-q3"]) {
      const page = await getPageAccess(period);
      expect(page.adminConfig.defaultPeriodId).toBe("2026-q3");
      expect(page.access).toMatchObject({ role: "team_leader", teams: ["Application Team"] });
    }
    const board = await getPageAccess("2027-q1");
    expect(board.adminConfig.defaultPeriodId).toBe("2027-q1");
    expect(board.adminConfig.periods[0].status).toBe("setting");
    expect(board.adminConfig.settings.showEditLinks).toBe(false);
    expect(board.access?.role).toBe("user");
  });

  it("does not grant a disabled local account access via the preview configuration", async () => {
    localPreview();
    fixture.user.enabled = false;
    expect((await getPageAccess("2027-q1")).access).toBeNull();
  });

  it("ignores the preview flag outside local development", async () => {
    localPreview();
    vi.stubEnv("K_SERVICE", "service");
    expect((await getPageAccess("2027-q1")).adminConfig.defaultPeriodId).toBe("2026-q3");
    vi.stubEnv("K_SERVICE", "");
    vi.stubEnv("NODE_ENV", "production");
    expect((await getPageAccess("2027-q1")).adminConfig.defaultPeriodId).toBe("2026-q3");
  });
});
