import {initSupabaseSession,supabaseMode,supabaseAuthenticated,supabaseLogin,workspaceProfile,workspaceSession,workspaceAction,clearSupabaseSession} from './supabase-session.js';

export const sharedMode=supabaseMode;
export const sharedOnlineMode=supabaseMode;
export const sharedAuthenticated=supabaseAuthenticated;
export function sharedSession(){
 const profile=workspaceProfile();
 return profile?{username:profile.name,role:profile.role,expires:workspaceSession()?.expiresAt}:null;
}
export async function clearSharedSession(){
 if(supabaseMode())await clearSupabaseSession();
 sessionStorage.removeItem('mmtc.shared.session.v1');
}
export async function initSharedAccess(){
 const response=await fetch(new URL('../../../shared-access.json',import.meta.url),{cache:'no-store'});
 if(!response.ok)throw Error('로그인 연결 설정을 읽지 못했습니다.');
 const config=await response.json();
 const local=['localhost','127.0.0.1','[::1]',''].includes(location.hostname);
 if(local&&config.enabled===false&&config.provider!=='supabase')return false;
 if(config.enabled!==true||config.cloud!==true||config.provider!=='supabase')throw Error('운영 로그인 설정을 확인할 수 없습니다. 관리자에게 문의하세요.');
 sessionStorage.removeItem('mmtc.shared.session.v1');
 return initSupabaseSession(config);
}
export function sharedCall(action,payload={}){
 if(!supabaseMode())throw Error('직원 로그인 연결을 확인하세요.');
 return workspaceAction(action,payload);
}
export function sharedLogin(username,password){
 if(!supabaseMode())throw Error('직원 로그인 연결을 확인하세요.');
 return supabaseLogin(username,password);
}
export async function sharedChange(payload){await sharedCall('auth.change',payload);clearSharedSession();}
