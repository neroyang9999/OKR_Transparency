import { describe, expect, it, vi } from "vitest";
import type { AdminUser } from "./config";
import { matchesPersonName } from "../person-names";
import { buildPersonNames } from "./person-names";
import { accessFromAdminUser, canEditOwner } from "./permissions";

vi.mock("../storage/mode", () => ({ isFirestoreStorageEnabled: () => false }));

function member(displayName: string, id = "one"): AdminUser {
  return { email: id + "@example.com", role: "user", displayName, enabled: true, teams: ["Hardware"], ownerAliases: [] };
}

describe("localized employee labels", () => {
  it("uses the source name and the preferred English name without changing permission aliases", () => {
    const u = member("alex chen");
    const before = structuredClone(u);
    const names = buildPersonNames([u], [{ id: "1", email: "ONE@example.com", name: "陈明" }]);
    const pair = names.user(u);
    expect(pair).toMatchObject({ zh: "陈明", en: "Alex Chen" });
    for (const q of ["陈明", "Alex", "Chen Alex", "Ming Chen", "chenming", "mingchen"]) {
      expect(matchesPersonName(pair, q)).toBe(true);
    }
    expect(names.owner("Alex Chen")).toEqual(pair);
    expect(u).toEqual(before);
    expect(canEditOwner(accessFromAdminUser(u), "陈明")).toBe(false);
  });

  it.each([
    ["王小明", "Xiaoming Wang"], ["单明", "Ming Shan"], ["欧阳平", "Ping Ouyang"],
    ["吕明", "Ming Lv"], ["郑宁", "Ning Zheng"]
  ])("shows a Chinese-only name %s in given-name-first pinyin", (cn, en) => {
    const u = member(cn);
    expect(buildPersonNames([u], []).user(u)).toEqual({ zh: cn, en });
  });

  it("does not infer a Chinese name from an email or replace an English preference", () => {
    for (const name of ["Max Zhang", "DI", "Ava (Alice) Li", "Vũ Dũng"]) {
      const u = member(name);
      expect(buildPersonNames([u], []).user(u)).toEqual({ zh: name, en: name });
    }
  });

  it("keeps ambiguous and historical owners intact, and never treats a KR's parent as its owner", () => {
    const first = member("John Chen");
    const second = member("Sam Chen", "two");
    const names = buildPersonNames([first, second], [
      { id: "1", email: first.email, name: "陈明" }, { id: "2", email: second.email, name: "陈明" }
    ]);
    expect(names.owner("陈明").en).toBe("陈明");
    expect(names.owner("Former Owner").zh).toBe("Former Owner");
    const item = { owner: "陈明", owner_email: first.email, objective_scope: "member" as const, kr: "" };
    expect(names.record(item).en).toBe("John Chen");
    expect(names.record({ ...item, kr: "Follow up", owner: "Sam Chen" }).en).toBe("Sam Chen");
    expect(names.record({ ...item, owner_email: "old@example.com", owner: "Old Name" }).zh).toBe("Old Name");
  });
});
