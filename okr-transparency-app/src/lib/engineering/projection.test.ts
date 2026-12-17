import { describe, expect, it } from "vitest";
import { projectPreview } from "./projection";
import type { Plan } from "../../app/engineering/model";
import { validateOkrGraph } from "../okr/graph-validation";

const fixture:Plan = {
  groups:[{ id:"O1", cn:"工程", en:"Engineering", rows:[
    {id:"1-1", title:"质量",short:"质量",goal:"Q1",original:"Quality",owner:"Ada"},
    {id:"1-2", title:"交付",short:"交付",goal:"Q1",original:"Delivery",owner:"待确认"}
  ]}],
  entries:{"1-1@1":{score:90,note:"历史",flag:false},"1-1@2":{score:62.5,note:"本月",flag:true}},
  changes:[],teams:[{team:"QA",objectives:[{title:"O1: QA",rows:[{title:"KR1: Release",owner:""}]}]}]
};

describe("Local Q1 integration",()=>{
  it("keeps actor, newest progress, discussion and missing assignments independent of the team owner",()=>{
    const records=projectPreview(fixture);
    expect(records.find(r=>r.okr_id==="ENG-1-1")).toMatchObject({owner:"Ada",actual:"本月",score:0.625,decisions_needed:"本月"});
    expect(records.find(r=>r.okr_id==="ENG-1-2")).toMatchObject({owner:"待确认",score:null});
    expect(records.find(r=>r.okr_id==="ENG-O1")?.score).toBe(0.625);
  });
  it("does not double count team KRs, treats zero as reported and keeps the graph valid",()=>{
    const records=projectPreview({...fixture,entries:{...fixture.entries,"1-2@2":{score:0,note:"待启动",flag:false}}});
    expect(validateOkrGraph(records).errors).toEqual([]);
    expect(records.filter(r=>r.level==="Engineering"&&r.kr)).toHaveLength(2);
    expect(records.find(r=>r.team==="QA"&&!r.kr)?.aligned_to_id).toBe("ENG-O1");
    expect(records.find(r=>r.okr_id==="ENG-O1")?.score).toBe(0.3125);
  });
});
