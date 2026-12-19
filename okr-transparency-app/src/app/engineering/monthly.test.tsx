import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Q4Plan } from "./model";
import { Monthly } from "./monthly";
import { localizedQ4 } from "./q4-english";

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
  it("shows owners and monthly notes in one table, retaining both boards for meetings", () => {
    const groups = [...q4.groups, {id:"O2",cn:"B",en:"B",rows:[]},
      {id:"O3",cn:"C",en:"C",rows:[{...kr,id:"third"}]}];
    const html = renderToStaticMarkup(<Monthly {...props} groups={groups} month={11} english={false} mine={false} editing={null}/>);
    expect(html).toContain("整体完成度");
    expect(html).toContain("查看计算口径");
    expect(html).toContain("Testing");
    expect(html).toContain("负责人");
    expect(html).toContain("Owner B");
    expect(html).toContain("本月进展");
    expect(html).not.toContain("EOL 软件与应用");
    const meeting = renderToStaticMarkup(<Monthly {...props} groups={groups} month={11} english={false} mine={false} meeting editing={null}/>);
    expect(meeting).toContain("EOL 软件与应用");
    expect(meeting).toContain("DeteX 与新技术");
    expect(html).not.toMatch(/持平与回退|点击 KR 查看完整记录|公司月报 · 只读/);
  });

  it.each([true,false])("renders both note languages without changing source or scores (English %s)", english => {
    const noteLocalized = { zh:"完成检索验证", en:"Search verified" };
    const note = english ? noteLocalized.zh : noteLocalized.en;
    const translated = english ? noteLocalized.en : noteLocalized.zh;
    const rawEntries = { ...q4.entries, "beta@12": { score:75, note, flag:true, noteLocalized } };
    const {entries} = localizedQ4({...q4, entries:rawEntries},english);
    expect(entries["beta@12"]).toMatchObject({ score:75, flag:true, note:translated });
    for (const meeting of [false,true]) {
      const view = renderToStaticMarkup(<Monthly {...props} {...{english,entries,rawEntries,meeting}} editing={null}/>);
      expect(view).toContain(translated);
      expect(view).toContain("75%");
    }
    const edit = renderToStaticMarkup(<Monthly {...props} {...{english,entries,rawEntries}} editing="beta"/>);
    expect(edit).toContain('value="' + note + '"');
    expect(edit).toContain('data-okr-dirty="false"');
    expect(rawEntries["beta@12"].note).toBe(note);
  });

  it("falls back to the original when translation is unavailable and keeps the published report dictionary", () => {
    const entries = {...q4.entries, "beta@12":{score:20,note:"本月原文",flag:false}};
    const display = localizedQ4({...q4,entries,translations:{"Testing":"Verified","本月原文":"Stale"}},true);
    expect(display.entries["beta@12"].note).toBe("本月原文");
    expect(display.entries["beta@11"].note).toBe("Verified");
  });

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
