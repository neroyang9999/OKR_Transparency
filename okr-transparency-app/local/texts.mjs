import {detectOkrLanguage} from '../src/lib/okr/bilingual'

/** Everything people wrote in a quarter that is shown to others. Drafts are not part of it. */
export function quarterTexts(db){
 const texts=new Set()
 const add=(...values)=>{for(const value of values)if(typeof value==='string'&&value.trim())texts.add(value).add(value.trim())}
 for(const e of db.events||[]){
   add(e.label,e.follow?.accepted?.acceptNote)
   for(const c of e.changes||[]){
     add(c.title,c.criterion,c.short,c.group,c.boardGroup,c.note,c.extra,c.reason,c.baseline,c.dependencies)
     for(const [,label,short] of c.timeline||[])add(label,short)
   }
   for(const issue of e.follow?.add||[])add(issue.text)
 }
 for(const r of db.reports||[])add(r.actual,r.risk,r.decision)
 for(const c of db.importedMaster?.changes||[])add(c.from,c.to)
 return [...texts]
}
/** Text without words of either language, such as a code or a number, reads the same for everyone. */
export const isForeign=(text,lang)=>detectOkrLanguage(text)===(lang==='en'?'zh':'en')
