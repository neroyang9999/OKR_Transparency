"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, GitFork, Plus, X } from "lucide-react";
import type { AdminUser } from "@/lib/admin/config";
import type { RosterTeam } from "@/lib/organization-versions";
import { defaultDestination, destinationKey, handoffOwner, maxDestinations } from "@/lib/team-handoff";
import type { HandoffInput, HandoffKr, HandoffPreview, HandoffSource, HandoffTeam } from "@/lib/team-handoff";

type SourceData = { source: HandoffSource; teams: RosterTeam[] };
const byOwner = "by-owner";
const field = "h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-2 text-sm disabled:bg-slate-50";
const primary = "inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-5 font-medium text-white hover:bg-blue-700 disabled:opacity-40";
const emptyTeam = (): HandoffTeam => ({name:"",lead:""});

export function TeamHandoff({ team, transfer, period, monthly, initialMonth, users, person, close, done }: {
  team:RosterTeam; transfer:boolean; period:string; monthly:boolean; initialMonth:number; users:AdminUser[];
  person:(email:string)=>string; close:()=>void; done:(summary:string,month:number)=>void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [month,setMonth] = useState(initialMonth);
  const [data,load] = useState<SourceData>();
  const [mode,setMode] = useState<HandoffInput["mode"]>(transfer ? "transfer" : "partial");
  const [newTeams,setTeams] = useState([emptyTeam(),emptyTeam()]);
  const [people,setPeople] = useState<Record<string,string>>({});
  const [results,setResults] = useState<Record<string,string>>({});
  const [step,setStep] = useState(transfer ? 2 : 0);
  const [review,setReview] = useState<{preview:HandoffPreview;token:string}>();
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const path="/api/admin/organization/handoff?"+new URLSearchParams({team:team.id,period,month:String(month)});
  const startMonth=3*(Number(period.at(-1))-1);
  const when=period.toUpperCase().replace("-"," ")+(monthly?" · "+(startMonth+month)+" 月起":" · 季度生效");
  const source=data?.source;
  const original=source?.team ?? team;
  const members=[...new Set([original.lead,...original.members].filter(Boolean))];
  const rows=source?.results ?? [];
  const targets=transfer?[]:mode==="partial"?newTeams.slice(0,1):newTeams;
  const existing=(id?:string)=>data?.teams.find(t=>t.id===id);
  const forced=(email:string)=>{
    if(mode==="partial"&&email===original.lead)return original.id;
    const i=targets.findIndex(t=>!t.id&&t.lead===email);
    return i<0?"":destinationKey(targets[i],i);
  };
  const usual=mode==="partial"?original.id:targets.length===1?destinationKey(targets[0],0):"";
  const memberAssignments=Object.fromEntries(members.map(email=>[email,forced(email)||people[email]||usual]));
  const joining=(id:string)=>members.filter(email=>memberAssignments[email]===id);
  // The teams as they will be afterwards, so that each KR shows who is going to run it.
  const destinations: RosterTeam[] = transfer ? (data?.teams ?? []) : [
    ...(mode==="partial"?[{...original,members:joining(original.id)}]:[]),
    ...targets.map((t,i)=>{
      const id=destinationKey(t,i), base=existing(t.id);
      return {...(base??{...t,color:"",members:[]}),id,members:[...(base?.members??[]),...joining(id)]};
    })
  ];
  const suggested=Object.fromEntries(rows.map(r=>[r.id,source?defaultDestination(r,source,{mode,people:memberAssignments}):""]));
  const assignments=Object.fromEntries(rows.map(r=>[r.id,results[r.id]??suggested[r.id]]));
  const missing=rows.filter(r=>!assignments[r.id]).length;
  const moving=rows.filter(r=>assignments[r.id] && assignments[r.id]!==original.id).length;
  // The account taking a KR over from its present owner, empty while nobody does.
  const successor=(r:HandoffKr,id:string)=>{
    const target=destinations.find(t=>t.id===id);
    const next=target?handoffOwner(r,original,target):r.email;
    return next===r.email?"":next;
  };
  const replaced=rows.filter(r=>successor(r,assignments[r.id])).length;
  // Ordered by the suggestion, so a row keeps its place while its team is being changed.
  const unsettled=(r:HandoffKr)=>Number(!suggested[r.id]||!!successor(r,suggested[r.id]));
  const ordered=[...rows].sort((a,b)=>unsettled(b)-unsettled(a));
  const steps=transfer?["分配 KR","影响预览"]:["拆分方式","分配成员","分配 KR","影响预览"];
  function restart(){
    setTeams(newTeams.map(t=>t.id?emptyTeam():t));setPeople({});setResults({});setError("");
  }
  // Choices refer to the receiving teams by key. Keep those whose team is still in the list.
  function receive(teams:HandoffTeam[]){
    const keys=new Map(newTeams.map((t,i)=>[destinationKey(t,i),teams.includes(t)?destinationKey(t,teams.indexOf(t)):""]));
    const keep=(chosen:Record<string,string>)=>Object.fromEntries(Object.entries(chosen).map(([id,key])=>[id,keys.get(key)??key]).filter(([,key])=>key));
    setTeams(teams);setPeople(keep(people));setResults(keep(results));setError("");
  }

  useEffect(()=>{dialog.current?.showModal();},[]);
  useEffect(()=>{
    const controller=new AbortController();
    fetch(path,{cache:"no-store",signal:controller.signal}).then(async res=>{
      const value=await res.json();
      if(!res.ok)throw Error(value.error);
      if(!controller.signal.aborted)load(value);
    }).catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return ()=>controller.abort();
  },[path]);

  async function next() {
    if(!source||busy)return;
    setError("");
    if(step===0){
      const added=targets.filter(t=>!t.id);
      const names=added.map(t=>t.name.trim().toLowerCase());
      if(added.some(t=>!t.name.trim()||!t.lead))return setError("请填写新团队名称并选择负责人。");
      if(new Set(names).size!==names.length||data.teams.some(t=>names.includes(t.name.toLowerCase())))return setError("新团队名称不能与现有团队或另一支新团队重复。");
      if(new Set(added.map(t=>t.lead)).size!==added.length)return setError("请为每支新团队分别选择负责人。");
      const vacant=targets.map(t=>existing(t.id)).find(t=>t&&!t.lead);
      if(vacant)return setError(vacant.name+" 没有有效的负责人，请先指定。");
      setStep(1);return;
    }
    if(step===1){
      if(Object.values(memberAssignments).some(v=>!v))return setError("请先为每位成员分配团队。");
      if(mode==="partial"&&!Object.values(memberAssignments).some(v=>v!==original.id))return setError("请选择至少一位转入新团队的成员。");
      setStep(2);return;
    }
    setBusy(true);
    try {
      const input: HandoffInput={mode,teams:targets,people:transfer?{}:memberAssignments,results:assignments};
      const res=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({operation:step===3?"apply":"preview",version:source.version,input,token:review?.token})});
      const value=await res.json();
      if(!res.ok)throw Error(value.error||"无法完成操作，请重新打开向导核对。");
      if(step===3){done(value.summary,month);return;}
      setReview(value);setStep(3);
    } catch(e) {setError(e instanceof Error?e.message:"请重新核对方案");}
    finally {setBusy(false);}
  }
  const options=destinations.map(t=><option key={t.id} value={t.id}>{t.id===original.id?"留在原团队":t.name}</option>);
  const preview=review?.preview;
  return <dialog ref={dialog} style={{margin:"auto"}} aria-label={transfer?"批量交接 KR":"拆分团队"} onCancel={e=>{e.preventDefault();if(!busy)close();}}
    className="fixed inset-0 m-auto w-[min(94vw,800px)] overflow-hidden rounded-2xl bg-white p-0 text-sm text-slate-800 shadow-xl backdrop:bg-slate-950/35">
    <div className="flex max-h-[88dvh] flex-col">
      <div className="border-b border-slate-200 p-5">
        <div className="flex items-center gap-2"><GitFork size={19} className="text-blue-600"/>
          <h3 className="min-w-0 flex-1 break-words text-lg font-semibold">{transfer?"批量交接 KR":"拆分团队"} · {team.name}</h3>
          <button disabled={busy} onClick={close} aria-label="关闭向导"><X size={18}/></button></div>
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">{steps.map((title,i)=>{
          const n=transfer?i+2:i;
          return <span key={title} aria-current={step===n?"step":undefined} className={"flex items-center gap-1.5 "+(n===step?"font-semibold text-blue-700":"text-slate-500")}>
            <span className={"grid h-5 w-5 place-items-center rounded-full text-xs "+(n<=step?"bg-blue-600 text-white":"bg-slate-100")}>{n<step?<Check size={12}/>:i+1}</span>{title}</span>;
        })}</div>
      </div>
      <div className="min-h-0 space-y-4 overflow-y-auto p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
          <span>{when}</span>
          {monthly && step===(transfer?2:0) && <select className={field} aria-label="生效月份" value={month}
            onChange={e=>{load(undefined);setMonth(Number(e.target.value));restart();}}>
            {[1,2,3].map(m=><option key={m} value={m}>从 {startMonth+m} 月起生效</option>)}</select>}
        </div>
        {!source && !error && <p>正在读取成员与 KR…</p>}
        {source && step===0 && <>
          <div className="grid gap-3 sm:grid-cols-2">{(["partial","full"] as const).map(kind=>
            <button key={kind} aria-pressed={mode===kind} className={"rounded-xl border p-4 text-left "+(mode===kind?"border-blue-500 bg-blue-50":"border-slate-200")}
              onClick={()=>{if(kind!==mode){setMode(kind);restart();}}}>
              <strong>{kind==="partial"?"部分拆分":"拆分并撤销原团队"}</strong>
              <p className="mt-1 text-xs leading-5 text-slate-600">{kind==="partial"?"保留原团队，独立出一支新团队。":source.native?`成员和 KR 分到 1–${maxDestinations} 支团队，可选现有团队。`:"所有成员和 KR 分配到两支新团队。"}</p>
            </button>)}</div>
          {targets.map((t,i)=>{
            const base=existing(t.id);
            return <div key={i} className="space-y-2">
              {mode==="full"&&source.native&&<div className="flex items-center gap-3">
                <select aria-label={"接收团队 "+(i+1)} className={field+" w-52"} value={t.id??""}
                  onChange={e=>receive(newTeams.map((v,j)=>i===j?{...emptyTeam(),id:e.target.value||undefined}:v))}>
                  <option value="">新建团队</option>
                  {data.teams.filter(x=>x.id!==original.id&&(x.id===t.id||!targets.some(v=>v.id===x.id))).map(x=><option key={x.id} value={x.id}>现有 · {x.name}</option>)}
                </select>
                {base&&<span className="text-xs text-slate-500">{base.lead?person(base.lead):"无负责人"} · 现有 {base.members.length+Number(!!base.lead)} 人</span>}
                {targets.length>1&&<button aria-label={"移除接收团队 "+(i+1)} className="ml-auto text-slate-500 hover:text-rose-700" onClick={()=>receive(newTeams.filter((_,j)=>i!==j))}>移除</button>}
              </div>}
              {!t.id&&<div className="grid gap-3 sm:grid-cols-2">
                <label>新团队 {i+1}<input className={field+" mt-1 w-full"} maxLength={80} placeholder="团队名称" value={t.name}
                  onChange={e=>setTeams(newTeams.map((v,j)=>i===j?{...v,name:e.target.value}:v))}/></label>
                <label>负责人 {i+1}<select className={field+" mt-1 w-full"} value={t.lead}
                  onChange={e=>setTeams(newTeams.map((v,j)=>i===j?{...v,lead:e.target.value}:v))}>
                  <option value="">选择负责人</option>{users.filter(u=>mode==="full"||u.email!==original.lead).map(u=><option key={u.email} value={u.email}>{person(u.email)}</option>)}
                </select></label>
              </div>}
            </div>;
          })}
          {mode==="full"&&source.native&&targets.length<maxDestinations&&<button className="inline-flex items-center gap-1 text-blue-700"
            onClick={()=>receive([...newTeams,emptyTeam()])}><Plus size={15}/>增加接收团队</button>}
          <p className="text-xs leading-5 text-slate-500">新团队直属 Engineering。仅处理本季度已有的 {rows.length} 条团队 KR，不复制上一季度目标。</p>
        </>}
        {source && step===1 && <>
          <p>请分配 {members.length} 位成员。负责人随对应团队归属，个人 OKR 跟随成员，保留原负责人。{source.native&&"团队 KR 默认跟随负责人。"}</p>
          <div className="divide-y rounded-xl border px-4">{members.map(email=><label key={email} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <span>{person(email)} {email===original.lead && <small className="text-blue-600">原 TL</small>}</span>
            <select aria-label={"分配 "+person(email)} className={field+" w-52"} value={memberAssignments[email]} disabled={!!forced(email)}
              onChange={e=>setPeople({...people,[email]:e.target.value})}><option value="">请选择团队</option>{options}</select>
          </label>)}</div>
        </>}
        {source && step===2 && <>
          {rows.length ? <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>共 {rows.length} 条 · 交接 {moving} 条 · 换负责人 {replaced} 条 · 未分配 {missing} 条</span>
              <select className={field} value="" aria-label="批量分配" onChange={e=>setResults(e.target.value===byOwner?{}:Object.fromEntries(rows.map(r=>[r.id,e.target.value])))}>
                <option value="" disabled>全部分配到…</option>{source.native&&!transfer&&<option value={byOwner}>跟随各自负责人</option>}{options}</select>
            </div>
            <div className="divide-y rounded-xl border px-4">{ordered.map((r,i)=><div key={r.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1 basis-56"><strong>{r.title}</strong>
                <p className="mt-1 text-xs text-slate-500">{r.owner} · {r.score==null?"未填进度":r.score+"%"}{r.risk?" · 有风险":""}{r.decision?" · 待决策":""}</p>
                {!assignments[r.id]?<p className="mt-1 text-xs text-amber-700">请选择接收团队</p>:
                  successor(r,assignments[r.id])&&<p className="mt-1 text-xs text-amber-700">改由 {person(successor(r,assignments[r.id]))} 负责</p>}</div>
              <select className={field+" w-52"} aria-label={"KR "+(i+1)+" 主责团队"} value={assignments[r.id]}
                onChange={e=>setResults({...results,[r.id]:e.target.value})}><option value="">请选择团队</option>{options}</select>
            </div>)}</div>
            <p className="text-xs text-slate-500">{source.native?"指定的负责人在接收团队时继续负责，否则由该团队 TL 接手。":"交接后由接收团队 TL 负责。"}保留每条 KR 的标识、验收标准、进度与历史记录。</p>
          </> : <p className="rounded-lg bg-slate-50 p-6 text-center text-slate-600">当前没有可交接的团队 KR。{!transfer && "只调整团队和成员。"}</p>}
        </>}
        {step===3 && preview && <>
          <div className="rounded-xl bg-blue-50 p-4 text-blue-900"><strong>{preview.summary}</strong>
            <p className="mt-2 text-xs">改由团队 TL 负责 {preview.toLead} 条　涉及个人 KR {preview.personal} 条　风险 {preview.risks} 条　待决策 {preview.decisions} 条　未分配 0 条</p></div>
          {preview.teams.map(t=><div key={t.name} className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <span><strong>{t.name}</strong> · {person(t.lead)}</span><span>{t.members} 人 · {t.name===team.name?"保留":"接收"} {t.results} 条 KR</span></div>)}
          {preview.moves.map(m=><div key={m.id} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-sm">
            <span className="min-w-0 break-words">{m.title}</span><ArrowRight size={15}/><span className="min-w-0 break-words">{m.destination} · {person(m.owner)}
              {m.changed && <small className="block text-amber-700">原负责人 {m.previous||"未知"}</small>}</span>
          </div>)}
          <p className="rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900">
            {mode==="full"?"原团队将撤销。":mode==="partial"?"原团队继续保留。":"不调整团队和成员。"}
            {monthly?"生效月之前的归属保持不变。":"本季度按整季交接。"}历史季度不变。确认后立即生效。
          </p>
        </>}
      </div>
      {error && <p role="alert" className="mx-5 mb-3 rounded-lg bg-rose-50 p-3 text-rose-700">{error}</p>}
      <div className="flex items-center justify-end gap-3 border-t px-5 py-4">
        <button onClick={close} disabled={busy} className="mr-auto">取消</button>
        {step>(transfer?2:0)&&<button disabled={busy} onClick={()=>{setStep(step-1);setError("");setReview(undefined);}}>上一步</button>}
        <button className={primary} disabled={busy||!source||(step===2&&(missing>0||transfer&&!moving))} onClick={next}>
          {busy?"处理中…":step===3?"确认生效":step===2?"预览影响":"下一步"}<ArrowRight size={15}/>
        </button>
      </div>
    </div>
  </dialog>;
}
