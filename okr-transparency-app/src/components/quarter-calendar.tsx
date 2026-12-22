"use client"
import {useEffect,useState} from "react"
import {useAppIdentity} from "./auth-provider"
import {actionQuarterCaption} from "@/app/my/quarter"
import {directEngineering,isSoftware} from "@lab/team-structure.mjs"
import type {AdminPeriodStatus} from "@/lib/admin/config"
import type {Lang} from "@/lib/i18n"

export type CalendarRow={id:string; shortLabel:string; source:"team"|"engineering"|"workspace"; status:AdminPeriodStatus; rev:number; teams:number;covered:number;unassigned?:number;latest?:number;hasMaster:boolean;hasBoard?:boolean;teamStatus?:AdminPeriodStatus}
export type Calendar={periods:CalendarRow[];defaultId:string}

export function useCalendar(enabled=true){
 const {localWorkspace}=useAppIdentity()
 const [calendar,setCalendar]=useState<Calendar|null>(null)
 const [error,setError]=useState(false)
 useEffect(()=>{
   if(!enabled||!localWorkspace)return
   let alive=true,running=false
   async function refresh(){
     if(!alive||running||document.hidden)return
     running=true
     try{
       const response=await fetch('/api/periods',{cache:'no-store'})
       if(!response.ok)throw Error()
       const next=await response.json()
       if(alive){setCalendar(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);setError(false)}
     }catch{if(alive)setError(true)}finally{running=false}
   }
   void refresh()
   const timer=setInterval(refresh,4500)
   window.addEventListener('focus',refresh)
   return ()=>{alive=false;clearInterval(timer);window.removeEventListener('focus',refresh)}
 },[enabled,localWorkspace])
 return {calendar,error,setCalendar}
}

export function HistoricalPicker({selected,lang,path,team}:{selected:string;lang:Lang;path:string;team?:string}){
 const {calendar}=useCalendar()
 const en=lang==='en'
 return <select className="h-9 max-w-full cursor-pointer rounded-md border border-border bg-white px-2 text-sm font-medium text-slate-700" aria-label={en?"Select quarter":"选择季度"} value={selected}
 onChange={e=>{
   const row=calendar?.periods.find(p=>p.id===e.target.value)
   if(!row)return
   const query=new URLSearchParams({period:row.id})
   if(en)query.set("lang","en")
   if(team)query.set("team",team)
   if(path==="/search"){
     const form=e.currentTarget.form
     const input=form?new FormData(form):new URLSearchParams(location.search)
     for(const k of ["q","team","confidence","type"]){
       const value=input.get(k)
       if(typeof value==="string"&&value)query.set(k,value)
     }
   }
   if(directEngineering(row.id)&&isSoftware(query.get("team")))query.delete("team")
   location.assign(path+"?"+query)
 }}>
 {calendar?calendar.periods.map(p=><option key={p.id} value={p.id}>{p.shortLabel} · {actionQuarterCaption(p,en)}</option>):<option value={selected}>{selected.toUpperCase().replace('-',' ')}</option>}
 </select>
}
