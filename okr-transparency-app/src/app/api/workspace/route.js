import {localRuntime} from "@/lib/local-runtime"
import {workspaceEnabled,isSameSitePost,registeredAccount} from "@/lib/quarter-access"
import {NextResponse} from "next/server"
export const runtime="nodejs"
export async function POST(req){
 if(!workspaceEnabled())return new Response(null,{status:404})
 if(!isSameSitePost(req))return new Response(null,{status:403})
 const local=localRuntime()
 const account=local?null:await registeredAccount()
 if(!local&&!account)return NextResponse.json({error:"当前账号没有使用权限"},{status:403})
 const input=await req.json().catch(()=>null)
 if(!input||typeof input.type!=="string")return new Response(null,{status:400})
 if(input.type==="importQ1")return new Response(null,{status:403})
 if(!local&&input.type==="login")return NextResponse.json({error:"Cannot switch accounts"},{status:403})
 try {
   const {execute}=await import("@lab/store.mjs")
   const token=local?(req.headers.get("x-test-session")||req.cookies.get("okr-local")?.value||""):""
   const packet=await execute(token,input,account?.email)
   const response=NextResponse.json(packet,{headers:{"Cache-Control":"private, no-store"}})
   if(local){
     if(packet.saved)response.headers.set("X-Quarter-Saved","1")
     response.cookies.set("okr-local",packet.token,{httpOnly:true,sameSite:"strict",path:"/"})
   }
   return response
 }catch(err){
   return NextResponse.json({error:local||err.name==="WorkflowError"?err.message:"操作失败，请刷新后重试"},{status:409})
 }
}
