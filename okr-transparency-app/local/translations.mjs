import {createHash} from 'node:crypto'
import {createGoogleCloudTranslator} from '@/lib/okr/translation'
import {mergeFirestoreFields,readFirestoreDocument} from '@/lib/storage/firestore'
import {readQuarter} from './store.mjs'
import {isForeign,quarterTexts} from './texts.mjs'

// Text is translated the first time someone needs it in the other language and
// kept for everyone. Saving never waits for this, and an outage only means that
// the original is shown.
const field=(lang,text)=>'t'+createHash('sha256').update(lang+'\n'+text).digest('hex').slice(0,32)
const path=period=>'quarterTranslations/'+period
// Small requests answer sooner and lose less when one fails. A Firestore document holds 1 MiB.
const perRequest=4500, together=4, longest=5000, pause=60000, largest=900000
const recent=new Map(), running=new Map(), setbacks=new Map()
let retryAt=0, allowance=perRequest

/** stored: only what is already there, which is quick. Otherwise what is missing gets translated first. */
export function translateQuarter(period,lang,{stored=false}={}){
 const key=[period,lang,stored].join('|')
 if(!running.has(key))running.set(key,build(period,lang,stored).finally(()=>running.delete(key)))
 return running.get(key)
}
async function build(period,lang,storedOnly){
 const [db,saved]=await Promise.all([readQuarter(period),readFirestoreDocument(path(period))])
 const stored=saved||{}
 // The imported plan came with a reviewed English version. The group name is one the workspace gives itself.
 const reviewed=lang==='en'?{'团队其他成果':'Other team results',...db.importedMaster?.translations}:{}
 const texts={}, missing=[]
 for(const text of quarterTexts(db).filter(t=>t.length<=longest&&isForeign(t,lang))){
   const name=field(lang,text)
   const known=(Object.hasOwn(reviewed,text)&&reviewed[text])||stored[name]||recent.get(name)
   if(known)texts[text]=known
   else missing.push({text,name})
 }
 if(storedOnly)return {texts,pending:missing.length}
 // A text that keeps failing is sent in ever smaller company, then alone, then rested. It never holds up the others.
 const now=Date.now(), tries=m=>setbacks.get(m.name)?.times||0
 const ready=missing.filter(m=>!(setbacks.get(m.name)?.until>now)).sort((a,b)=>tries(a)-tries(b))
 if(!ready.length)return {texts,pending:0}
 if(now<retryAt)return {texts,pending:ready.length,failed:true}
 const requests=[]
 for(const m of ready){
   const last=requests.at(-1), limit=tries(m)>2?0:allowance/2**tries(m)
   if(last&&last.times===tries(m)&&last.size+m.text.length<=limit){last.items.push(m);last.size+=m.text.length}
   else if(requests.length===together)break
   else requests.push({items:[m],size:m.text.length,times:tries(m)})
 }
 // One translator puts everything it is given into one request.
 const answers=await Promise.all(requests.map(({items})=>{
   const {translate}=createGoogleCloudTranslator()
   return Promise.all(items.map(m=>translate(m.text,lang).catch(()=>'')))
 }))
 const fresh={}, lost=[]
 requests.forEach(({items},i)=>items.forEach((m,j)=>{
   if(!answers[i][j])return lost.push({...m,alone:items.length===1})
   texts[m.text]=fresh[m.name]=answers[i][j]
   setbacks.delete(m.name)
 }))
 const failed=lost.length>0&&!Object.keys(fresh).length
 allowance=failed?Math.max(500,allowance/2):Math.min(perRequest,allowance*2)
 if(failed)retryAt=Date.now()+pause
 // When several requests fail together the service is down, which says nothing about the texts.
 if(!failed||requests.length===1)for(const m of lost)setbacks.set(m.name,{times:tries(m)+1,until:m.alone?Date.now()+10*pause:0})
 for(const [name,value] of Object.entries(fresh)){
   recent.set(name,value)
   if(recent.size>5000)recent.delete(recent.keys().next().value)
 }
 if(Object.keys(fresh).length&&Buffer.byteLength(JSON.stringify([stored,fresh]))<largest){
   await mergeFirestoreFields(path(period),fresh).catch(error=>console.warn(JSON.stringify({severity:'WARNING',event:'translations.store',message:error.message})))
 }
 return {texts,pending:ready.length-Object.keys(fresh).length,...(failed?{failed}:{})}
}
