import {createHash} from "node:crypto"
import {describe,it,expect} from "vitest"
import {approvedOwner} from "./december-grants"
import type {AdminConfig} from "../admin/config"
import type {Q4Plan} from "../../app/engineering/model"

describe("December engineering sign-off",()=>{
 const email="one@example.org"
 const user={email,source:"iap" as const,role:"user" as const,displayName:"Test",ownerAliases:[],teams:[]}
 const account=createHash('sha256').update(email).digest('hex')
 const allow={period:"2026-q4",month:12,grants:[{account,ids:["a"]}]}
 const item=(id:string,owner:string)=>({id,owner,title:id,short:id,goal:id,original:id})
 const plan:Q4Plan={groups:[{id:"group",cn:"group",en:"group",rows:[item("a","A"),item("b","B"),item("c","A")]}],changes:{c:{kind:"移交",note:"handoff"}},entries:{},references:{},reports:{},actuals:{}}
 const config={users:[{email,enabled:true}]} as AdminConfig
 it("requires an approved IAP identity, exact scope and an active account",()=>{
  expect(approvedOwner(user,config,plan,allow)).toBe("A")
  expect(approvedOwner({...user,source:"google"},config,plan,allow)).toBe("")
  expect(approvedOwner({...user,source:"admin-token"},config,plan,allow)).toBe("")
  expect(approvedOwner({...user,email:"another@example.org"},config,plan,allow)).toBe("")
  expect(approvedOwner(user,{users:[{email,enabled:false}]} as AdminConfig,plan,allow)).toBe("")
  expect(approvedOwner(user,config,plan,{...allow,month:11})).toBe("")
  expect(approvedOwner(user,config,plan,{...allow,grants:[{account,ids:["a","b"]}]})).toBe("")
  expect(approvedOwner(user,config,plan,{...allow,grants:[{account,ids:["c"]}]})).toBe("")
  expect(approvedOwner(user,config,plan,{...allow,grants:[...allow.grants,{account:"other",ids:["a"]}]})).toBe("")
 })
 it("rejects unlisted and suspended accounts",()=>{
  const scoped={...allow,grants:[{account,ids:["a"]}]}
  expect(approvedOwner(user,{...config,users:[]},plan,allow)).toBe("")
  expect(approvedOwner(user,{...config,users:[]},plan,scoped)).toBe("")
  expect(approvedOwner(user,{users:[{email,enabled:false}]} as AdminConfig,plan,scoped)).toBe("")
 })
})
