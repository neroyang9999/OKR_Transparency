import {createHash} from 'node:crypto'
import {queryFirestoreDocuments} from '@/lib/storage/firestore'

// Every draft is a document of its own. A save is only compared with the draft it replaces, so people who write at the
// same time never wait for each other. Versions without this file kept drafts as revisions listed in the shared index.
// Those are still read but never touched, so a version that is rolled back to finds them the way it left them.
export const draftId=({period,scope,unit})=>createHash('sha256').update(JSON.stringify([period,scope,unit])).digest('hex')
/** Where drafts are looked up: those of one person in a quarter, or its team plans. */
export const shelf=(period,person='team')=>period+'|'+person
const shelfOf=d=>shelf(d.period,d.scope==='team'?undefined:d.unit.split(':')[0])

/**
 * The drafts on these shelves by id, each with what a save has to be compared with.
 * older: the drafts in the shared index by id, as {draft,path}.
 */
export async function readDrafts(shelves,older){
 const drafts=new Map()
 for(const [id,{draft,path}] of older)if(shelves.includes(shelfOf(draft)))drafts.set(id,{draft,older:path})
 for(const {value,updateTime} of shelves.length?await queryFirestoreDocuments('quarterDrafts','shelf',shelves):[]){
   const {period,scope,unit,rev,author,body}=value, draft={period,scope,unit,rev,author,body}
   const id=draftId(draft), before=drafts.get(id)
   // The one in the index is not the one this draft continued: an earlier version of the app was used after this one.
   // What was written last counts, under a number that no page has seen for another text.
   const overtaken=before&&before.older!==value.older
   drafts.set(id,{draft:overtaken?{...before.draft,rev:Math.max(before.draft.rev,rev)+1}:draft,older:before?.older,updateTime})
 }
 return drafts
}
/** stored: what readDrafts returned for this draft, if there was one. Fails when somebody saved it in the meantime. */
export const draftWrite=(draft,stored,by)=>({path:'quarterDrafts/'+draftId(draft),
 value:{...draft,shelf:shelfOf(draft),older:stored?.older??null,by,modifiedAt:new Date().toISOString()},
 currentDocument:stored?.updateTime?{updateTime:stored.updateTime}:{exists:false}})
