import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { englishMessage } from "../../local/messages.mjs";

const han = /\p{Script=Han}/u;

describe("server messages in English", () => {
  it("covers every message the workspace can answer with", () => {
    const literals = ["store.mjs", "model.mjs"].flatMap((file) =>
      readFileSync(new URL("../../local/" + file, import.meta.url), "utf8").split(/\r?\n/)
        // Whole sentences only. Messages with names in them are checked below.
        .flatMap((line) => [...line.matchAll(/(?:check\(.*,|fail\()'([^']+)'(?:,'[\w-]+')?\)/g)].map((match) => match[1])))
      .filter((text) => han.test(text));
    expect(literals.length).toBeGreaterThan(60);
    expect([...new Set(literals)].filter((text) => han.test(englishMessage(text)))).toEqual([]);
  });

  it("keeps the names and titles in a message", () => {
    expect(englishMessage("本组已有相同的结果和验收标准，请使用已有 KR：降低误检率"))
      .toBe("The team already has this KR with the same criteria: 降低误检率");
    expect(englishMessage("AP OPS 在 2027 Q1 有未发布的计划草稿（Ann Lee 最后编辑），请先发布或放弃，再撤销团队"))
      .toBe("AP OPS has an unpublished plan for 2027 Q1 (last edited by Ann Lee). Publish or discard it first.");
    expect(englishMessage("AP OPS：2 月起已有同一项调整，请切换到该月修改"))
      .toBe("AP OPS: the same change already applies from month 2. Switch to that month to edit it.");
  });

  it("shows an unknown reason instead of hiding it", () => {
    expect(englishMessage("新的原因")).toBe("Not saved. 新的原因");
    expect(englishMessage("Already English")).toBe("Already English");
  });
});
