import React,{useState,useEffect} from 'react'
let workspace,tail=Promise.resolve()
export function current(){return workspace}
export function periods(){return workspace.calendar.periods.map(p=>p.id).sort()}
export function load(id){return workspace.catalog[id]}
export function draftKey(scope,unit,month){
 return scope+':'+(scope==='progress'?month:unit)
}
async function request(payload){
 const abort=new AbortController()
 const timeout=setTimeout(()=>abort.abort(),20000)
 try{
 const r=await fetch('/api/workspace',{signal:abort.signal,method:'POST',keepalive:payload.type==='draft'&&JSON.stringify(payload).length<15000,headers:{'content-type':'application/json','x-test-session':workspace?.simulated===false?'':sessionStorage.getItem('lab.session')||''},body:JSON.stringify(payload)})
 if(!r.headers.get('content-type')?.includes('application/json'))throw Error('服务不可用，请不要关闭页面')
 const packet=await r.json()
 if(!r.ok)throw Error(packet.error)
 if(packet.token)sessionStorage.setItem('lab.session',packet.token)
 if(payload.type==='load'&&payload.period&&packet.state?.period!==payload.period)throw Error('季度读取不一致，请重新选择')
 if(packet.state)workspace=packet.state
 return packet.result
 }finally{clearTimeout(timeout)}
}
export function send(payload){
 const run=tail.then(()=>request(payload))
 tail=run.catch(()=>{})
 return run
}
export function saveDraft(scope,unit,month,body){
 const key=draftKey(scope,unit,month)
 const entry=workspace.drafts[key]??={rev:0}
 const {period,actor}=workspace
 entry.body=body
 const run=tail.then(async()=>{
   const r=await request({type:'draft',period,actor,month,scope,unit,rev:entry.rev,body})
   entry.rev=r.rev
 })
 tail=run.catch(()=>{})
 return run
}
export async function publishDraft(scope,unit,month){
 await tail
 const entry=workspace.drafts[draftKey(scope,unit,month)]
 if(!entry?.rev)throw Error('草稿尚未保存，请核对后再发布')
 return {scope,rev:entry.rev}
}
export function Bootstrap({App}){
 const [ready,set]=useState(false),[error,warn]=useState('')
 useEffect(()=>{send({type:'load',period:new URLSearchParams(location.search).get('period')}).then(()=>set(true)).catch(e=>warn(e.message))},[])
 if(!ready)return <main className="p-10 text-center">{error||'正在读取季度…'}</main>
 return <App/>
}
