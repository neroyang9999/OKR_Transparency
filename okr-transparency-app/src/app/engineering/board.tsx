"use client";

import Link from "next/link";
import { MemberName } from "../../components/member-name";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, FilePenLine, History, Presentation, X } from "lucide-react";
import { period, monthKey, monthLabel, quarterLabel, quarterStatus, type Entry, type Plan } from "./model";
import { Monthly } from "./monthly";
import { confirmLeave, guardNavigation, useMonthEntries } from "./month-editor";
import { englishQ1 } from "./q4-english";
import { QuarterPlan } from "./quarter";
import { QuarterPicker, type QuarterChoice } from "./quarter-picker";
import s from "./board.module.css";

type Props = {
  choices: QuarterChoice[];
  production?: boolean;
  data: Plan; personAtStart: string; startMonth: number; startMonthly: boolean;
  startEdit?: string; startDetail?: string; english: boolean; startRevision: boolean
};

function remember(person: string, month: number) {
  document.cookie = "okr-preview-person=" + encodeURIComponent(person) + "; Path=/; SameSite=Lax";
  document.cookie = "okr-preview-month=" + month + "; Path=/; SameSite=Lax";
}

export function Overlay({title, children, close, side=false}: {
  title:string; children:ReactNode; close:()=>void; side?:boolean
}) {
  const ref=useRef<HTMLDialogElement>(null);
  const english=useSearchParams().get("lang")==="en";
  useEffect(()=>{
    const el=ref.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  return <dialog ref={ref} className={side?s.drawer:s.dialog} aria-label={title} onCancel={close}
    onClick={e=>{
      const box=e.currentTarget.getBoundingClientRect();
      if (e.clientX<box.left || e.clientX>box.right || e.clientY<box.top || e.clientY>box.bottom) close();
    }}>
    <div className={s.dialogHead}><h2>{title}</h2><button aria-label={english?"Close details":"关闭详情"} onClick={close}><X size={18}/></button></div>
    <div className={s.content}>{children}</div>
  </dialog>;
}

export function EngineeringBoard({data:initial,choices,personAtStart,startMonth,startMonthly,startEdit,startDetail,english,startRevision,production=false}:Props) {
  const router=useRouter();
  const [meeting,setMeeting]=useState(false);
  const { entries: rawEntries, saveEntry, stale }=useMonthEntries(period,initial.entries,meeting,english,production);
  const sourceData={...initial,entries:rawEntries};
  const data=english?englishQ1(sourceData):sourceData;
  const { entries }=data;
  const all=data.groups.flatMap(g=>g.rows);
  const ownerLabel=(name:string)=>english && name==="待确认"?"TBD":name;
  const lang=english?"&lang=en":"";
  const people=Array.from(new Set(all.map(kr=>kr.owner).filter(name=>name&&name!=="待确认")));
  const editable=production?undefined:all.find(kr=>kr.id===startEdit && kr.owner===personAtStart);
  const [monthly,setMonthly]=useState(!production && startMonthly);
  const [month,setMonth]=useState(startMonth);
  const [person,setPerson]=useState(personAtStart);
  const [editing,setEditing]=useState<string|null>(editable?.id??null);
  const [mine,setMine]=useState(!!editable);
  const [revision,setRevision]=useState(!production && startRevision);
  const [panel,setPanel]=useState<string|null>(startDetail??null);
  const [message,setMessage]=useState(!production&&startEdit&&!editable?(english?"The selected owner cannot update this KR":"当前模拟身份不能填报这条 KR"):"");
  const myKrs=all.filter(k=>k.owner===person);
  const detail=all.find(kr=>kr.id===panel);
  const parent=data.groups.find(g=>g.rows.some(kr=>kr.id===panel));
  const [goBack]=useState(!!startEdit);
  const detailId=detail?.id;
  const history=english?"Revision history":"修订记录";
  const added=data.changes.filter(change=>!change.before).length;
  const revised=data.changes.length-added;
  const simulated=english?"Simulated progress":"模拟进展";
  const checkLink=guardNavigation(english);

  useEffect(()=>{
    if (!message) return;
    const timeout=setTimeout(()=>setMessage(""),2600);
    return ()=>clearTimeout(timeout);
  },[message]);

  useEffect(()=>{
    const query=new URLSearchParams(window.location.search);
    query.set("period",period);
    query.delete("group");query.delete("scope");
    if (monthly) {query.set("tab","monthly"); query.set("month",String(month));}
    else {query.delete("tab");query.delete("month");}
    if(editing)query.set("edit",editing);else query.delete("edit");
    if(revision)query.set("revision","1");else query.delete("revision");
    if(detailId)query.set("detail",detailId);else query.delete("detail");
    if(monthly)remember(person,month);
    window.history.replaceState(null,"","?"+query.toString());
  },[monthly,month,person,editing,revision,detailId]);

  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(e.key!=="Escape"||panel)return;
      if(editing){if(confirmLeave(english))setEditing(null);}
      else setMeeting(false);
    }
    window.addEventListener("keydown",key);
    return ()=>window.removeEventListener("keydown",key);
  },[editing,panel,english]);

  function leaveEditor(){
    if (editing && !confirmLeave(english))return false;
    setEditing(null);
    return true;
  }
  function selectPerson(next:string){
    if(!leaveEditor())return;
    setPerson(next);
  }
  function chooseMonth(next:number){
    if(next===month||!leaveEditor())return;
    setMonth(next);
  }
  function chooseView(next:boolean,own=false){
    if((monthly===next && mine===own)||!leaveEditor())return;
    setMonthly(next);setMine(own);
    window.scrollTo(0,0);
  }
  function beginEdit(id:string|null){
    if(editing===id)return;
    if(!leaveEditor())return;
    setPanel(null);setEditing(id);
  }
  function fill(){
    const next=myKrs.find(kr=>!entries[monthKey(kr.id,month)])||myKrs[0];
    if(!next || editing===next.id || !leaveEditor())return;
    setMonthly(true);setMine(true);setEditing(next.id);
  }
  async function save(id:string,entry:Entry,previous:Entry|null){
    await saveEntry(id,month,entry,previous);
    if(new URLSearchParams(window.location.search).get("month")===String(month)){
      setEditing(current=>current===id?null:current);
    }
    setMessage(english?monthLabel(month,true)+" progress saved locally":month+" 月进展已保存到本机");
    router.refresh();
  }
  function toggleMeeting(){
    if(!leaveEditor())return;
    setMonthly(true);setMine(false);setMeeting(!meeting);
    window.scrollTo(0,0);
  }
  const months=<div className={s.months} aria-label={english?"Choose month":"选择月份"}>{[1,2,3].map(i=>
    <button key={i} onClick={()=>chooseMonth(i)} aria-pressed={month===i}>{monthLabel(i,english)}</button>)}</div>;
  const status=quarterStatus(period,english,revision);
  return <div className={s.board} data-meeting={meeting}>
    <div className={s.hero}>
      <h1>{meeting?(english?"Engineering progress":"工程 OKR 完成度"):(english?"Engineering OKRs":"工程总表")}</h1>
      {meeting?<><span className={s.subtitle}>2027 Q1　{simulated}</span><div className={s.right}>{months}
        <button className={s.outline} onClick={toggleMeeting}>{english?"Exit":"退出会议"}</button></div></>:<>
        <QuarterPicker current={period} choices={choices} english={english} revision={revision} />
        {production ? <span className={s.phase} data-revision={false}>{status}</span> :
        <label title={english?"Local preview stage":"切换本地预览状态"} className={s.phase} data-revision={revision}>{status}<ChevronDown size={14}/>
          <select aria-label={english?"Preview stage":"切换预览状态"} value={revision?"revision":"planning"} onChange={e=>setRevision(e.target.value==="revision")}>
            <option value="planning">{quarterStatus(period,english)}</option>
            <option value="revision">{quarterStatus(period,english,true)}</option>
          </select>
        </label>}
        <div className={s.right}>
          {monthly ? <>
            <button className={s.outline} onClick={fill}><FilePenLine size={17}/>{english?"Simulate update":"模拟填报"}</button>
            <button className={s.primary} onClick={toggleMeeting}><Presentation size={18}/>{english?"Present":"会议模式"}</button>
          </> : <button className={s.primary} onClick={()=>setPanel("history")}><History size={16}/>{history}</button>}
        </div>
      </>}
    </div>
    {monthly&&!meeting&&<div className={s.toolbar} data-report={true}>
      <div className={s.tabs}>
        <button aria-pressed={!monthly} onClick={()=>chooseView(false)}>{english?"Quarterly plan":"季度计划"}</button>
        <button aria-pressed={monthly} onClick={()=>{if(!monthly)chooseView(true)}}>{english?"Monthly progress":"月度进展"}</button>
      </div>
      {months}<span className={s.subtitle}>{simulated}</span>
        <div className={s.filters}>
          <button aria-pressed={!mine} onClick={()=>chooseView(true)}>{english?"All KRs":"全部 KR"}</button>
          <button aria-pressed={mine} onClick={()=>chooseView(true,true)}>{english?"My KRs":"我的 KR"} {myKrs.length}</button>
          <label title={english?"Simulated owner":"切换模拟负责人"}>{person}<ChevronDown size={14}/>
            <select aria-label={english?"Switch simulated owner":"切换模拟负责人"} value={person} onChange={e=>selectPerson(e.target.value)}>
              {people.map(p=><option key={p}>{p}</option>)}
            </select>
          </label>
          {goBack&&<Link href={english?"/my?lang=en":"/my"} prefetch={false} onNavigate={checkLink}>{english?"My actions":"返回我的行动"}</Link>}
        </div>
    </div>}
    {monthly?<Monthly english={english} rawEntries={rawEntries} stale={stale} groups={data.groups} entries={entries} month={month} person={person} mine={mine} meeting={meeting}
      editing={editing} onEdit={beginEdit} onDetail={setPanel} onSave={save}/>:
      <QuarterPlan groups={data.groups} english={english} changes={data.changes} revision={revision} onDetail={setPanel}/>}
    {message&&<div role="status" className={s.toast}>{message}</div>}
    {panel==="history"&&<Overlay side title={history} close={()=>setPanel(null)}>
      <p>{quarterLabel(period)}　·　{english?added+" added, "+revised+" revised":added+" 条新增，"+revised+" 条修改"}</p>
      <p className={s.subtitle}>{english?"Only changes to KR content are shown.":"仅展示两个版本之间的 KR 内容变化。"}</p>
      {data.changes.map(c=>{
        const r=all.find(k=>k.id===c.id)!;
        return <article key={c.id} className={s.change}>
          <h3><small>{c.before?(english?"Revised":"修改"):(english?"Added":"新增")}</small>{r.title}<span>{ownerLabel(r.owner)}</span></h3>
          {c.before&&<p>{english?"Before":"原"}　{c.from}</p>}<p>{c.to.replaceAll("**","")}</p>
          <details><summary>{c.before?(english?"Compare originals":"对照原文"):(english?"View original":"查看原文")}</summary>
            {c.before&&<p>{c.before}</p>}<p>{r.original}</p>
          </details>
        </article>
      })}
    </Overlay>}
    {detail&&parent&&<Overlay title={detail.title} close={()=>setPanel(null)} side>
      <p className={s.subtitle}>2027 Q1　/　{parent.id} · KR{detail.id.split("-")[1]}　　{english?"Owner":"负责人"}　<MemberName href={detail.ownerHref}>{ownerLabel(detail.owner)}</MemberName></p>
      <p>{detail.goal}</p>
      <h3>{english?"Original OKR":"OKR 原文"}</h3><p className={s.original}>{detail.original}</p>
      {!production&&monthly&&<><h3>{english?"Monthly history":"月度记录"} <span>{simulated}</span></h3>
      {[1,2,3].map(m=>{
        const v=entries[monthKey(detail.id,m)];
        return <div key={m} className={s.record} data-selected={monthly&&month===m}>
          <b>{monthLabel(m,english)}　{v?v.score+"%":english?"Due":"待填"}</b>{v?.flag&&<span>{english?"Discuss":"会上讨论"}</span>}
          {v&&<p>{v.note||(english?"No note":"未填写进展说明")}</p>}
        </div>
      })}
      <div className={s.links}>
        <Link prefetch={false} onNavigate={checkLink} href={"/okr/ENG-"+detail.id+"?period="+period+lang}>{english?"Full details":"打开完整页"}</Link>
        <Link prefetch={false} onNavigate={checkLink} href={"/map?period="+period+lang}>{english?"Alignment":"对齐视图"}</Link>
      </div>
      {detail.owner!=="待确认"&&<button className={s.primary} onClick={()=>{
        if(editing===detail.id){setPanel(null);return;}
        if(!leaveEditor())return;
        setPerson(detail.owner);setMonthly(true);setMine(false);setEditing(detail.id);setPanel(null)
      }}>{english?"Update "+monthLabel(month,true)+(detail.owner===person?"":" as "+detail.owner)
        :(detail.owner===person?"更新 ":("以 "+detail.owner+" 模拟更新 "))+month+" 月进展"}</button>}</>}
    </Overlay>}
  </div>;
}
