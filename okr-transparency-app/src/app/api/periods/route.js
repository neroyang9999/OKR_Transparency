import {localRuntime} from "@/lib/local-runtime"
import {writeAppLog} from "@/lib/app-log"
import {logRefusal} from "@/lib/refusal-log"
import {workspaceEnabled,isSameSitePost,registeredAccount,workspaceReader} from "@/lib/quarter-access"
import {readAdminConfig,writeAdminConfig} from "@/lib/admin/config"
import {canManageAdmin,resolveRequestAccess} from "@/lib/admin/permissions"
import {allowedPeriodMoves} from "@/lib/period-stages"
export const runtime="nodejs"
const refuse=(error,status)=>Response.json({error},{status})
export async function GET(req){
 if(!workspaceEnabled()||localRuntime()&&req.headers.get("host")!=="127.0.0.1:"+process.env.OKR_LOCAL_PORT)return new Response(null,{status:404})
 if(!localRuntime()&&!await workspaceReader())return new Response(null,{status:403})
 const {readCalendar}=await import("@lab/store.mjs")
 return Response.json(await readCalendar(),{headers:{"Cache-Control":"private, no-store"}})
}
// The quarter before the workspace keeps its stage in the admin config. It only
// moves between final updates and the archive; reopening its plan is not offered.
async function settleOldQuarter(config,period,to,actor){
 const row=config.periods.find(p=>p.id===period)
 if(!["closing","locked"].includes(to)||!["closing","locked"].includes(row.status)||!allowedPeriodMoves(row,config.periods).some(m=>m.to===to)){
   const error="该季度当前不能进行此操作，请刷新后核对"
   await logRefusal({type:"phase",period},[error])
   return refuse(error,409)
 }
 await writeAdminConfig({...config,periods:config.periods.map(p=>p===row?{...p,status:to}:p)},actor)
 const {readCalendar}=await import("@lab/store.mjs")
 return Response.json(await readCalendar())
}
export async function POST(req){
 if(!workspaceEnabled()||!isSameSitePost(req))return new Response(null,{status:403})
 const config=await readAdminConfig()
 const local=localRuntime()
 const account=local?null:await registeredAccount(config)
 if(!(local?canManageAdmin(await resolveRequestAccess(req,config)):account?.role==="super_admin"))return refuse("请使用管理账号",403)
 const input=await req.json().catch(()=>null)
 if(!input||typeof input!=="object")return refuse("请求内容无效",400)
 const {period,rev,to,id,importQ1}=input
 const request={type:importQ1===true?"importQ1":to?"phase":"create",period:period??id}
 try{
   if(!local&&to&&config.periods.some(p=>p.id===period))return await settleOldQuarter(config,period,to,account.displayName)
   const {execute}=await import("@lab/store.mjs")
   const action=importQ1===true?{type:"importQ1"}:to?{type:"phase",to,rev}:{type:"create",id}
   const result=await execute(local?req.cookies.get("okr-local")?.value||"":"",{period,month:1,adminCommand:true,actor:"管理视角",...action},account?.email)
   return Response.json(result.state.calendar)
 }catch(e){
   if(["WorkflowError","AdminConfigConflictError"].includes(e.name)){
     await logRefusal(request,[e.message],e.name==="AdminConfigConflictError"?"stale":e.code)
     return refuse(e.message,409)
   }
   // Anything else is a fault of the service, not of what was asked. Log it so that it raises an alert.
   await writeAppLog({level:"error",scope:"workspace",event:"workspace.failed",message:e.message,details:request})
   return refuse(local?e.message:"保存失败，请重试",500)
 }
}
