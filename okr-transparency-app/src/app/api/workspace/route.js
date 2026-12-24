import {localRuntime} from "@/lib/local-runtime"
import {workspaceEnabled,isSameSitePost,workspaceReader} from "@/lib/quarter-access"
import {writeAppLog} from "@/lib/app-log"
import {logRefusal} from "@/lib/refusal-log"
import {NextResponse} from "next/server"
export const runtime="nodejs"
export async function POST(req){
 if(!workspaceEnabled())return new Response(null,{status:404})
 if(!isSameSitePost(req))return new Response(null,{status:403})
 const local=localRuntime()
 const reader=local?null:await workspaceReader()
 const input=await req.json().catch(()=>null)
 if(!local&&!reader){
   // A page left open keeps asking for news. That is nobody trying to save.
   if(input?.type!=="poll")await logRefusal({type:input?.type,period:input?.period},["当前账号没有使用权限"])
   return NextResponse.json({error:"当前账号没有使用权限"},{status:403})
 }
 if(!input||typeof input.type!=="string")return new Response(null,{status:400})
 if(input.type==="importQ1")return new Response(null,{status:403})
 if(!local&&input.type==="login")return NextResponse.json({error:"Cannot switch accounts"},{status:403})
 try {
   const {execute}=await import("@lab/store.mjs")
   const token=local?(req.headers.get("x-test-session")||req.cookies.get("okr-local")?.value||""):""
   const packet=await execute(token,input,reader?.email,reader?.viewer)
   // Monthly results are judged one by one, so a refused one comes with an answer that is otherwise fine.
   const refused=Object.values(packet.result?.errors||{})
   if(refused.length)await logRefusal(input,refused)
   const response=NextResponse.json(packet,{headers:{"Cache-Control":"private, no-store"}})
   if(local){
     if(packet.saved)response.headers.set("X-Quarter-Saved","1")
     response.cookies.set("okr-local",packet.token,{httpOnly:true,sameSite:"strict",path:"/"})
   }
   return response
 }catch(err){
   if(err.name==="WorkflowError"){
     if(input.type!=="poll")await logRefusal(input,[err.message],err.code)
     return NextResponse.json({error:err.message,code:err.code},{status:409})
   }
   await writeAppLog({level:"error",scope:"workspace",event:"workspace.failed",message:err.message,details:{type:input.type,period:input.period}})
   return NextResponse.json({error:local?err.message:"操作失败，请刷新后重试"},{status:500})
 }
}
