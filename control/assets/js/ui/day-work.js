import {workspaceProfile,workspaceRpc} from '../core/supabase-session.js';
import {indexParties} from '../core/billing-names.js';
import {calculateSettlement} from '../core/settlement.js';
import {eligible} from './closing-overview.js';
import {esc,nf} from '../core/utils.js';

export const mayReadDayWork=()=>['admin','settlement'].includes(workspaceProfile()?.role);

export function dayWorkRows(source,date){
 const resolve=indexParties(source.parties);
 const rows=source.openRows.filter(r=>!r.deferred&&eligible(r,date,date));
 const quotes=new Map(calculateSettlement(rows,source.rates,source.edits,source.plans,source.products).map(x=>[x.orderId,x.sale]));
 return rows.map(r=>{
   const party=resolve(r.customer),missingParty=['미등록','연결 중복 확인','원본 표기 확인'].includes(party);
   const missingRate=quotes.get(r.id)?.issues.includes('기본단가 없음');
   return {...r,problem:[missingParty?'매출처 '+party:'',missingRate?'단가 없음':''].filter(Boolean).join(' · '),missingRate};
 });
}
export function showDayWork(host,date,filter=''){
 if(!mayReadDayWork())return;
 host.innerHTML='<section class="card card-pad"><h3>오늘 처리할 일</h3><p role="status"></p><div data-tasks></div></section>';
 const status=host.querySelector('[role=status]'),body=host.querySelector('[data-tasks]');
 const link=(path,params)=>'#/'+path+'?'+esc(new URLSearchParams(params).toString());
 async function load(){
   status.textContent=date+' 기준 · 조회 중…';body.replaceChildren();
   try{
     const source=await workspaceRpc('tms_day_work_inputs',{p_day:date});
     if(!host.isConnected)return;
     const rows=dayWorkRows(source,date),issues=rows.filter(r=>r.problem);
     const onlyRates=issues.length>0&&issues.every(r=>r.problem==='단가 없음');
     status.textContent=date+' 기준 · 미마감 '+nf(rows.length)+'건 중 '+(onlyRates?'기본단가 미등록 ':'매출처·단가 확인 ')+nf(issues.length)+'건';
     if(!filter){
       const expiry=workspaceProfile()?.role==='admin'?'<a class="btn" href="'+link('safety',{tab:'calendar',filter:'vehicle30',date})+'">30일 내 차량 만료 '+nf(source.due)+'대</a>':'';
       body.innerHTML='<div class="row">'+expiry+['open','issues'].map((key,i)=>'<a class="btn" href="'+link('sale-closing',{todo:key,date})+'">'+['매출 미마감','미마감 중 매출처·단가 확인'][i]+' '+nf(i?issues.length:rows.length)+'건</a>').join('')+'</div>';
       return;
     }
     const selected=filter==='issues'?issues:rows,groups=new Map();
     for(const r of selected){const name=r.customer||'거래처 미입력';if(!groups.has(name))groups.set(name,[]);groups.get(name).push(r);}
     body.innerHTML='<h4>'+ (filter==='issues'?'매출처·단가 미연결':'거래처별 매출 미마감')+' '+nf(selected.length)+'건</h4>'+[...groups].sort((a,b)=>b[1].length-a[1].length).map(([name,list])=>'<details><summary>'+esc(name)+' · '+nf(list.length)+'건</summary><table class="data"><thead><tr><th>차대번호</th><th>차종</th><th>구간</th><th>확인 항목</th></tr></thead><tbody>'+list.map(r=>'<tr><td>'+esc(r.vin)+'</td><td>'+esc(r.model)+'</td><td>'+esc([r.origin,r.destination].filter(Boolean).join(' → '))+'</td><td>'+esc(r.problem||'마감 대기')+(r.missingRate?' <a class="btn" href="'+link('sale-rates',{newRate:1,customer:r.customer||'',origin:r.origin||'',destination:r.destination||'',model:r.model||''})+'">단가 등록</a>':'')+'</td></tr>').join('')+'</tbody></table></details>').join('');
   }catch(e){if(!host.isConnected)return;status.textContent='처리할 일 조회 지연 · '+e.message;const b=document.createElement('button');b.className='btn';b.textContent='다시 조회';b.onclick=load;body.replaceChildren(b);}
 }
 void load();
}
