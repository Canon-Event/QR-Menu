import 'server-only'
import { NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase'
import { enforceRateLimit,ipRateRule } from '@/lib/rate-limit-server'

export const adminHeaders={'Cache-Control':'private, no-store',Vary:'Cookie','X-Robots-Tag':'noindex, nofollow'}
export const adminReply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:adminHeaders})
export class AdminError extends Error{constructor(message:string,public status=503){super(message)}}
export function adminIds(){return (process.env.SUPER_ADMIN_USER_IDS||'').split(',').map(id=>id.trim().toLowerCase()).filter(id=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))}
export async function getSuperAdmin(){
  const client=await createSupabaseServerClient()
  const {data:{user},error}=await client.auth.getUser()
  if(error||!user)return {error:adminReply({error:'Sign in to continue.'},401)}
  if(!adminIds().includes(user.id))return {error:adminReply({error:'Super-admin access is required.'},403)}
  return {user:{id:user.id,email:user.email||''}}
}
export async function requireSuperAdmin(request:Request,write=false){
  const auth=await getSuperAdmin();if(auth.error)return auth
  const limited=await enforceRateLimit([ipRateRule('platform-admin',request,write?60:300),{scope:write?'platform-admin:write':'platform-admin:read',subject:auth.user.id,limit:write?30:180,window:600}],undefined,adminHeaders)
  return limited?{error:limited}:auth
}
export async function adminRpc(name:string,args:Record<string,unknown>){
  const {data,error}=await supabaseAdmin().rpc(name,args)
  if(error)throw new AdminError(error.code==='40001'?'These settings were changed by another administrator. Reload before saving.':error.code==='22023'?'This action is not valid for the current record.':error.code==='23505'?'An operation is already pending. Refresh its status before retrying.':error.code==='P0002'?'The requested record was not found.':'Admin data is unavailable. Check the platform-admin migration and database connection.',['23505','40001'].includes(error.code)?409:error.code==='22023'?400:error.code==='P0002'?404:503)
  return data
}
export const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
