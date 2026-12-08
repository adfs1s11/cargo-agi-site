import {state} from './data.js';
import {supabaseMode,workspaceProfile} from './supabase-session.js';
const prefix='mmtc.sheet.connection.v1:';
const storage=()=>supabaseMode()?sessionStorage:localStorage;
function key(){
 if(!supabaseMode())return prefix+'legacy';
 const profile=workspaceProfile();
 return profile?.role==='admin'&&profile.id?prefix+profile.id:null;
}
export function validSheetConnection(value){return /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(value?.url||'')&&String(value?.token||'').length>=32;}
export function loadSheetConnection(){
 const owner=key();if(!owner)return {};
 let saved={};try{saved=JSON.parse(storage().getItem(owner)||'{}')||{};}catch{}
 // Migrate only this administrator's previous browser credential after verifying the session copy.
 if(supabaseMode()){
  let previous;try{previous=localStorage.getItem(owner);}catch{return saved;}
  if(previous){
   if(!validSheetConnection(saved)){
    let candidate;try{candidate=JSON.parse(previous);}catch{}
    if(validSheetConnection(candidate)){rememberSheetConnection(candidate);saved=candidate;}
   }
   localStorage.removeItem(owner);
  }
  return saved;
 }
 const old=state.settings.google?.mainBoard||{};
 if(!validSheetConnection(saved)&&validSheetConnection(old)){saved={...old};rememberSheetConnection(saved);}
 return validSheetConnection(saved)?saved:{sourceUrl:saved.sourceUrl||'',auto:saved.auto};
}
export function rememberSheetConnection(value){
 const owner=key();if(!owner)throw Error('시트 연결은 관리자 로그인 후 사용할 수 있습니다.');
 const encoded=JSON.stringify(value);
 try{storage().setItem(owner,encoded);if(storage().getItem(owner)!==encoded)throw Error('저장 확인 실패');}
 catch{throw Error('이 브라우저에 연결 설정을 저장하지 못했습니다. 사이트 저장 공간 또는 저장 차단 설정을 확인하세요. 입력값은 화면에 유지됩니다.');}
}
export function forgetSheetConnection(){const owner=key();if(owner){storage().removeItem(owner);localStorage.removeItem(owner);}if(state.settings.google)delete state.settings.google.mainBoard;}
export async function recoverSheetConnection(){return loadSheetConnection();}
