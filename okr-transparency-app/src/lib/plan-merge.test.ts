import { describe, expect, it } from "vitest"
import { clashes, mergePlan, ownEdits, settleRow } from "../../local/plan-merge.mjs"

type Row={id:string;key:string;title:string;criterion:string;team:string;owner:string;weight:string|number;supports:string[];home:string;group:string}
const row=(id:string,more:object={}):Row=>({id,key:id,title:"Deliver "+id,criterion:"",team:"",owner:"",weight:"",supports:[],home:"eng",group:"Quality",...more})
let n=0
const key=()=>"new-"+ ++n
const plan=(...rows:Row[])=>[...new Set(rows.map(r=>r.group))].map(title=>({key:"o:"+title,title,rows:rows.filter(r=>r.group===title)}))
const titles=(groups:{title:string;rows:{title:string}[]}[])=>groups.map(o=>[o.title,...o.rows.map(r=>r.title)])

describe("editing a plan while others publish",()=>{
  const base=[row("a"),row("b")]
  it("takes in a claim by a team and keeps the author's wording",()=>{
    const edited=plan(row("a",{title:"Better wording"}),row("b"))
    const now=[row("a",{team:"t1",owner:"Ann"}),row("b",{team:"t2"})]
    const merged=mergePlan(edited,base,now,key)
    expect(merged.groups[0].rows).toMatchObject([{title:"Better wording",team:"t1",owner:"Ann"},{title:"Deliver b",team:"t2"}])
    expect(ownEdits(merged.groups[0].rows[0],"Quality",merged.base[0])).toEqual(["title"])
    expect(clashes(merged.groups[0].rows[0],"Quality",merged.base[0],now[0])).toEqual([])
    expect(mergePlan(merged.groups,merged.base,now,key).changed).toBe(false)
  })
  it("asks only when both sides changed the same field differently",()=>{
    const edited=plan(row("a",{title:"Mine",criterion:"10 units"}),row("b"))
    const now=[row("a",{title:"Theirs",owner:"Ann"}),row("b")]
    const merged=mergePlan(edited,base,now,key)
    expect(merged.groups[0].rows[0]).toMatchObject({title:"Mine",criterion:"10 units",owner:"Ann"})
    expect(clashes(merged.groups[0].rows[0],"Quality",merged.base[0],now[0])).toEqual(["title"])
    for(const [theirs,title,edits] of [[true,"Theirs",["criterion"]],[false,"Mine",["title","criterion"]]] as const){
      const settled=settleRow(merged.groups,merged.base,"a",now[0],theirs,key)
      expect(settled.groups[0].rows[0]).toMatchObject({title,criterion:"10 units",owner:"Ann"})
      expect(ownEdits(settled.groups[0].rows[0],"Quality",settled.base[0])).toEqual(edits)
      expect(clashes(settled.groups[0].rows[0],"Quality",settled.base[0],now[0])).toEqual([])
    }
    // The same edit on both sides is no conflict.
    expect(clashes(row("a",{title:"Same"}),"Quality",base[0],row("a",{title:"Same"}))).toEqual([])
  })
  it("follows a renamed objective, with rows that are not published yet",()=>{
    const edited=plan(row("a"),row("b"))
    edited[0].rows.push(row("",{key:"draft",title:"Unpublished"}))
    const renamed=mergePlan(edited,base,[row("a",{group:"Reliability"}),row("b",{group:"Reliability"})],key)
    expect(titles(renamed.groups)).toEqual([["Reliability","Deliver a","Deliver b","Unpublished"]])
    const split=mergePlan(edited,base,[row("a"),row("b",{group:"Reliability"})],key)
    expect(titles(split.groups)).toEqual([["Quality","Deliver a","Unpublished"],["Reliability","Deliver b"]])
  })
  it("settles one name for an objective that both sides renamed",()=>{
    const edited=plan(row("a"),row("b")).map(o=>({...o,title:"My name"}))
    const now=[row("a",{group:"Their name"}),row("b",{group:"Their name"})]
    const merged=mergePlan(edited,base,now,key)
    const open=(plan:{groups:typeof edited;base:Row[]})=>now.filter(g=>clashes(row(g.id),plan.groups[0].title,plan.base.find(b=>b.id===g.id),g).length).length
    expect(open(merged)).toBe(2)
    for(const theirs of [true,false]){
      const settled=settleRow(merged.groups,merged.base,"a",now[0],theirs,key)
      expect([settled.groups[0].title,open(settled)]).toEqual([theirs?"Their name":"My name",0])
    }
  })
  it("drops what left the plan unless it was edited, and adds what joined",()=>{
    const now=[row("b"),row("c",{group:"Growth"})]
    expect(titles(mergePlan(plan(row("a"),row("b")),base,now,key).groups)).toEqual([["Quality","Deliver b"],["Growth","Deliver c"]])
    const edited=mergePlan(plan(row("a",{title:"Still working on it"}),row("b")),base,now,key)
    expect(titles(edited.groups)).toEqual([["Quality","Still working on it","Deliver b"],["Growth","Deliver c"]])
    expect(edited.base.map(b=>b.id)).toEqual(["a","b","c"])
    expect(titles(mergePlan(plan(row("a"),row("b",{group:"Growth"})),[row("a"),row("b",{group:"Growth"})],[row("b",{group:"Growth"})],key).groups)).toEqual([["Growth","Deliver b"]])
  })
  it("leaves claims waiting in the draft alone",()=>{
    const staged={...row("m",{team:"t1"}),stage:{id:"m"}}
    const edited=[...plan(row("a"),row("b")),{key:"s",title:"Shared",rows:[staged]}]
    const merged=mergePlan(edited,base,[...base,row("m",{group:"Shared"})],key)
    expect(merged.changed).toBe(false)
    expect(merged.groups).toBe(edited)
  })
})
