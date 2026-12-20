import { describe, expect, it } from "vitest"
import { teamTargets, resolveAlignment, validTarget } from "../../local/alignment.mjs"
import { project } from "../../local/model.mjs"

const o={kind:'o',id:'O1'},kr={kind:'kr',id:'k1'}
const shared={id:'k1',team:'ap',objectiveId:'O1',group:'Rollout',title:'Deliver',supports:[],editors:[]}
describe("Personal objective alignment",()=>{
 it("keeps the team objective distinct from its individual results",()=>{
   const groups=teamTargets([shared,{...shared,id:'k2'},{...shared,id:'foreign',team:'eu'},
     {...shared,id:'private',personal:true},{...shared,id:'old',terminated:true}],'ap')
   expect(groups.map(g=>g.rows.map(r=>r.id))).toEqual([['k1','k2']])
   expect(validTarget(o,groups)).toBe(true)
   expect(validTarget(kr,groups)).toBe(true)
   for(const id of ['foreign','private','old','O1'])expect(validTarget({kind:'kr',id},groups)).toBe(false)
   expect(resolveAlignment({supports:[]},o)).toMatchObject({inherited:true,alignedObjectiveId:'O1',supports:[]})
 })
 it("keeps old explicit links until changed",()=>{
   expect(resolveAlignment({supports:['k1','k2']},o)).toMatchObject({inherited:false,supports:['k1','k2']})
 })
 it("follows the effective month and preserves both custom and independent rows",()=>{
   const personal={personal:true,objectiveId:'me',team:'ap',supports:[],mode:'person',owner:'me',title:'Verify',editors:[]}
   const db={stage:'active',startTeams:[{id:'eng',lead:'a'},{id:'ap',lead:'b',parent:'eng'}],reports:[],events:[
     {month:1,changes:[shared,{...personal,id:'p1'},{...personal,id:'p2',overrideTarget:o},{...personal,id:'p3',overrideTarget:{kind:'none'}}],objectiveLinks:[{objectiveId:'me',target:o}]},
     {month:2,changes:[{...personal,id:'p4'}],objectiveLinks:[{objectiveId:'me',target:kr}]},
     {month:3,changes:[{id:'p2',overrideTarget:null}]}
   ]}
   expect(project(db,1).personalRows.map(g=>g.alignedObjectiveId)).toEqual(['O1','O1',null])
   expect(project(db,2).personalRows.map(g=>g.supports)).toEqual([['k1'],[],[],['k1']])
   expect(project(db,3).personalRows.map(g=>g.supports)).toEqual([['k1'],['k1'],[],['k1']])
   expect(db.events[0].changes[1]).toMatchObject({supports:[]})
 })
})