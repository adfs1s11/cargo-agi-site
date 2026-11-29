import {workspaceRpc} from '../core/supabase-session.js';
import {confirmedSheets} from '../core/confirmed-finance.js';
import {exportXlsx} from '../core/utils.js';

export function bindConfirmedExport(button,status,month) {
 button.onclick=async()=>{
  button.disabled=true;
  status.textContent='마감 원장에서 금액과 수신처를 확인하고 있습니다.';
  try{
   const lines=await workspaceRpc('tms_confirmed_finance',{p_month:month+'-01'});
   if(!button.isConnected)return;
   const sheets=confirmedSheets(lines);
   if(!lines.length){status.textContent=month+' 운송분의 건별 확정 마감이 0건입니다.';return;}
   exportXlsx(sheets,'M&M_건별마감확정_'+month+'.xlsx');
   status.textContent=lines.length+'건 · 수신처 확인 필요 '+(sheets['수신처 확인 필요'].length-1)+'건';
  }catch(e){status.textContent='확정 엑셀을 만들 수 없습니다. '+e.message;}
  finally{button.disabled=false;}
 };
}
