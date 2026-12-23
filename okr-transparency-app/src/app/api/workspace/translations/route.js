import {localRuntime} from "@/lib/local-runtime"
import {workspaceEnabled,workspaceReader} from "@/lib/quarter-access"
import {NextResponse} from "next/server"
export const runtime="nodejs"
// The caller names a quarter, never a text: only what is already published there gets translated.
export async function GET(req){
 if(!workspaceEnabled())return new Response(null,{status:404})
 if(!localRuntime()&&!await workspaceReader())return new Response(null,{status:403})
 const period=req.nextUrl.searchParams.get("period")??"", lang=req.nextUrl.searchParams.get("lang")
 if(!/^20\d{2}-q[1-4]$/.test(period)||lang!=="zh"&&lang!=="en")return new Response(null,{status:400})
 try{
   const {translateQuarter}=await import("@lab/translations.mjs")
   return NextResponse.json(await translateQuarter(period,lang,{stored:req.nextUrl.searchParams.has("stored")}),{headers:{"Cache-Control":"private, no-store"}})
 }catch(error){
   if(error.name==="WorkflowError")return new Response(null,{status:404})
   console.warn(JSON.stringify({severity:"WARNING",event:"translations.failed",message:error.message}))
   return NextResponse.json({texts:{},pending:0,failed:true})
 }
}
