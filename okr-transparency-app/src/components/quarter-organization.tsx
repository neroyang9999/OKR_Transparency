"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Archive, Check, ChevronRight, GitMerge, History, LockKeyhole, Pencil, Plus, Search, Users } from "lucide-react";
import type { AdminConfig } from "@/lib/admin/config";
import { selectableTeamOwners } from "@/lib/admin/team-owners";
import { adminUserLabel, type AdminPersonNames } from "@/lib/admin/user-filter";
import { rosterColors, type RosterTeam } from "@/lib/organization-versions";
import { teamColor, teamMark } from "@/lib/team-colors";
import { actionQuarterCaption, actionQuarterStage } from "@/app/my/quarter";
import { currentMonth } from "@lab/model.mjs";
import { directEngineering } from "@lab/team-structure.mjs";
import type { Calendar } from "./quarter-calendar";
import { TeamHandoff } from "./team-handoff";

type Directory = {
  period: string; month: number; revision: number; workspaceRevision?: number; editable: boolean; teams: RosterTeam[]; chiefs?: RosterTeam;
  history: { period: string; actor: string; at: string; summary: string }[];
  /** Changes entered for later months of the quarter. */
  upcoming?: { id: string; month: number; summary: string }[];
  /** Running KRs of each team: all, those that follow the lead, and members' personal ones. */
  workload?: Record<string, { krs: number; led: number; personal: number }>;
};
/** `base` is the team as it was when the form opened. The server refuses only if that very team has changed since. */
type Editor = { team: RosterTeam; base: RosterTeam | null; retire: boolean; merge?: { into: string; keepOwners: boolean } };
const tabs = ["团队管理", "成员管理", "变更记录", "账号与权限"];
const field = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm";
const primary = "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50";
const blank = (): RosterTeam => ({ id: "", name: "", color: "blue", lead: "", members: [] });
const label = (period: string) => period.toUpperCase().replace("-", " ");

export function QuarterOrganization({ config, calendar, names, accounts, refresh, disabled }: {
  config: AdminConfig; calendar: Calendar; names: AdminPersonNames; accounts: ReactNode;
  refresh: () => Promise<void>; disabled: boolean;
}) {
  const [period, choose] = useState(() => {
    const query = new URLSearchParams(location.search).get("period");
    return calendar.periods.find(p => p.id === query)?.id || calendar.defaultId ||
      calendar.periods.find(p => actionQuarterStage(p) === "active")?.id || calendar.periods[0].id;
  });
  const [tab, setTab] = useState(0);
  // A change in a running quarter applies from now on. Earlier months are already reported.
  const startMonth = (id: string) => {
    const row = calendar.periods.find(p => p.id === id);
    return row?.source === "workspace" && row.status !== "setting" ? currentMonth(id) : 1;
  };
  const monthly = calendar.periods.find(p=>p.id===period)?.source === "workspace";
  const [month, setMonth] = useState(() => {
    const n = Number(new URLSearchParams(location.search).get("month"));
    return !monthly ? 1 : [1,2,3].includes(n) ? n : startMonth(period);
  });
  const offset = (Number(period.at(-1))-1)*3;
  const [directory, setDirectory] = useState<Directory>();
  const [query, setQuery] = useState("");
  const [editor, edit] = useState<Editor>();
  const [handoff, setHandoff] = useState<{team:RosterTeam; transfer:boolean}>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [reload, setReload] = useState(0);
  const endpoint = "/api/admin/organization?" + new URLSearchParams({period,month:String(month)});
  function selectTime(id: string, n: number) {
    const url = new URL(location.href);
    url.searchParams.set("tab","organization");
    url.searchParams.set("period",id);
    url.searchParams.set("month",String(n));
    window.history.replaceState(window.history.state,"",url);
    choose(id); setMonth(n); setSuccess(""); setQuery(""); setError("");
  }
  const users = selectableTeamOwners(config.users);
  const person = (email: string) => {
    const user = users.find(u => u.email === email);
    return user ? adminUserLabel(user, names, users) : "未配置";
  };
  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { cache: "no-store", signal: controller.signal }).then(async res => {
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      if (!controller.signal.aborted) { setDirectory(data); setError(""); }
    }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [endpoint, config.revision, reload]);

  const data = directory?.period === period && directory.month === month ? directory : undefined;
  const enabled = data?.editable && !disabled && !busy;
  const find = (value: string) => value.toLowerCase().includes(query.toLowerCase().trim());
  const teams = data?.teams ?? [];
  const chiefs = data?.chiefs ? [data.chiefs.lead, ...data.chiefs.members].filter(Boolean) : [];
  const totals = new Set([...chiefs, ...teams.flatMap(t => [t.lead, ...t.members])].filter(Boolean));
  const planned = (id: string) => (data?.upcoming ?? []).filter(item => item.id === id);
  const openTeam = (team: RosterTeam, more: Partial<Editor> = {}) => edit({ team, base: team.id ? team : null, retire: false, ...more });
  const filtered = teams.filter(t => find(t.name) || find(person(t.lead)) || t.members.some(m => find(person(m))));

  async function save() {
    if (!editor || !data || !enabled) return;
    setBusy(true); setError(""); setSuccess("");
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...editor, ...(monthly ? {} : { base: undefined }), revision: data.revision, workspaceRevision: data.workspaceRevision }) });
      const result = await res.json();
      if (!res.ok) throw Error(result.error);
      edit(undefined); setDirectory(undefined); setQuery("");
      setSuccess(label(period) + " · " + result.summary);
      setReload(n => n + 1);
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "保存失败，请检查网络"); }
    finally { setBusy(false); }
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white px-5 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <strong className="text-lg">Engineering</strong>
        <select aria-label="生效季度" className={field + " !w-auto font-medium"} value={period} disabled={busy}
          onChange={e => selectTime(e.target.value,startMonth(e.target.value))}>
          {calendar.periods.map(p => <option value={p.id} key={p.id}>{p.shortLabel} · {actionQuarterCaption(p, false)}</option>)}
        </select>
        {monthly && <select aria-label="查看月份" className={field+" !w-auto"} value={month} disabled={busy}
          onChange={e=>selectTime(period,Number(e.target.value))}>
          {[1,2,3].map(n=><option key={n} value={n}>{offset+n} 月</option>)}
        </select>}
        {data && !data.editable && <span className="inline-flex items-center gap-1 text-xs text-slate-500"><LockKeyhole size={13}/>只读</span>}
      </div>
      {data && <div className="text-sm text-slate-500"><b className="text-slate-900">{teams.length}</b> 个团队　<b className="text-slate-900">{totals.size}</b> 位成员</div>}
    </div>
    <div className="flex flex-wrap gap-1 border-b border-slate-200">
      {tabs.map((title,i) => <button key={title} onClick={() => {setTab(i); setQuery(""); setSuccess("");}}
        aria-pressed={i===tab} className={`border-b-2 px-3 py-2.5 text-sm font-medium ${i===tab?"border-blue-600 text-blue-700":"border-transparent text-slate-600 hover:text-slate-950"}`}>{title}</button>)}
    </div>
    {error && !editor && <div role="alert" className="text-sm text-rose-700">{error} <button onClick={()=>setReload(n=>n+1)}>重新读取</button></div>}
    {success && <p role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{success}</p>}
    {tab === 3 ? accounts : !data ? <p className="text-sm text-slate-500">{error ? "" : "正在读取季度组织…"}</p> :
      tab === 2 ? <section className="divide-y divide-border rounded-xl border border-border bg-white px-5">
        {data.history.map((item,i) => <div key={i} className="flex items-start gap-3 py-5 text-sm">
          <History size={18} className="mt-0.5 text-blue-600"/>
          <div><p className="font-semibold">{label(item.period)}　{item.summary}</p>
            <p className="mt-1 text-xs text-slate-500">{item.actor}{item.at && " · " + new Date(item.at).toLocaleString("zh-CN",{hour12:false})}</p></div>
        </div>)}
        {!data.history.length && <p className="py-8 text-center text-sm text-slate-500">截至该季度暂无组织变更。</p>}
      </section> :
      <section className="overflow-hidden rounded-xl border border-border bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <label className="relative min-w-0 flex-1 sm:max-w-xs"><Search size={16} className="absolute left-3 top-3 text-slate-400"/>
            <input className={field+" pl-9"} type="search" placeholder="搜索团队或成员" value={query} onChange={e=>setQuery(e.target.value)}/></label>
          {enabled && <button className={primary} onClick={()=>openTeam(blank())}><Plus size={16}/>新增团队</button>}
        </div>
        {tab === 0 && data.chiefs && <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-5 py-3 text-sm">
          <strong className="font-semibold">CTO/VP</strong>
          <span className="text-slate-600">{chiefs.map(person).join("、") || "未指定"}</span>
          {enabled && <button aria-label="编辑 CTO/VP" onClick={() => openTeam(data.chiefs!)} className="inline-flex items-center gap-1 text-blue-700"><Pencil size={14}/>编辑</button>}
          <span className="text-xs text-slate-500">可发布工程总表、新建和启动季度，也可直接负责总表 KR</span>
          {planned("eng").map(item => <span key={item.month} className="text-xs text-amber-700">{offset + item.month} 月起 {item.summary}</span>)}
        </div>}
        <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500"><tr>
            {(tab === 0 ? ["团队","负责人","人数（含 TL）","操作"] : ["成员","负责团队","所属团队"]).map(h=><th key={h} className="px-5 py-3 font-medium">{h}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {tab===0 ? filtered.map(t=>{
              const mark = teamMark(t.name,period,t.color);
              return <tr key={t.id} className="hover:bg-slate-50">
                <td className="px-5 py-3"><div className="flex items-center gap-3">
                  <span className="grid h-8 w-8 place-items-center rounded-full text-[11px] font-semibold text-white" style={{background:mark.color||teamColor(t.color)}}>{mark.initials}</span>
                  <div><strong className="font-semibold">{t.name}</strong>
                    {planned(t.id).map(item => <div key={item.month} className="text-xs text-amber-700">{offset + item.month} 月起 {item.summary}</div>)}
                    {config.teams.find(x=>x.id===t.id)?.parentTeam && !data.editable && !directEngineering(period) &&
                      <div className="text-xs text-slate-500">{config.teams.find(x=>x.id===t.id)?.parentTeam}</div>}
                  </div>
                </div></td>
                <td className="px-5 py-3 text-slate-600">{person(t.lead)}</td>
                <td className="px-5 py-3 tabular-nums">{t.members.length + Number(!!t.lead)}</td>
                <td className="px-5 py-3">{enabled ? <div className="flex gap-3">
                  <button aria-label={"编辑 "+t.name} onClick={()=>openTeam(t)} className="inline-flex items-center gap-1 text-blue-700"><Pencil size={14}/>编辑</button>
                  <button aria-label={"拆分 "+t.name} onClick={()=>setHandoff({team:t,transfer:false})} className="text-blue-700">拆分</button>
                  {monthly && teams.length>1 && <button aria-label={"合并 "+t.name} onClick={()=>openTeam(t,{merge:{into:"",keepOwners:true}})} className="text-blue-700">合并</button>}
                  <button aria-label={"交接 KR "+t.name} onClick={()=>setHandoff({team:t,transfer:true})} className="text-blue-700">交接 KR</button>
                  <button aria-label={"撤销 "+t.name} onClick={()=>openTeam(t,{retire:true})} className="text-slate-500 hover:text-rose-700">撤销</button>
                </div> : <span className="text-xs text-slate-500">只读</span>}</td>
              </tr>;
            }) : users.filter(u=>find(person(u.email)) || find(u.email) || teams.some(t=>find(t.name)&&(t.lead===u.email||t.members.includes(u.email)))).map(u=>{
              const mine=teams.filter(t=>t.lead===u.email||t.members.includes(u.email));
              return <tr key={u.email}><td className="px-5 py-3">{person(u.email)}</td>
                <td className="px-5 py-3">{[chiefs.includes(u.email)&&"CTO/VP",...mine.filter(t=>t.lead===u.email).map(t=>t.name)].filter(Boolean).join("、")||"—"}</td>
                <td className="px-5 py-3">{mine.map(t=><button key={t.id} disabled={!enabled} className="mr-3 inline-flex items-center text-blue-700 disabled:text-slate-600" onClick={()=>openTeam(t)}>{t.name}{enabled && <ChevronRight size={14}/>}</button>)}{!mine.length&&(chiefs.includes(u.email)?"Engineering":"未分配")}</td>
              </tr>;
            })}
          </tbody>
        </table></div>
        {tab===0 && (data.upcoming??[]).filter(item=>item.id!=="eng"&&!teams.some(t=>t.id===item.id)).map(item=>
          <p key={item.id+item.month} className="border-t border-border px-5 py-3 text-xs text-amber-700">{offset + item.month} 月起 {item.summary}</p>)}
        <p className="border-t border-border px-5 py-3 text-xs leading-5 text-slate-500">{!data.editable ? "历史组织只读，无法修改团队或成员归属。" : tab === 1 ?
          "点击所属团队调整成员。添加未分配的成员，请在团队管理中编辑目标团队。" :
          monthly ? "变更从所选月份起生效，之前的月份不变，下一季度沿用。只剩一个团队的成员，个人 OKR 会一起过去。" : "变更从所选季度开始生效。已归档季度保持不变，已有独立工作台的季度单独维护。"}</p>
      </section>}
    {handoff && data && <TeamHandoff {...handoff} period={period} monthly={monthly} initialMonth={month}
      users={users} person={person} close={()=>setHandoff(undefined)}
      done={(summary,effectiveMonth)=>{
        setHandoff(undefined); setDirectory(undefined); selectTime(period,effectiveMonth);
        setSuccess(label(period)+" · "+summary); setReload(n=>n+1); void refresh();
      }}/>}
    {editor?.merge && data && <MergeDialog team={editor.team} merge={editor.merge} set={merge=>edit({...editor,merge})} teams={teams} workload={data.workload?.[editor.team.id]}
      period={label(period)+" · "+(offset+month)+" 月"} person={person} error={error} busy={busy} save={save} close={()=>{edit(undefined);setError("");}}/>}
    {editor && !editor.merge && data && <TeamDialog key={editor.team.id} editor={editor} set={team=>edit({...editor,team})}
      period={period+(monthly?" · "+(offset+month)+" 月":"")} users={users} person={person} error={error} busy={busy} save={save}
      close={()=>{edit(undefined);setError("");}}/>}
  </div>;
}

function MergeDialog({team, merge, set, teams, workload, period, person, error, busy, save, close}: {
  team:RosterTeam; merge:NonNullable<Editor["merge"]>; set:(merge:NonNullable<Editor["merge"]>)=>void; teams:RosterTeam[];
  workload?:{krs:number;led:number;personal:number}; period:string; person:(email:string)=>string; error:string; busy:boolean; save:()=>void; close:()=>void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(()=>{dialog.current?.showModal();},[]);
  const target=teams.find(t=>t.id===merge.into), people=team.members.length+Number(!!team.lead);
  return <dialog ref={dialog} aria-label="合并团队" onCancel={e=>{e.preventDefault();if(!busy)close();}}
    className="fixed inset-0 m-auto max-h-[90dvh] w-[min(94vw,560px)] rounded-2xl bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/35">
    <form className="space-y-4 p-6" onSubmit={e=>{e.preventDefault();save();}}>
      <div className="flex items-center gap-2"><GitMerge size={19}/><h3 className="text-lg font-semibold">合并团队 · {team.name}</h3>
        <span className="ml-auto rounded-md bg-blue-50 px-2 py-1 text-xs text-blue-700">{period}起生效</span></div>
      <label className="block text-sm">并入哪个团队<select required aria-label="接收团队" className={field+" mt-1"} value={merge.into} onChange={e=>set({...merge,into:e.target.value})}>
        <option value="">选择接收团队</option>{teams.filter(t=>t.id!==team.id).map(t=><option key={t.id} value={t.id}>{t.name} · {t.lead?person(t.lead):"无负责人"}</option>)}</select></label>
      <p className="text-sm leading-6 text-slate-600">{people} 位成员、{workload?.krs??0} 条团队 KR 和 {workload?.personal??0} 条个人 KR 一起过去，进展和对齐保留。之前的月份不变。两组有相同的 KR 时都会保留，并注明来源。</p>
      {!!workload?.led&&!!team.lead&&<label className="flex items-start gap-2 text-sm leading-6"><input type="checkbox" className="mt-1.5" checked={merge.keepOwners} onChange={e=>set({...merge,keepOwners:e.target.checked})}/>
        <span>{person(team.lead)} 名下的 {workload.led} 条 KR 仍由本人负责{!merge.keepOwners&&<span className="block text-amber-700">将改由 {target?.lead?person(target.lead):"接收团队 TL"} 负责</span>}</span></label>}
      {error && <p role="alert" className="rounded-md bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      <div className="flex justify-end gap-3"><button type="button" disabled={busy} className="px-3 text-sm" onClick={close}>取消</button>
        <button type="submit" disabled={busy||!merge.into} className={primary}>{busy?"保存中…":"确认合并"}</button></div>
    </form>
  </dialog>;
}

function TeamDialog({editor, set, period, users, person, error, busy, save, close}: {
  editor: Editor; set:(team:RosterTeam)=>void; period:string; users:AdminConfig["users"]; person:(email:string)=>string;
  error:string; busy:boolean; save:()=>void; close:()=>void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [q, search] = useState("");
  const {team,retire}=editor;
  const chiefs=team.id==="eng";
  useEffect(()=>{dialog.current?.showModal();},[]);
  const title=chiefs?"CTO/VP 名单":retire?"撤销团队":team.id?"编辑团队":"新增团队";
  return <dialog ref={dialog} aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)close();}}
    className="fixed inset-0 m-auto max-h-[90dvh] w-[min(94vw,560px)] rounded-2xl bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/35">
    <form className="space-y-4 p-6" onSubmit={e=>{e.preventDefault();save();}}>
      <div className="flex items-center gap-2">{retire?<Archive size={19}/>:<Users size={19}/>}<h3 className="text-lg font-semibold">{title}</h3>
        <span className="ml-auto rounded-md bg-blue-50 px-2 py-1 text-xs text-blue-700">{label(period)} 起生效</span></div>
      {retire ? <p className="text-sm leading-6">确认撤销 <strong>{team.name}</strong>？该团队将退出本季度及后续继承组织的团队列表，之前的记录保留。仍有目标或草稿时无法撤销。</p> : <>
        {!chiefs&&<label className="block text-sm">团队名称<input required maxLength={80} value={team.name} className={field+" mt-1"} onChange={e=>set({...team,name:e.target.value})}/></label>}
        <label className="block text-sm">{chiefs?"工程负责人":"负责人"}<select required className={field+" mt-1"} value={team.lead} onChange={e=>{
          const lead=e.target.value;
          set({...team,lead,members:[...new Set([...team.members,team.lead])].filter(m=>m&&m!==lead)});
        }}><option value="">选择已启用的成员</option>{users.map(u=><option value={u.email} key={u.email}>{person(u.email)}</option>)}</select></label>
        {!chiefs&&<div className="flex items-center gap-3 text-sm">团队颜色{rosterColors.map(c=><button key={c} type="button" aria-label={"选择 "+c} aria-pressed={team.color===c}
          className="grid h-6 w-6 place-items-center rounded-full text-white" style={{background:teamColor(c)}} onClick={()=>set({...team,color:c})}>{team.color===c&&<Check size={15}/>}</button>)}</div>}
        <label className="block text-sm">{chiefs?"其他 CTO/VP":"团队成员"} · {team.members.length} 人（不含负责人）
          <input type="search" placeholder="搜索姓名或邮箱" className={field+" mt-1"} value={q} onChange={e=>search(e.target.value)}/></label>
        <div className="max-h-48 overflow-y-auto rounded-lg border border-border p-2">
          {users.filter(u=>u.email!==team.lead && (person(u.email)+" "+u.email).toLowerCase().includes(q.trim().toLowerCase())).map(u=>
            <label key={u.email} className="flex cursor-pointer items-center gap-2 rounded p-2 text-sm hover:bg-slate-50">
              <input type="checkbox" checked={team.members.includes(u.email)} onChange={e=>set({...team,members:e.target.checked?[...team.members,u.email]:team.members.filter(m=>m!==u.email)})}/>
              {person(u.email)}</label>)}
        </div>
        <p className="text-xs leading-5 text-slate-500">{chiefs?"名单上的人权限相同：发布工程总表、新建和启动季度、直接负责总表 KR。更换负责人后原负责人默认留在名单里，不需要时请取消勾选。":
          "直属 Engineering。可加入多个团队，只有负责人获得该团队的发布权限。更换负责人后原负责人默认保留为成员，指定由其负责的 KR 不变，需要时用「交接 KR」转走。"}</p>
      </>}
      {error && <p role="alert" className="rounded-md bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      <div className="flex justify-end gap-3"><button type="button" disabled={busy} className="px-3 text-sm" onClick={close}>取消</button>
        <button type="submit" disabled={busy} className={primary+(retire?" !bg-rose-600":"")}>{busy?"保存中…":retire?"确认撤销":"保存变更"}</button></div>
    </form>
  </dialog>;
}
