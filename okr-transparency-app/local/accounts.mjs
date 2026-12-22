import {createHash} from "node:crypto"
import {directEngineering,isSoftware} from "./team-structure.mjs"

export function personKey(email){
 return createHash("sha256").update(email.trim().toLowerCase()).digest("hex")
}

// An immutable display key is assigned once, so a rename or reused name cannot
// give someone a previous owner's plans. Only the server reads this index.
export function bindAccounts(config,stored={}){
 const bindings={...stored}
 const used=new Set([...Object.values(bindings),"管理视角","工程负责人（模拟）"])
 const directory=new Map()
 for(const u of config.users){
   const id=personKey(u.email)
   if(!bindings[id]){
     if(!u.enabled)continue
     const label=u.displayName.trim()||u.email.split("@")[0]
     let name=label
     if(used.has(name))name=label+" · "+id.slice(0,8)
     if(used.has(name))throw Error("Duplicate account key")
     bindings[id]=name;used.add(name)
   }
   directory.set(bindings[id],u)
 }
 return {bindings,directory}
}

export function initialRoster(config,bindings,owner,period){
 const flat=directEngineering(period)
 const teams=config.teams.filter(t=>t.enabled&&(!flat||!isSoftware(t.name)))
 const people=config.users.filter(u=>u.enabled)
 const person=u=>bindings[personKey(u.email)]
 const key=name=>"team-"+createHash("sha256").update(name).digest("hex").slice(0,20)
 const startTeams=[{id:"eng",name:"Engineering",lead:owner,parent:"",members:[]}]
 for(const t of teams){
   const candidates=people.filter(u=>t.ownerEmail?u.email===t.ownerEmail:u.leaderTeams?.includes(t.name) ||
     u.role==="team_leader"&&!u.leaderTeams?.length&&u.teams.includes(t.name) ||
     u.role==="super_admin"&&[u.displayName,...u.ownerAliases].includes(t.owner))
   if(candidates.length!==1)throw Object.assign(Error("请先在组织与权限中为 "+t.name+" 核对唯一的团队负责人"),{name:"WorkflowError"})
   const lead=person(candidates[0])
   const members=people.filter(u=>u.teams.includes(t.name)).map(person).filter(n=>n!==lead)
   startTeams.push({id:flat&&t.id?t.id:key(t.name),name:t.name,lead,members,parent:!flat&&t.parentTeam?key(t.parentTeam):"eng",color:t.color})
 }
 return {startTeams,people:people.map(person),orgRevision:config.revision,names:{},reports:[],events:[]}
}
