import {workspaceRpc,workspaceProfile,workspaceSession,supabaseMode} from './supabase-session.js';
import {getAll} from './db.js';
export function closingFlags(closings,from,to){const map=new Map();for(const c of closings){if(c.status!=='closed'||!['','sale','purchase'].includes(c.side||''))continue;for(const e of c.entries||[]){if(!e.orderId||e.date<from||e.date>to)continue;const flags=map.get(e.orderId)||{sale:false,purchase:false};if(!c.side||c.side==='sale')flags.sale=true;if(!c.side||c.side==='purchase')flags.purchase=true;map.set(e.orderId,flags);}}return map;}
export async function loadClosingStatus(from,to){
 if(!from||!to)return new Map();if(!supabaseMode())return closingFlags(await getAll('closings'),from,to);
 const profile=workspaceProfile(),nonce=workspaceSession()?.nonce;if(!['admin','dispatch','settlement'].includes(profile?.role)||!nonce)throw Error('마감 상태 조회 권한을 확인하세요.');
 const result=new Map();let after='',revision=null;
 do{
  const page=await workspaceRpc('tms_dispatch_closing_status',{p_from:from,p_to:to,p_after:after,p_limit:2000,p_revision:revision},{timeoutMs:12000});
  if(!Number.isSafeInteger(page.revision)||(revision!==null&&page.revision!==revision)||!Array.isArray(page.rows))throw Error('마감 조회 기준이 변경되었습니다. 다시 조회하세요.');
  revision=page.revision;
  for(const row of page.rows)result.set(row.orderId,{sale:row.sale===true,purchase:row.purchase===true});
  if(page.next&&page.next<=after)throw Error('마감 상태 조회 순서 오류');
  after=page.next;
 }while(after);
 let cursor='';
 do{const rows=await workspaceRpc('tms_billing_flags',{p_from:from,p_to:to,p_after:cursor},{timeoutMs:12000});if(!Array.isArray(rows))throw Error('기간 마감 조회 실패');
 for(const r of rows){const old=result.get(r.id);result.set(r.id,{sale:!!(old?.sale||r.sale),purchase:!!(old?.purchase||r.purchase)});}
 const next=rows.length===2000?rows.at(-1).id:'';if(next&&next===cursor)throw Error('기간 마감 페이지 오류');cursor=next;
 }while(cursor);
 if(workspaceSession()?.nonce!==nonce||workspaceProfile()?.id!==profile.id)throw Error('자료가 변경됐습니다. 다시 조회하세요.');return result;
}
