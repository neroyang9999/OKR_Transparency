import {isFirestoreStorageEnabled} from "./storage/mode"
import {isIapAuthenticationRequired} from "./iap-auth"
import {localRuntime} from "./local-runtime"
import type {AdminConfig} from "./admin/config"

export function workspaceEnabled(){
 return localRuntime() || Boolean(process.env.K_SERVICE && process.env.NODE_ENV==="production" &&
   !process.env.OKR_INTEGRATION && isIapAuthenticationRequired() && isFirestoreStorageEnabled())
}
export async function registeredAccount(config?:AdminConfig){
 if(!workspaceEnabled()||localRuntime())return null
 const {getCurrentSessionUser}=await import("./admin/permissions")
 const user=await getCurrentSessionUser()
 if(!user?.email)return null
 const cfg=config??await (await import("./admin/config")).readAdminConfig()
 const matches=cfg.users.filter(u=>u.email.toLowerCase()===user.email.toLowerCase())
 return matches.length===1&&matches[0].enabled?matches[0]:null
}
/** Who is reading the workspace. A company colleague without an account sees the same live data, read-only. */
export async function workspaceReader(config?:AdminConfig){
 const account=await registeredAccount(config)
 if(account)return {email:account.email,viewer:false}
 if(!workspaceEnabled()||localRuntime())return null
 const {getCurrentSessionUser,getAccessForSessionUser}=await import("./admin/permissions")
 const cfg=config??await (await import("./admin/config")).readAdminConfig()
 const access=getAccessForSessionUser(cfg,await getCurrentSessionUser())
 return access?{email:access.email,viewer:true}:null
}
export function isSameSitePost(request:Request){
 const host=request.headers.get("host")
 if(localRuntime()&&host!=="127.0.0.1:"+process.env.OKR_LOCAL_PORT)return false
 return Boolean(host && request.headers.get("origin")===(localRuntime()?"http://":"https://")+host &&
    request.headers.get("content-type")?.split(";")[0].trim()==="application/json")
}
