import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Q4Plan } from "./model";
import { Monthly } from "./monthly";

const kr = { id:"alpha", title:"Catalog", short:"Catalog", owner:"Owner B", goal:"Organize library", original:"Organize library" };
const q4: Q4Plan = {
  groups: [{ id:"O1", cn:"Library", en:"Library", rows:[kr, {...kr, id:"beta", title:"Index", short:"Index"}] }],
  entries: {
    "alpha@11": {score:0, note:"Transferred", flag:false},
    "beta@11": {score:62.5, note:"Testing", flag:false}
  },
  reports:{}, actuals:{}, references:{},
  changes:{ "alpha":{kind:"移交",note:"Transferred to SA"} }
};
const props = {
  q4, groups:q4.groups, month:12, person:"Owner B", english:true, mine:true, meeting:false, stale:false,
  entries:q4.entries, rawEntries:q4.entries, onEdit:vi.fn(), onSave:vi.fn(), onDetail:vi.fn()
};

describe("monthly check-in", () => {
  it("never opens a transferred item, even with its id requested explicitly", () => {
    const html = renderToStaticMarkup(<Monthly {...props} planTeam="Example" editing={kr.id} />);
    expect(html).toContain("0 / 1");
    expect(html).toContain("No update due");
    expect(html).toContain("Example filter is off");
    expect(html).not.toContain("<form");
    expect(html).toContain("Update Index for Dec");
    expect(html).not.toContain("Update Catalog");
  });

  it("keeps production viewers read-only when they have no matching KR", () => {
    const html = renderToStaticMarkup(<Monthly {...props} production mine={false} person="" editing="beta" />);
    expect(html).toContain("Index");
    expect(html).not.toMatch(/<form|Local updates|View update options|Update Index/);
  });

  it("keeps original saved text in an untouched form while showing translated summaries", () => {
    const entries = { ...q4.entries, "beta@12": {score:0, note:"Draft", flag:false} };
    const rawEntries = { ...q4.entries, "beta@12": {score:0, note:"填写原文", flag:false} };
    const html = renderToStaticMarkup(<Monthly {...props} entries={entries} rawEntries={rawEntries} editing="beta" />);
    expect(html).toContain('data-okr-dirty="false"');
    expect(html).toContain('value="填写原文"');
    expect(html).toContain("Comparable 1");
    expect(html).toContain("-62.5 pp");
  });
});
