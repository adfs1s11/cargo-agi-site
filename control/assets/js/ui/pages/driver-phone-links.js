import {readWorkspace} from '../../core/workspace-transfer.js';
import {state} from '../../core/data.js';
import {workspaceRpc,issueDriverAccount} from '../../core/supabase-session.js';
import {phoneId} from '../../core/driver-account-preview.js';
import {esc,openModal} from '../../core/utils.js';

export function phoneLinkPreview(drivers,accounts){
 const owners=new Map();
 function register(value,id){
   const number=phoneId(value);
   if(!number)return;
   if(!owners.has(number))owners.set(number,new Set());
   owners.get(number).add(id);
 }
 for(const d of drivers)register(d.phone,d.id);
 for(const a of accounts){
   register(a.phone,a.driver_id);
   if(/^driver_010\d{8}$/.test(a.username))register(a.username.slice(7),a.driver_id);
 }
 const byId=new Map(drivers.map(d=>[d.id,d]));
 return accounts.map(a=>{
   const d=byId.get(a.driver_id),phone=phoneId(d?.phone);
   let status='ready',reason='명부 번호와 일치하는 기존 기사 계정';
   if(!d||d.status!=='active'||!a.active)reason='기사 또는 계정 이용 상태 확인';
   else if(a.auth_mode!=='password'||!/^driver_[a-z0-9_]+$/.test(a.username)||!Number.isSafeInteger(a.revision)||a.revision<1)reason='계정 유형·상태 확인';
   else if(!/^010\d{8}$/.test(phone))reason='기사 명부의 휴대폰 번호 확인';
   else if(owners.get(phone)?.size!==1)reason='다른 기사와 번호 중복';
   else if((a.phone&&phoneId(a.phone)!==phone)||(/^driver_010\d{8}$/.test(a.username)&&a.username!=='driver_'+phone))reason='기존 번호와 달라 개별 확인 필요';
   else if(a.username==='driver_'+phone){status='linked';reason='연결 완료';}
   else return {driverId:a.driver_id,name:d.name,phone,revision:a.revision,status,reason};
   return {driverId:a.driver_id,name:d?.name||a.driver_id,phone,revision:a.revision,status:status==='linked'?status:'review',reason};
 });
}

export function openPhoneLinks(records,reload){
 const preview=phoneLinkPreview(state.drivers,records.access),ready=preview.filter(r=>r.status==='ready');
 const review=preview.filter(r=>r.status==='review');
 const list=rows=>rows.map(r=>`<tr><td>${esc(r.name)}</td><td>${r.phone?'끝자리 '+esc(r.phone.slice(-4)):'미등록'}</td><td>${esc(r.reason)}</td></tr>`).join('');
 const table=rows=>`<table class="table"><thead><tr><th>기사</th><th>휴대폰</th><th>판정</th></tr></thead><tbody>${list(rows)}</tbody></table>`;
 let running=false;
 openModal({title:'기존 계정 자동 연결',size:'wide',canDismiss:()=>!running,body:`<p>등록된 기사와 휴대폰 번호가 한 명으로 확인된 계정을 연결합니다. 연결 후 기사는 본인 번호와 기존 비밀번호로 로그인합니다.</p><p><strong>연결 대상 ${ready.length}명</strong> · 이미 연결 ${preview.length-ready.length-review.length}명 · 개별 확인 ${review.length}명</p>${ready.length?table(ready):''}${review.length?`<details><summary>개별 확인 사유 보기 (${review.length}명)</summary>${table(review)}</details>`:''}<p role="status" id="phone-link-status"></p><ul id="phone-link-errors"></ul>`,foot:`<button class="btn" data-close>닫기</button><button class="btn btn-primary" id="phone-link-run" ${ready.length?'':'disabled'}>대상 ${ready.length}명 연결</button>`,onMount(el){
   const button=el.querySelector('#phone-link-run'),message=el.querySelector('#phone-link-status');
   button.onclick=async()=>{
     if(running)return;
     running=true;button.disabled=true;
     let done=0,skipped=0,failed=0;
     try{
       message.textContent='최신 계정 정보를 대조하고 있습니다…';
       const [latest,roster]=await Promise.all([
         workspaceRpc('tms_driver_admin',{p_action:'list',p_payload:{}}),
         readWorkspace({manifest:()=>workspaceRpc('tms_workspace_manifest'),page:args=>workspaceRpc('tms_workspace_page_fast',args)},{stores:['drivers']})
       ]);
       if(!Array.isArray(roster.records.drivers))throw Error('기사 명부를 다시 조회해 주세요.');
       const fresh=new Map(phoneLinkPreview(roster.records.drivers,latest.access).map(r=>[r.driverId,r]));
       for(const [index,entry] of ready.entries()){
         if(!el.isConnected)break;
         const current=fresh.get(entry.driverId);
         if(current?.status!=='ready'||current.phone!==entry.phone||current.revision!==entry.revision){skipped++;continue;}
         message.textContent=`${index+1} / ${ready.length}명 처리 중`;
         try{await issueDriverAccount({action:'phone',driverId:entry.driverId,phone:entry.phone,revision:entry.revision});done++;}
         catch(e){failed++;const item=document.createElement('li');item.textContent=entry.name+' · '+e.message;el.querySelector('#phone-link-errors').appendChild(item);}
       }
       message.textContent=`연결 완료 ${done}명 · 상태 변경으로 건너뜀 ${skipped}명 · 확인 필요 ${failed}명`;
       await reload();
     }catch(e){message.textContent='계정 조회 실패 · '+e.message;button.disabled=false;}
     finally{running=false;}
   };
 }});
}
