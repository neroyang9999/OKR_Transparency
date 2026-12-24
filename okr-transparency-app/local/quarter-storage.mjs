import {brotliCompressSync,brotliDecompressSync,constants} from 'node:zlib'

// A quarter is one document and Firestore refuses documents over 1 MiB, which would stop everyone's
// publishing and reporting. A quarter that comes close is stored compressed, at about a fifth of its size.
// Smaller ones stay as they are, so that earlier versions of the app can still read them after a rollback.
export const packAbove=900000

/** What is written for a quarter. The rest of the app only ever sees {id,rev,body}. */
export function packQuarter(quarter){
 if(Buffer.byteLength(quarter.body)<=packAbove)return quarter
 const {body,...rest}=quarter
 const packed=brotliCompressSync(body,{params:{[constants.BROTLI_PARAM_QUALITY]:5}}).toString('base64')
 // Brotli carries no checksum. The readable text is only given up once it is certain to come back.
 try{if(unpackQuarter({...rest,packed}).body===body)return {...rest,packed}}catch{}
 return quarter
}
export function unpackQuarter(quarter){
 if(!quarter?.packed)return quarter
 const {packed,...rest}=quarter
 return {...rest,body:brotliDecompressSync(Buffer.from(packed,'base64')).toString('utf8')}
}
/** A warning when a quarter comes close to the limit in spite of that, or because it could not be compressed. */
export function sizeWarning(stored){
 const bytes=Buffer.byteLength(stored.packed??stored.body)
 if(bytes>packAbove)return {severity:'WARNING',event:'quarter.size',message:'Quarter document is approaching the 1 MiB limit',details:{period:stored.id,bytes}}
}
const noted=new Map(), day=86400000
/**
 * Says that a quarter is too large to be stored as text. Every server repeats it daily while the quarter is in
 * use, because whoever wants to roll back relies on it and the log forgets after 30 days.
 */
export function packedNotice(quarter,now=Date.now()){
 if(now-(noted.get(quarter.id)??-day)<day||Buffer.byteLength(quarter.body)<=packAbove)return
 noted.set(quarter.id,now)
 return {severity:'NOTICE',event:'quarter.packed',message:'Quarter is stored compressed. Do not roll back to a version without local/quarter-storage.mjs',details:{period:quarter.id}}
}
