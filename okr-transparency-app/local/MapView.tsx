import React from "react";
import { buildAlignmentMapModel } from "@/lib/okr/alignment-map";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { AlignmentCanvas } from "./AlignmentCanvas";
import { ProgressPicker, startLabel } from "./Progress";
import { byId, clean, due, filed, needsTeam, required, watch } from "./model.mjs";

// Keep the live canvas and grouping model. The third column is a view of assignments,
// with one entry per real KR even when it contributes to several results.
function mapModel({ rows, teams, english, monthLabel, month, thisMonth, reportMonth, tr }, selected,personalScope=false) {
  const root = personalScope ? {...byId(teams,selected),name:byId(teams,selected)?.name+(english?" objectives":" 目标")} : byId(teams, "eng");
  const team = g => personalScope&&g.personal ? {name:g.owner}: byId(teams, g.team);
  const band = g => needsTeam(g) ? (english ? "Unassigned" : "待确认团队") :
    g.team === "eng" ? (english ? "Direct" : "Engineering 直属") : team(g).name;
  const assignments = personalScope?rows.filter(g=>g.personal&&(g.supports.length||g.alignedObjectiveId)):rows.filter(g => (!selected || selected === g.team) &&
    ((g.master && g.team !== "eng") || g.supports.length));
  const incoming = new Set(assignments.flatMap(g=>g.supports));
  const targets = personalScope?rows.filter(g=>!g.personal):rows.filter(g => incoming.has(g.id) || (!selected && g.master));
  const group = g => g.master ? g.boardGroup || g.group : team(g).name + " · " + g.group;
  // Titles are looked up in both languages, see the search box of the canvas.
  const heading = (g, words=tr) => g.master ? words(g.boardGroup || g.group) : team(g).name + " · " + words(g.group);
  const localized = (text:string) => ({ objective:english ? {zh:"",en:text} : {zh:text,en:""} });
  const titles=clean([...rows.filter(g=>g.master),...targets].map(g=>g.objectiveId||group(g)));
  const parents = g => g.alignedObjectiveId
    ? ["O"+(titles.indexOf(g.alignedObjectiveId)+1)]
    : clean([!personalScope&&g.master&&g.team!=="eng"&&g.id,...g.supports]);
  const status = g => watch(g) ? "Red" : due(g) ? "Yellow" : "Green";
  const score = g => required(g) && filed(g) && g.finalScore != null ? g.finalScore / 100 : null;
  const title = (g, words=tr) => [
    needsTeam(g)&&(english?"Unassigned":"待分配"),g.stage==='setting'&&(english?'Planning':'制定中'),g.terminated&&(english?'Stopped':'已终止'),
    g.startsLater&&!g.report&&!g.terminated&&!needsTeam(g)&&startLabel({english,month,thisMonth,monthLabel}),
    g.id.length<=12 && g.id,
    g.accepted && monthLabel(g.accepted.month) + (english ? " accepted" : "已验收"),
    g.review && (english ? "Review required" : "待复核"),
    g.issues.length && (english ? g.issues.length+" open" : "未结 "+g.issues.length+" 项"),
    words(g.title)
  ].filter(Boolean).join(" · ");
  const original = (text:string) => text;
  const units = [root.name, ...clean([...targets.map(band), ...assignments.map(g => team(g).name)])]
    .map((name,index) => ({
      id:name, name, enabled:true, parentTeam:index ? root.name : "",
      owner:index?teams.find(t=>t.name===name)?.lead || "":root.lead,
      color:["blue","emerald","violet","rose","amber","slate"][index%6]
    }));
  const objectives = titles.map((key,index) => {
    const results = targets.filter(g=>(g.objectiveId||group(g))===key); const title=results.length?heading(results[0],original):key;
    const active = results.filter(required);
    const confidence = results.some(watch) ? "Red" : active.some(due) ? "Yellow" : "Green";
    return {
      okr_id:"O"+(index+1), objective:title, localized:localized(results.length?heading(results[0]):key), team:root.name, confidence, score:null,
      owner:(english ? "Linked KRs · " : "关联 KR · ") + (active.length
        ? monthLabel(reportMonth) + (english ? " updated " : "已更新 ") + active.filter(filed).length + "/" + active.length
        : (results.some(r=>r.exempt)?(english?'No update due':'免更新'):(english?'Not due':'暂无应更新项')))
    };
  }).filter(o=>targets.some(g=>(g.objectiveId||group(g))===titles[Number(o.okr_id.slice(1))-1]));
  const results = targets.map(g => ({
    okr_id:g.id, objective:title(g,original), localized:localized(title(g)), owner:g.owner, team:band(g),
    aligned_to_id:"O"+(titles.indexOf(g.objectiveId||group(g))+1), confidence:status(g), score:score(g)
  }));
  const deliveries = assignments.map(g => {
    const relation = personalScope ? (g.alignedObjectiveId?parents(g)[0]:"KR") : clean([g.master && g.team !== "eng" && (english ? "Shared" : "共用"),
      g.supports.length && (english ? "Support" : "独立支持")]).join(" / ");
    return {
      okr_id:"delivery:"+g.id, objective:relation+" · "+title(g,original), localized:localized(relation+" · "+title(g)), team:team(g).name,
      owner:g.owner, aligned_to_id:parents(g)[0], confidence:status(g), score:score(g), objective_scope:"member"
    };
  });
  const model = buildAlignmentMapModel([...objectives,...results,...deliveries], units);
  model.memberNote = null;
  model.secondLevelNotes = [];
  // Submission and attention are independent. The red indicator can overlap either update state.
  const counts = (items:typeof targets) => {
    return {exempt:items.filter(g=>g.exempt).length, Green:items.filter(required).filter(filed).length, Yellow:items.filter(due).length, Red:items.filter(watch).length };
  };
  for (const band of model.groups) {
    band.statusCounts = counts(targets);
    band.objectives.sort((a,b)=>Number(a.okrId.slice(1))-Number(b.okrId.slice(1)));
    for (const o of band.objectives) o.memberCount = 0;
  }
  for (const group of model.secondLevelGroups) group.statusCounts = counts(targets.filter(g=>band(g)===group.team));
  const byTarget = new Map(model.secondLevel.map(item=>[item.okrId,item]));
  for (const target of byTarget.values()) {
    Object.assign(target,{personalScope});
    target.memberCount = assignments.filter(g=>parents(g).includes(target.okrId)).length;
  }
  if(personalScope)for(const root of model.groups.flatMap(b=>b.objectives)){
    root.memberCount=assignments.filter(g=>parents(g).includes(root.okrId)).length
    byTarget.set(root.okrId,root)
  }
  for (const group of model.memberGroups) {
    group.statusCounts = counts(assignments.filter(g=>team(g).name===group.team));
    const links = new Set<string>();
    for (const item of group.members) {
      item.okrId = item.okrId.slice("delivery:".length);
      for (const id of parents(byId(assignments,item.okrId))) links.add(id);
    }
    group.parents = Array.from(links,id=>byTarget.get(id)!).filter(Boolean);
    group.crossLevel = false;
    for (const target of group.parents) {
      const id = group.nodeId+"->"+target.nodeId;
      if (!model.edges.some(e=>e.fromNodeId===group.nodeId && e.toNodeId===target.nodeId)) {
        model.edges.push({id,fromNodeId:group.nodeId,toNodeId:target.nodeId});
      }
    }
  }
  Object.assign(model,{personalScope});return model;
}

export default function MapView({ ctx }) {
  const selected=ctx.filter.mapTeam||"",setSelected=mapTeam=>ctx.setFilter({mapTeam});
  const lang = ctx.english ? "en" : "zh";
  const publicIds = new Set(ctx.rows.filter(g=>!g.personal).map(g=>g.id));
  const engineeringRows = ctx.rows.filter(g=>publicIds.has(g.id)).map(g=>({
    ...g, supports:(g.supports||[]).filter(id=>publicIds.has(id))
  }));
  const choices=ctx.teams.filter(t=>t.id!=="eng"&&ctx.rows.some(g=>g.team===t.id))
  const mine=ctx.memberUnits.some(t=>t.id===ctx.team?.id)?ctx.team.id:ctx.home?.id||ctx.memberUnits[0]?.id
  const teamId=selected||mine||choices[0]?.id
  const personalScope=ctx.filter.personalScope??(!ctx.canPlan&&!!mine)
  const teamRows=ctx.rows.filter(g=>g.team===teamId)
  const individual=ctx.all.filter(g=>g.personal&&!g.terminated&&g.team===teamId)
  const rows=personalScope?[...teamRows,...individual.map(g=>({...g,alignedObjectiveId:teamRows.some(t=>t.objectiveId===g.alignedObjectiveId)?g.alignedObjectiveId:null,supports:g.supports.filter(id=>teamRows.some(t=>t.id===id))}))]:engineeringRows
  // The canvas shows one team. What members align with elsewhere is listed above it.
  const outside=individual.filter(g=>g.alignedObjectiveId?!teamRows.some(t=>t.objectiveId===g.alignedObjectiveId):g.supports.length>0&&!g.supports.some(id=>teamRows.some(t=>t.id===id)))
  const objectiveName=(id:string)=>{
    const g=ctx.rows.find(r=>r.objectiveId===id)
    // The teams of a master objective share it.
    return g?(g.home==="eng"?(ctx.english?"Master":"工程总表"):byId(ctx.teams,g.team)?.name)+" · "+ctx.tr(g.group):ctx.english?"Objective changed":"原目标已变更"
  }
  const active = personalScope?teamId:byId(choices,selected)?.id || "";
  const model = mapModel({...ctx,rows},active,personalScope);
  const updated = new Set<string>(rows.filter(required).filter(filed).map(g=>g.id));
  const exempt = new Set<string>(rows.filter(g=>g.exempt).map(g=>g.id))
  const pending = new Set<string>(rows.filter(due).map(g=>g.id));
  return <>
    <div className="mb-5 flex flex-wrap items-start justify-between gap-4 short:mb-3">
      <div>
        <h1 className="text-2xl font-semibold text-slate-950 short:text-xl">{t(lang,"mapTitle")}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground short:hidden">
          {personalScope?(ctx.english?"Team objectives, KRs and visible member contributions.":"团队目标、团队 KR 和可见的个人承接关系。独立目标无需对齐。"):ctx.english ? "L1 counts linked KRs. L3 counts each team's contributions once, even across multiple targets. Open issues remain visible after acceptance." :
            "左侧统计关联目标，右侧统计团队实际承接与支持。同一 KR 支持多项只计一次。验收后，未解决事项仍需跟进。"}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select className="h-10 rounded-md border border-border bg-white px-3 text-sm short:h-9" aria-label={ctx.english?"Scope":"查看范围"} value={personalScope?"team":"eng"} onChange={e=>ctx.setFilter({personalScope:e.target.value==="team",mapTeam:""})}><option value="eng">{ctx.english?"Engineering":"工程视角"}</option><option value="team">{ctx.english?"Team":"团队视角"}</option></select>
        {ctx.periodControl}
        <ProgressPicker ctx={ctx} className="h-10 cursor-pointer rounded-md border border-border bg-white px-3 text-sm font-medium text-slate-700 shadow-subtle short:h-9"/>
      </div>
    </div>
    {choices.length>0 && <div className="mb-5 space-y-2 rounded-lg border border-border bg-white p-3 shadow-subtle short:mb-3 short:p-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 min-w-24 text-sm font-medium text-muted-foreground">{ctx.english ? "Teams" : personalScope?"团队":"承接与支持团队"}</span>
        {[...(personalScope?[]:[{id:"",name:t(lang,"all")}]),...choices].map(team=><button key={team.id} onClick={()=>setSelected(team.id)}
          aria-pressed={active===team.id} className={cn("rounded-full border px-3 py-1 text-sm font-medium",
            active===team.id ? "border-blue-200 bg-blue-50 text-blue-700" : "border-border bg-white text-slate-600 hover:bg-slate-50")}>
          {team.name}
        </button>)}
      </div>
    </div>}
    {personalScope&&individual.some(g=>!g.alignedObjectiveId&&!g.supports.length)&&<details className="mb-3 text-sm"><summary>{ctx.english?"Independent member goals":"个人独立目标"} · {individual.filter(g=>!g.alignedObjectiveId&&!g.supports.length).length}</summary>{individual.filter(g=>!g.alignedObjectiveId&&!g.supports.length).map(g=><button key={g.id} className="block py-1 text-blue-700" onClick={()=>ctx.openGoal(g.id)}>{g.owner} · {ctx.tr(g.title)}</button>)}</details>}
    {personalScope&&outside.length>0&&<details className="mb-3 text-sm"><summary>{ctx.english?"Aligned outside the team":"对齐到本组之外"} · {outside.length}</summary>{outside.map(g=><button key={g.id} className="block py-1 text-left text-blue-700" onClick={()=>ctx.openGoal(g.id)}>{g.owner} · {ctx.tr(g.title)}
      <span className="text-slate-500"> → {g.alignedObjectiveId?objectiveName(g.alignedObjectiveId):g.supports.map(id=>byId(ctx.all,id)).filter(Boolean).map(x=>(x.personal?x.owner:needsTeam(x)?(ctx.english?"Master":"工程总表"):byId(ctx.teams,x.team)?.name)+" · "+ctx.tr(x.title)).join(" / ")}</span></button>)}</details>}
    {model.columns.l2.objectiveCount>0 ?
      <AlignmentCanvas key={ctx.period+":"+active+":"+personalScope} model={model} lang={lang} updated={updated} pending={pending} exempt={exempt} openGoal={ctx.openGoal}/> :
      <div className="rounded-lg border border-dashed border-border bg-white p-8 text-center text-sm text-muted-foreground">
        <p>{ctx.periodLabel} · {rows.length
          ? (ctx.english ? "Team KRs have no links yet." : "本季度团队 KR 暂无对齐关系。")
          : (ctx.english ? "No master or team KRs yet." : "本季度暂无总表或团队 KR。")}</p>
        <div className="mt-3 flex justify-center gap-5 text-blue-600">
          <button className="hover:underline" onClick={()=>ctx.go("master")}>{ctx.english?"View master OKRs":"查看工程总表"}</button>
          <button className="hover:underline" onClick={()=>ctx.go("team")}>{ctx.english?"View team OKRs":"查看团队 OKR"}</button>
        </div>
      </div>}
  </>;
}
