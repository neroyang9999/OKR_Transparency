import {localRuntime} from "@/lib/local-runtime"
import {workspaceEnabled,isSameSitePost,registeredAccount} from "@/lib/quarter-access"
import {readAdminConfig} from "@/lib/admin/config"
import {canManageAdmin,resolveRequestAccess} from "@/lib/admin/permissions"
export const runtime="nodejs"
export async function GET(req){
 if(!workspaceEnabled()||localRuntime()&&req.headers.get("host")!=="127.0.0.1:"+process.env.OKR_LOCAL_PORT)return new Response(null,{status:404})
 if(!localRuntime()&&!await registeredAccount())return new Response(null,{status:403})
 const {readCalendar}=await import("@lab/store.mjs")
 return Response.json(await readCalendar(),{headers:{"Cache-Control":"private, no-store"}})
}
export async function POST(req){
 if(!workspaceEnabled()||!isSameSitePost(req))return new Response(null,{status:403})
 const config=await readAdminConfig()
 const local=localRuntime()
 const account=local?null:await registeredAccount(config)
 if(!(local?canManageAdmin(await resolveRequestAccess(req,config)):account?.role==="super_admin"))return Response.json({error:"请使用管理账号"},{status:403})
 try{
   const {execute}=await import("@lab/store.mjs")
   const {period,rev,to,id,importQ1}=await req.json()
   const action=importQ1===true?{type:"importQ1"}:to?{type:"phase",to,rev}:{type:"create",id}
   const result=await execute(local?req.cookies.get("okr-local")?.value||"":"",{period,month:1,adminCommand:true,actor:"管理视角",...action},account?.email)
   return Response.json(result.state.calendar)
 }catch(e){return Response.json({error:local||e.name==="WorkflowError"?e.message:"保存失败，请重试"},{status:409})}
}
