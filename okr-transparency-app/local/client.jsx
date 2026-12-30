import React,{useState,useEffect,useSyncExternalStore} from 'react'
import {useLanguage} from '@/components/language'
import {createDraftSync} from './draft-sync.mjs'
import {englishMessage} from './messages.mjs'
import {normalize} from './model.mjs'
import {isForeign,quarterTexts} from './texts.mjs'
const none={}
let workspace,tail=Promise.resolve(),inEnglish=false
/** The language messages from here on are written in. */
export const speak=english=>{inEnglish=english}
export function current(){return workspace}
export function periods(){return workspace.calendar.periods.map(p=>p.id).sort()}
export function load(id){return workspace.catalog[id]}
export function draftKey(scope,unit,month){
 return scope+':'+(scope==='progress'?month:unit)
}
const problem=(code,zh,en)=>Object.assign(Error(inEnglish?en:zh),{code})
const unreachable=()=>problem('offline','网络中断或服务暂不可用，请稍后重试','The service cannot be reached. Try again shortly.')
/** The quarters of an answer, with those this page had already and that are therefore only named in it. */
function complete({catalog,quarters},held){
 const result={...catalog}
 for(const [id,{supervisor}] of Object.entries(quarters||{}))if(!result[id]){
   const db=held.catalog[id]
   result[id]=db.supervisor===supervisor?db:{...db,supervisor}
 }
 return result
}
async function request(payload){
 const held=workspace
 // Quarters are large. Only those that changed since this page received them are sent again.
 if(held?.quarters&&!['draft','draftState','poll'].includes(payload.type))payload={...payload,
   have:Object.fromEntries(Object.entries(held.quarters).map(([id,q])=>[id,q.version]))}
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
 if(!r.ok)throw Object.assign(Error(inEnglish?englishMessage(packet.error):packet.error),{code:packet.code||(r.status>=500?'server':undefined)})
 if(packet.token)sessionStorage.setItem('lab.session',packet.token)
 if(payload.type==='load'&&payload.period&&packet.state?.period!==payload.period)throw problem(undefined,'季度读取不一致，请重新选择','The quarter did not load correctly. Choose it again.')
 if(packet.state){
   workspace={...packet.state,catalog:complete(packet.state,held)}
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

const sync=createDraftSync({send,conflict:()=>problem('draft-conflict','草稿已在其他窗口或由他人更新，请核对。','This draft was changed in another window or by someone else. Please check it.')})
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
 if(!entry?.rev)throw problem(undefined,'草稿尚未保存，请核对后再发布','This draft is not saved yet. Check it before publishing.')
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
export function useDraftBody(key){
 // Read from where the edit lands. The page would otherwise miss the very first change to a new draft.
 return useSyncExternalStore(sync.subscribe,()=>sync.get(owner(),key)?.body||none,()=>none)
}
/** saved, pending, saving, offline, signin, server, busy, conflict or failed. */
export function useDraftStatus(key){
 return useSyncExternalStore(sync.subscribe,()=>sync.get(owner(),key)?.status||'saved',()=>'saved')
}
const words=new Map(),readers=new Set()
let arrivals=0
const known=(db,lang)=>words.get(db?.period+'|'+lang)||none
const untranslated=(db,lang)=>!!db&&!db.archive&&quarterTexts(db).some(text=>isForeign(text,lang)&&!Object.hasOwn(known(db,lang),text))
async function translate(db,lang,only){
 const answer=await fetch('/api/workspace/translations?'+new URLSearchParams({period:db.period,lang,...only}),{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null)
 if(answer&&Object.keys(answer.texts).length){
  words.set(db.period+'|'+lang,{...known(db,lang),...answer.texts})
  arrivals++
  for(const notify of readers)notify()
 }
 return answer
}
/**
 * What others wrote, in the reader's language. The first quarter given is the one on screen.
 * tr: a text as it is shown. The original stays until a translation is there.
 * source: the original behind a text someone copied from the screen, for checks that look for the same goal.
 */
export function useTranslations(quarters,lang){
 useSyncExternalStore(change=>{readers.add(change);return ()=>readers.delete(change)},()=>arrivals,()=>0)
 const maps=quarters.map(db=>known(db,lang))
 return {
  tr:text=>{const map=maps.find(m=>Object.hasOwn(m,text));return map?map[text]:text},
  source:text=>originals(maps[0]).get(normalize(text))??text
 }
}
const reversed=new WeakMap()
function originals(map){
 if(!reversed.has(map))reversed.set(map,new Map(Object.entries(map).map(([text,shown])=>[normalize(shown),text]).filter(([key])=>key)))
 return reversed.get(map)
}
/** Fetches what is missing for one quarter. Shows nothing. */
export function Translations({db,lang}){
 useEffect(()=>{
  let live=true,timer,wait=2000
  async function load(){
   if(!live||!untranslated(db,lang))return
   const answer=await translate(db,lang)
   // More to come, an outage, or a text saved after this answer was put together.
   if(live&&untranslated(db,lang))timer=setTimeout(load,answer?.pending&&!answer.failed?500:wait*=2)
  }
  load()
  return ()=>{live=false;clearTimeout(timer)}
 },[db,lang])
 return null
}
/** Stored translations arrive quickly. Waiting for them briefly saves the reader a page that changes language. */
const readable=(db,lang)=>untranslated(db,lang)&&Promise.race([translate(db,lang,{stored:1}),new Promise(done=>setTimeout(done,1000))])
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
 const {lang}=useLanguage(), english=lang==='en'
 speak(english)
 useUnsavedDrafts()
 useEffect(()=>{send({type:'load',period:new URLSearchParams(location.search).get('period')}).then(()=>readable(load(current().period),lang)).then(()=>set(true)).catch(e=>warn(e.message))},[])
 if(!ready)return <main className="p-10 text-center">{error||(english?'Loading the quarter…':'正在读取季度…')}</main>
 return <App/>
}
