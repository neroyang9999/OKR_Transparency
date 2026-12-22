import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CriteriaText, splitCriteria } from "./criteria";

describe("weighted acceptance criteria", () => {
  it("reads weights after each part, on separate lines or in one paragraph", () => {
    expect(splitCriteria("整理书库。\n收录 20 本书（25%）。\n查询用时 0.5 秒（75%）。")).toEqual({
      intro: "整理书库。", parts: [{text:"收录 20 本书",weight:"25%"},{text:"查询用时 0.5 秒",weight:"75%"}]
    });
    expect(splitCriteria("改版。完成 80% 编目（30%）。错漏 ≤10 处（70%）。")).toEqual({
      intro: "改版。", parts: [{text:"完成 80% 编目",weight:"30%"},{text:"错漏 ≤10 处",weight:"70%"}]
    });
    expect(splitCriteria("Library: 80% of books listed (30%); <=10 wrong entries (70%)")).toEqual({
      intro: "Library:", parts: [{text:"80% of books listed",weight:"30%"},{text:"<=10 wrong entries",weight:"70%"}]
    });
  });
  it("reads weights before each part", () => {
    expect(splitCriteria("Reach these goals: [60%] 20% more loans; [40%] returns within +-5%.")).toEqual({
      intro: "Reach these goals:", parts: [{text:"20% more loans",weight:"60%"},{text:"returns within +-5%",weight:"40%"}]
    });
  });
  it("keeps the source layout unless the weights cover the whole target", () => {
    for (const text of ["", "准确率 >80%", "[100%] 按时发布", "1150（0%）→ < 700（30%）→ < 200（100%）",
      "A（40%）。B（50%）", "[50%] A，B（50%）", "A（50%）。B（50%）。另有说明"]) {
      expect(splitCriteria(text)).toBeNull();
      expect(renderToStaticMarkup(<CriteriaText text={text}/>)).toBe(renderToStaticMarkup(<>{text}</>));
    }
  });
});
