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
/** What administrators should hear about a quarter that was just stored, if anything. */
export function storageNotice(stored,previousBody=''){
 const bytes=Buffer.byteLength(stored.packed??stored.body), details={period:stored.id,bytes}
 if(bytes>packAbove)return {severity:'WARNING',event:'quarter.size',message:'Quarter document is approaching the 1 MiB limit',details}
 if(stored.packed&&Buffer.byteLength(previousBody)<=packAbove)return {severity:'NOTICE',event:'quarter.packed',message:'Quarter is stored compressed from now on. Do not roll back to a version without local/quarter-storage.mjs',details}
}
