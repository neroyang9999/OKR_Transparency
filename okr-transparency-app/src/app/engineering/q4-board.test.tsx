import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import type { Q4Plan } from "./model";
import { Q4Board } from "./q4-board";

const route = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), useSearchParams: () => new URLSearchParams(route.query) }));

const kr = { id: "1-1", title: "Catalog", short: "Catalog", goal: "Index", original: "Index", owner: "Owner A" };
const filed = { score: 40, note: "Two shelves indexed", flag: false, by: "Sample Admin" };
const data: Q4Plan = {
  groups: [{ id: "O1", cn: "Library", en: "Library", rows: [kr, { ...kr, id: "1-2", title: "Shelves", owner: "Owner B" }, { ...kr, id: "1-3", title: "Moved" }] }],
  changes: { "1-3": { kind: "移交", note: "" } }, references: {}, reports: {}, actuals: {}, entries: { "1-2@12": filed }
};
const december = "period=2026-q4&tab=monthly&month=12";
const render = (props: Partial<Parameters<typeof Q4Board>[0]> = {}) => renderToStaticMarkup(
  <Q4Board data={data} choices={[]} production initialPerson="Owner A" english={false} {...props}/>);

beforeEach(() => { route.query = december; });

it("opens the December form from an edit link for the owner only", () => {
  route.query = december + "&edit=1-1";
  expect(render()).toContain('id="monthly-score"');
  expect(render({ initialPerson: "Owner B" })).not.toContain('id="monthly-score"');
  expect(render({ initialPerson: "" })).not.toContain('id="monthly-score"');
});

it("lets an administrator open every KR that is not transferred", () => {
  const admin = { initialPerson: "", fillAll: true };
  const html = render(admin);
  expect(html).toContain("更新Catalog的12月进展");
  expect(html).toContain("填报 12 月");
  expect(html).not.toMatch(/当前账号暂无可填报|我的 KR|更新Moved/);
  for (const [id, open] of [["1-1", true], ["1-2", true], ["1-3", false]] as const) {
    route.query = december + "&edit=" + id;
    expect(render(admin).includes('id="monthly-score"')).toBe(open);
  }
  route.query = december + "&meeting=1&edit=1-1";
  expect(render(admin)).not.toContain('id="monthly-score"');
});

it("names whoever filed an entry on the owner's behalf in both languages", () => {
  expect(render()).toContain("由 Sample Admin 代填");
  expect(render({ english: true })).toContain("Filed by Sample Admin");
  route.query = "period=2026-q4";
  expect(render()).toContain("由 Sample Admin 代填");
  const { by, ...own } = filed;
  expect(by).toBe("Sample Admin");
  expect(render({ data: { ...data, entries: { "1-2@12": own } } })).not.toContain("代填");
});

it("shows the stored stage, and In progress when the quarter has none", () => {
  route.query = "period=2026-q4";
  expect(render({ stage: undefined })).toContain("进行中");
  expect(render({ stage: undefined })).not.toContain("已锁定");
  expect(render({ stage: "closing" })).toContain("收尾中");
  expect(render({ stage: "locked", initialPerson: "" })).toContain("已锁定");
});
