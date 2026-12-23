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
  it("keeps what an objective is aligned with when its KRs join, move or are renamed",()=>{
    const t={kind:"kr",id:"t"}, u={kind:"kr",id:"u"}
    const goal=(id:string,group:string,objectiveTarget:object|undefined,more:object={})=>({...row(id,{group,...more}),objectiveTarget})
    const open=(...rows:ReturnType<typeof goal>[])=>plan(...rows).map(o=>({...o,target:(o.rows[0] as ReturnType<typeof goal>).objectiveTarget??null}))
    const targets=(groups:object[])=>(groups as {title:string;target?:{id:string}|null}[]).map(o=>[o.title,o.target?.id??null])
    // Handed over by an administrator while the new owner has the plan open.
    expect(targets(mergePlan(open(goal("a","Mine",undefined)),[goal("a","Mine",undefined)],[goal("a","Mine",undefined),goal("p","Handed",t)],key).groups)).toEqual([["Mine",null],["Handed","t"]])
    // Renamed around a stopped KR, with a row that is not published yet.
    const before=[goal("a","Goal",t),goal("s","Goal",t)], renamed=[goal("a","New name",t),goal("s","Goal",t,{terminated:true})]
    const edited=open(...before);edited[0].rows.push(goal("","Goal",undefined,{key:"draft",title:"Unpublished"}))
    const merged=mergePlan(edited,before,renamed,key)
    expect(targets(merged.groups)).toEqual([["New name","t"]])
    expect(merged.groups[0].rows).toHaveLength(3)
    // A running KR joins a card that only had a stopped one.
    const history=[goal("s","Goal",t,{terminated:true}),goal("b","Other",u)]
    expect(targets(mergePlan(open(...history),history,[history[0],goal("b","Goal",u)],key).groups)).toEqual([["Goal","u"]])
    // One KR moves to an objective with another alignment. The rows it leaves behind keep theirs.
    const both=[goal("a","Goal",t),goal("b","Goal",t),goal("z","Other",u)]
    const moved=mergePlan(open(...both),both,[goal("a","Other",u),goal("b","Goal",t),goal("z","Other",u)],key)
    expect([targets(moved.groups),titles(moved.groups)]).toEqual([[["Goal","t"],["Other","u"]],[["Goal","Deliver b"],["Other","Deliver z","Deliver a"]]])
  })
  it("never puts two objectives into one group because their names match",()=>{
    const old=[row("a"),row("c",{group:"Speed"})]
    const mine=plan(...old).map(o=>o.title==="Quality"?{...o,title:"Reliability"}:o)
    expect(titles(mergePlan(mine,old,[row("a"),row("c",{group:"Reliability"})],key).groups)).toEqual([["Reliability","Deliver a"],["Reliability","Deliver c"]])
    // A colleague who joined them has one objective, so the draft has one as well.
    const three=[row("a"),row("b"),row("c",{group:"Speed"})]
    for(const start of [plan(...three),plan(...three).reverse()]){
      const joined=mergePlan(start,three,["a","b","c"].map(id=>row(id,{group:"Reliability"})),key).groups
      expect(joined.map(o=>[o.title,o.rows.length])).toEqual([["Reliability",3]])
    }
  })
  it("moves one KR out of an objective that the author renamed, without asking",()=>{
    const old=[row("a"),row("b"),row("g",{group:"Growth"})]
    const mine=plan(...old).map(o=>o.title==="Quality"?{...o,title:"Quality 2027"}:o)
    for(const group of ["Growth","Brand new"]){
      const now=[row("a",{group}),row("b"),row("g",{group:"Growth"})]
      const merged=mergePlan(mine,old,now,key)
      const at=merged.groups.map(o=>[o.title,o.rows.map(r=>r.id).sort().join()])
      expect(at).toContainEqual(["Quality 2027","b"])
      expect(at).toContainEqual([group,group==="Growth"?"a,g":"a"])
      expect(merged.groups.flatMap(o=>o.rows.flatMap(r=>clashes(r,o.title,merged.base.find(x=>x.id===r.id),now.find(x=>x.id===r.id))))).toEqual([])
    }
  })
  it("still asks about the name when most of an objective was renamed and one KR went elsewhere",()=>{
    const old=[row("a"),row("b"),row("c")]
    const mine=plan(...old).map(o=>({...o,title:"Typed by me"}))
    const now=[row("a",{group:"Growth"}),row("b",{group:"Reliability"}),row("c",{group:"Reliability"})]
    const merged=mergePlan(mine,old,now,key)
    expect(titles(merged.groups)).toEqual([["Typed by me","Deliver b","Deliver c"],["Growth","Deliver a"]])
    const settled=settleRow(merged.groups,merged.base,"b",now[1],false,key)
    expect([settled.groups[0].title,settled.groups[0].rows.flatMap(r=>clashes(r,"Typed by me",settled.base.find(x=>x.id===r.id),now.find(x=>x.id===r.id)))]).toEqual(["Typed by me",[]])
  })
  it("puts an objective on one card when the latest version joins it with another",()=>{
    const old=[row("a"),row("q",{group:"Speed"})]
    const mine=plan(...old).map(o=>o.title==="Quality"?{...o,title:"Quality 2027"}:o)
    const now=[row("a",{group:"Speed"}),row("q",{group:"Speed"})]
    const merged=mergePlan(mine,old,now,key)
    const settled=settleRow(merged.groups,merged.base,"a",now[0],true,key)
    expect(settled.groups.map(o=>[o.title,o.rows.map(r=>r.id).sort().join()])).toEqual([["Speed","a,q"]])
  })
  it("keeps every row once and can always be settled, whatever happens in between",()=>{
    let seed=7
    const random=(n:number)=>(seed=(seed*1103515245+12345)%2147483648)%n
    const names=["Quality","Speed","Growth","Reach"]
    for(let round=0;round<400;round++){
      let now=Array.from({length:3+random(4)},(_,i)=>row("k"+i,{group:names[random(3)]})), base=now, groups=plan(...now), typed=0
      for(let step=0;step<8;step++){
        const o=groups[random(groups.length)], r=now[random(now.length)], kind=random(8)
        if(kind===0&&o)groups=groups.map(x=>x===o?{...x,title:"Mine "+random(3)}:x)
        else if(kind===1&&o)groups=groups.map(x=>x===o?{...x,rows:[...x.rows,row("",{key:"new"+round+"-"+typed++,title:"Typed"})]}:x)
        else if(kind===2&&o?.rows[0]?.id)groups=groups.map(x=>x===o?{...x,rows:x.rows.map((y,i)=>i?y:{...y,title:"Edited "+y.id})}:x)
        else if(kind===3&&r)now=now.map(g=>g===r?{...g,group:names[random(4)]}:g)
        else if(kind===4&&r)now=now.map(g=>g.group===r.group?{...g,group:"Renamed "+random(3)}:g)
        else if(kind===5&&r)now=now.map(g=>g===r?{...g,title:"Theirs "+step}:g)
        else if(kind===6&&now.length>1)now=now.filter(g=>g!==r)
        else now=[...now,row("j"+round+"-"+step,{group:names[random(4)]})]
        const merged=mergePlan(groups,base,now,key)
        groups=merged.groups;base=merged.base
        expect(mergePlan(groups,base,now,key).changed).toBe(false)
        const ids=groups.flatMap(x=>x.rows.map(y=>y.id||y.key))
        expect(new Set(ids).size).toBe(ids.length)
        for(const g of now)expect(ids).toContain(g.id)
        expect(ids.filter(id=>id.startsWith("new"))).toHaveLength(typed)
      }
      const open=()=>groups.flatMap(x=>x.rows.filter(y=>y.id&&now.some(g=>g.id===y.id)&&clashes(y,x.title,base.find(b=>b.id===y.id),now.find(g=>g.id===y.id)).length))
      for(let guard=0;open().length;guard++){
        expect(guard).toBeLessThan(30)
        const y=open()[0]
        ;({groups,base}=settleRow(groups,base,y.key,now.find(g=>g.id===y.id),!!random(2),key))
        expect(mergePlan(groups,base,now,key).groups.flatMap(x=>x.rows)).toHaveLength(groups.flatMap(x=>x.rows).length)
      }
      const cards=groups.map(x=>[x.title,x.rows.filter(y=>now.some(g=>g.id===y.id&&g.group===x.title)).length] as const).filter(([,n])=>n>0).map(([title])=>title)
      expect(new Set(cards).size).toBe(cards.length)
    }
  })
  it("gives up an owner chosen for a KR that lost its team",()=>{
    const old=[row("a",{team:"t1",owner:"Ann"})]
    for(const was of [old,[row("a",{team:"t1"})]]){
      const merged=mergePlan(plan(row("a",{team:"t1",owner:"Bob"})),was,[row("a")],key)
      expect(merged.groups[0].rows[0]).toMatchObject({team:"",owner:""})
      expect(ownEdits(merged.groups[0].rows[0],"Quality",merged.base[0])).toEqual([])
    }
  })
  it("leaves claims waiting in the draft alone",()=>{
    const staged={...row("m",{team:"t1"}),stage:{id:"m"}}
    const edited=[...plan(row("a"),row("b")),{key:"s",title:"Shared",rows:[staged]}]
    const merged=mergePlan(edited,base,[...base,row("m",{group:"Shared"})],key)
    expect(merged.changed).toBe(false)
    expect(merged.groups).toBe(edited)
  })
})
