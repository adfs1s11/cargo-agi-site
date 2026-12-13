const roles={dispatch:'배차',settlement:'정산',finance:'재무',safety:'안전',executive:'경영진'};
export function parseStaffRoster(text){
 const rows=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(line=>{
   const parts=line.split(/\s*[/\t]\s*/);
   const [name,label,address]=parts,email=address?.trim().toLowerCase();
   const role=Object.keys(roles).find(key=>roles[key]===label||key===label);
   if(parts.length!==3||!name||name.length>100||!role||!email||email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)||email.split('@').length!==2||/\.invalid$/i.test(email))
     throw Error('이름, 권한, 실제 수신 이메일을 확인하세요. '+line);
   return {name,role,email};
 });
 if(!rows.length||rows.length>10)throw Error('한 번에 1~10명까지 초대할 수 있습니다.');
 if(new Set(rows.map(r=>r.email)).size!==rows.length)throw Error('명단에 중복 이메일이 있습니다.');
 return rows;
}
export function initNamedAccountForm({root,call,load,work}){
 root.innerHTML='<form id="named-account-form"><p>직원별 이메일로 초대 링크를 보냅니다. 각자 링크에서 비밀번호를 12자 이상으로 설정합니다.</p><label>이름 / 권한 / 이메일 (최대 10명)<textarea name="roster" class="input" rows="5" required placeholder="김직원 / 배차 / staff@example.com"></textarea></label><p>배차 · 정산 · 재무 · 안전 · 경영진 중 하나를 입력하세요. 엑셀 3열을 복사해도 됩니다. 관리자 초대는 개별 이메일 초대를 이용하세요.</p><button class="btn" type="button" data-preview>명단·권한 확인</button><div data-preview-result></div><button class="btn btn-primary" disabled>확인한 직원에게 초대 발송</button><div data-results role="status"></div></form>';
 const form=root.querySelector('form'),preview=root.querySelector('[data-preview-result]'),results=root.querySelector('[data-results]'),submit=root.querySelector('.btn-primary');
 let reviewed='';
 const invalidate=()=>{reviewed='';submit.disabled=true;preview.replaceChildren();results.replaceChildren();};
 form.elements.roster.oninput=invalidate;
 root.querySelector('[data-preview]').onclick=()=>{
   invalidate();
   try{
     const rows=parseStaffRoster(form.elements.roster.value);
     for(const row of rows){
       const line=document.createElement('p');
       line.textContent=[row.name,roles[row.role],row.email].join(' · ');preview.append(line);
     }
     reviewed=JSON.stringify(rows);submit.disabled=false;
   }catch(e){results.textContent=e.message;}
 };
 form.onsubmit=e=>{
   e.preventDefault();
   work(async()=>{
     const rows=parseStaffRoster(form.elements.roster.value);
     if(JSON.stringify(rows)!==reviewed)throw Error('명단과 권한을 다시 확인하세요.');
     if(!confirm(rows.length+'명의 이름과 권한, 이메일을 확인하셨나요? 각자에게 초대 메일을 보냅니다.'))return;
     reviewed='';submit.disabled=true;
     let sent=0;
     for(const row of rows){
       if(!root.isConnected)break;
       try{
         await call('/functions/v1/staff-invite',row);
         preview.children[sent].append(' · 발송 완료');sent++;
       }catch(error){
         results.textContent=sent+'명 발송 완료. '+row.email+'부터 중단했습니다. 초대 내역 확인 후 미발송자만 다시 입력하세요.';
         throw error;
       }
     }
     results.textContent=sent+'명 초대 발송 완료';
     await load();
   });
 };
 return ()=>{form.reset();invalidate();};
}
