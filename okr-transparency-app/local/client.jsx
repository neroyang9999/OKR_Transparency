import React,{useState,useEffect,useSyncExternalStore} from 'react'
import {createDraftSync} from './draft-sync.mjs'
let workspace,tail=Promise.resolve()
export function current(){return workspace}
export function periods(){return workspace.calendar.periods.map(p=>p.id).sort()}
export function load(id){return workspace.catalog[id]}
export function draftKey(scope,unit,month){
 return scope+':'+(scope==='progress'?month:unit)
}
const english=()=>new URLSearchParams(location.search).get('lang')==='en'
const problem=(code,zh,en)=>Object.assign(Error(english()?en:zh),{code})
const unreachable=()=>problem('offline','网络中断或服务暂不可用，请稍后重试','The service cannot be reached. Try again shortly.')
async function request(payload){
 const abort=new AbortController()
 const timeout=setTimeout(()=>abort.abort(),20000)
 try{
 const body=JSON.stringify(payload)
 const r=await fetch('/api/workspace',{signal:abort.signal,method:'POST',keepalive:payload.type==='draft'&&body.length<15000,
   // With this header an expired company login answers 401 instead of an unreadable redirect.
   headers:{'content-type':'application/json','x-requested-with':'XMLHttpRequest','x-test-session':workspace?.simulated===false?'':sessionStorage.getItem('lab.session')||''},body})
   .catch(()=>{throw unreachable()})
 if(r.status===401)throw problem('signin','登录已过期。请在新标签页打开本站登录，再回到这里继续','Your sign-in expired. Open this site in a new tab to sign in, then return here.')
 if(!r.headers.get('content-type')?.includes('application/json'))throw unreachable()
 const packet=await r.json().catch(()=>{throw unreachable()})
 if(!r.ok)throw Object.assign(Error(packet.error),{code:packet.code||(r.status>=500?'server':undefined)})
 if(packet.token)sessionStorage.setItem('lab.session',packet.token)
 if(payload.type==='load'&&payload.period&&packet.state?.period!==payload.period)throw Error('季度读取不一致，请重新选择')
 if(packet.state){
   workspace=packet.state
   workspace.drafts=sync.adopt(owner(),workspace.drafts)
 }
 return packet.result
 }finally{clearTimeout(timeout)}
}
export function send(payload){
 const run=tail.then(()=>request(payload))
 tail=run.catch(()=>{})
 return run
}
// A check for news neither waits for saves nor delays them.
export const poll=()=>request({type:'poll'})

const sync=createDraftSync({send})
const owner=()=>workspace.period+'|'+workspace.actor
export function saveDraft(scope,unit,month,body){
 const {period,actor}=workspace, key=draftKey(scope,unit,month)
 workspace.drafts[key]=sync.edit(owner(),key,{period,actor,month,scope,unit},body)
}
export async function discardDraft(scope,unit,month){
 const key=draftKey(scope,unit,month), body=workspace.drafts[key]?.body
 saveDraft(scope,unit,month,null)
 // The page still shows the text, so a failed discard must not leave an empty draft behind it.
 try{await sync.flush(owner(),key)}catch(e){saveDraft(scope,unit,month,body);throw e}
}
export async function publishDraft(scope,unit,month){
 const key=draftKey(scope,unit,month)
 // A draft carried over from a former team has not been saved under this one yet.
 if(workspace.drafts[key]?.body&&!workspace.drafts[key].rev)saveDraft(scope,unit,month,workspace.drafts[key].body)
 await sync.flush(owner(),key)
 const entry=workspace.drafts[key]
 if(!entry?.rev)throw Error('草稿尚未保存，请核对后再发布')
 return {scope,rev:entry.rev}
}
export const settleDraft=(key,keepMine)=>sync.resolve(owner(),key,keepMine)
export const draftConflict=key=>sync.get(owner(),key)?.remote
/** The drafts that could not be saved. */
export const flushDrafts=()=>sync.flushAll()
export function dropDrafts(list){
 sync.drop(list)
 for(const [key,entry] of Object.entries(workspace.drafts))if(list.includes(entry))delete workspace.drafts[key]
}
/** Counts how often someone else's version took the place of the one on this page. */
export const draftReplaced=key=>workspace.drafts[key]?.replaced||0
const none={}
export function useDraftBody(key){
 // Read from where the edit lands. The page would otherwise miss the very first change to a new draft.
 return useSyncExternalStore(sync.subscribe,()=>sync.get(owner(),key)?.body||none,()=>none)
}
/** saved, pending, saving, offline, signin, server, busy, conflict or failed. */
export function useDraftStatus(key){
 return useSyncExternalStore(sync.subscribe,()=>sync.get(owner(),key)?.status||'saved',()=>'saved')
}
function useUnsavedDrafts(){
 useEffect(()=>{
  const save=()=>{if(sync.unsaved())sync.flushAll()}
  const hidden=()=>{if(document.hidden)save()}
  function leave(e){
    if(!sync.unsaved())return
    save()
    e.preventDefault()
    e.returnValue=true
  }
  window.addEventListener('beforeunload',leave)
  window.addEventListener('pagehide',save)
  window.addEventListener('online',save)
  window.addEventListener('focus',save)
  document.addEventListener('visibilitychange',hidden)
  return ()=>{
   window.removeEventListener('beforeunload',leave)
   window.removeEventListener('pagehide',save)
   window.removeEventListener('online',save)
   window.removeEventListener('focus',save)
   document.removeEventListener('visibilitychange',hidden)
  }
 },[])
}
export function Bootstrap({App}){
 const [ready,set]=useState(false),[error,warn]=useState('')
 useUnsavedDrafts()
 useEffect(()=>{send({type:'load',period:new URLSearchParams(location.search).get('period')}).then(()=>set(true)).catch(e=>warn(e.message))},[])
 if(!ready)return <main className="p-10 text-center">{error||'正在读取季度…'}</main>
 return <App/>
}
