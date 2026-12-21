"use client"
import NativeLink from "next/link"
import {MemberName as NativeName} from "@/components/member-name"
import React,{createContext,useContext} from 'react'
type QuarterContext = {
 period:string; actor:string; english:boolean; manager:boolean; editable:boolean
 route:{page:keyof typeof routeMap}; team?:{id:string;name:string}; tab:string;month:number
 calendarMonth:(n:number)=>number; open:(kind:string,id?:string,options?:object)=>void
 filter:{archiveGroup?:string;archiveDetail?:string}; db:{archive?:unknown;names?:Record<string,string>}
 drafts:Record<string,unknown>; close:()=>void; meeting:boolean; setEnglish:(value:boolean)=>void
}
export const Local=createContext<QuarterContext|null>(null)
export const routeMap={master:'/engineering',my:'/my',team:'/',stats:'/teams',map:'/map',search:'/search'}
const paramsFor=ctx=>{
  const params=new URLSearchParams({period:ctx.period})
  if(ctx.filter.archiveGroup)params.set("group",ctx.filter.archiveGroup)
  if(ctx.filter.archiveDetail)params.set("detail",ctx.filter.archiveDetail)
  if(ctx.english)params.set('lang','en')
  if(ctx.team&&ctx.route.page!=='master')params.set('team',ctx.team.name)
  return params
}
export function usePathname(){return routeMap[useContext(Local)!.route.page]}
export function useSearchParams(){return paramsFor(useContext(Local))}
export function useRouter(){
  const ctx=useContext(Local)
  return {push:href=>follow(ctx,href),replace:href=>follow(ctx,href),refresh:()=>{},back:()=>ctx?.close()}
}
function follow(ctx,href){
  if(!href)return
  const u=new URL(href,'https://preview.invalid')
  const q=u.searchParams
  const page=Object.keys(routeMap).find(k=>routeMap[k]===u.pathname)
  if(page==='master'&&q.has('group')&&ctx.db.archive){ctx.setFilter({archiveGroup:q.get('group'),archiveDetail:''});return}
  const target=ctx.teams.find(t=>t.id===q.get('team')||t.name===q.get('team'))
  const id=q.get('detail')||q.get('edit')||(u.pathname.startsWith('/okr/')?decodeURIComponent(u.pathname.slice(5)):null)
  if(id&&ctx.db.archive?.official){ctx.go('search',{record:id});return}
  if(id&&ctx.rows.some(g=>g.id===id)){ctx.open(q.has('edit')?'quick':'detail',id);return}
  if(page==='stats')ctx.setStatsTeam(q.get('team')==='waiting'?'waiting':target?.id||'')
  if(page==='search')ctx.setSearch({q:q.get('q')||'',team:ctx.route.page==='stats'?ctx.statsTeam:target?.id||''})
  if(page)ctx.go(page,page==='team'&&target&&target.id!==ctx.team?.id?{team:target.id}:{monthly:page==='master'&&q.get('tab')==='monthly'})
}
export default function Link({href,prefetch,onNavigate,replace,scroll,children,onClick,...props}:React.ComponentProps<typeof NativeLink> & {href:string}){
  const ctx=useContext(Local)
  if(!ctx||href?.startsWith("/admin")||/^\/engineering(?:\?lang=en)?$/.test(href))return <NativeLink href={href} {...props} prefetch={prefetch} replace={replace} scroll={scroll} onClick={onClick} onNavigate={onNavigate}>{children}</NativeLink>

  function navigate(e){
    if(onClick)onClick(e)
    if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.button!==0)return
    e.preventDefault()
    if(['zh','en'].includes(e.currentTarget.dataset.locale)){
      ctx?.setEnglish(e.currentTarget.dataset.locale==='en')
    }else follow(ctx,href)
    e.currentTarget.closest('details')?.removeAttribute('open')
  }
  return <a {...props} href={href} onClick={navigate}>{children}</a>
}
export function MemberName({href,children,className='member-link'}:React.ComponentProps<typeof NativeName>){
  const ctx=useContext(Local)
  if(!ctx)return <NativeName href={href} className={className}>{children}</NativeName>
  if(!href||ctx.meeting)return <>{children}</>
  const member=href.includes('member=')&&new URL(href,'https://preview.invalid').searchParams.get('member')
  const person=member||String(children)
  const alt=ctx.db.names?.[person]
  return <button className={className} onClick={e=>{e.stopPropagation();ctx.open('person','',{person})}}>
    {member&&typeof children!=='string'?<span>{person}{alt&&alt!==person?' · '+alt:''}</span>:children}
  </button>
}

export type ReadonlyURLSearchParams=URLSearchParams
