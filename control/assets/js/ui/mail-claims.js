import {esc,openModal,confirmBox,toast} from '../core/utils.js';
import {workspaceRpc,workspaceProfile} from '../core/supabase-session.js';
import {canOpenPage} from '../core/workspace-access.js';
import {confirmSupabaseSaved,reloadSupabase} from '../core/supabase-cloud.js';
const request=p=>workspaceRpc('mm_claim_mail',{p});
export function mailInbox(button){
 const role=workspaceProfile()?.role;
 if(!['admin','dispatch','safety'].includes(role)||!['mail-flags','incidents','board','dispatch-reference'].every(id=>canOpenPage(role,id)))return;
 button.hidden=false;
 button.onclick=()=>openModal({title:'회사 메일 · 컴플레인 대조',size:'xl',
 sub:'파손·사고 등 관련 메일도 후보에 포함됩니다. 원문에서 실제 컴플레인과 담당 기사를 확인하세요.',
 body:'<p role="status">조회 중…</p><div class="table-wrap" data-claims></div>',
 onMount(el){
  const area=el.querySelector('[data-claims]'),msg=el.querySelector('[role=status]');
  request({op:'list'}).then(list=>{
   if(!el.isConnected)return;
   msg.textContent=list.length?'메일 '+list.length+'건 · 등록해도 관리자 귀책·증빙 확정 전에는 감점되지 않습니다.':'회사 메일의 컴플레인 후보가 없습니다.';
   area.innerHTML='<table class="table"><thead><tr><th>수신 시각</th><th>구분</th><th>차대번호</th><th>메일 기사명</th><th>대조</th></tr></thead><tbody>'+list.map((x,i)=>{
    const vins=x.vins?.length?x.vins:[''];
    return '<tr><td>'+esc(new Date(x.received).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}))+'</td><td>'+esc(x.brand)+'<br>'+(x.explicit?'컴플레인 후보':'파손·사고 확인')+'</td><td>'+vins.map(v=>esc(v||'원문 확인')+(x.done.includes(v)?' · 등록됨':'')).join('<br>')+'</td><td>'+esc(x.driver||'원문 확인')+'</td><td><button class="btn" data-match="'+i+'">배차 대조</button></td></tr>';
   }).join('')+'</tbody></table>';
   area.onclick=e=>{const btn=e.target.closest('[data-match]');if(btn)compare(list[Number(btn.dataset.match)]);};
  }).catch(e=>msg.textContent=e.message);
 }});
}
function compare(mail){
 let busy=false;
 const options=(mail.vins||[]).filter(v=>!mail.done.includes(v));
 openModal({title:'컴플레인 · 배차 대조',canDismiss:()=>!busy,
 sub:'메일에서 기사 이름과 차대번호를 확인하고 운송일이 여러 개면 해당 일자를 지정하세요.',
 body:`<div class="form-grid">
 <label>전체 차대번호 ${mail.vins?.length?'<select class="select" data-c="vin">'+(options.length===1?'':'<option value="">차량 선택</option>')+options.map(v=>'<option>'+esc(v)+'</option>').join('')+'</select>':'<input class="input" data-c="vin" maxlength="17">'}</label>
 <label>메일 기사명<input class="input" data-c="driver" value="${esc(mail.driver||'')}" ${mail.driver?'readonly':''} maxlength="50"></label>
 <label>운송일<input class="input" type="date" data-c="day"></label>
 <button class="btn" data-c="find">차대번호와 기사 대조</button></div>
 <p data-c="status" role="status"></p>
 <div data-c="record" hidden><strong data-c="match"></strong>
 <p><label>심각도 <select class="select" data-c="severity"><option value="">선택</option><option>상</option><option>중</option><option>하</option></select></label></p>
 <label>컴플레인 요약 · 연락처와 메일 원문 제외<textarea class="textarea" data-c="summary" maxlength="500"></textarea></label>
 <label><input type="checkbox" data-c="check"> 원문에서 실제 컴플레인과 차대번호·기사·운송일을 확인했습니다.</label>
 <p><button class="btn btn-primary" data-c="register">클레임 등록 · 감점 보류</button></p></div>`,
 onMount(el,close){
  const q=k=>el.querySelector('[data-c="'+k+'"]'),msg=q('status');
  let match,version=0;
  const input=()=>({flag:mail.id,version:mail.version,vin:q('vin').value.trim(),driver:q('driver').value.trim(),day:q('day').value});
  function invalidate(){
   version++;match=null;q('record').hidden=true;q('check').checked=false;msg.textContent='';
  }
  for(const k of ['vin','driver','day'])q(k).oninput=invalidate;
  async function find(){
   if(busy)return;
   invalidate();const current=version;
   if(!input().vin||!input().driver){msg.textContent='원문에서 전체 차대번호와 기사 실명을 확인하세요.';return;}
   msg.textContent='배차 대조 중…';
   try{
    const m=await request({...input(),op:'match'});
    if(current!==version)return;
    match=m;q('day').value=m.day;
    q('match').textContent=[m.day,m.vin,m.name,m.plate,m.customer,m.origin+' → '+m.dest].join(' · ');
    msg.textContent='배차 1건 일치 · 원문과 아래 운송 내역을 확인하세요.';q('record').hidden=false;
   }catch(e){if(current===version)msg.textContent=e.message;}
  }
  q('find').onclick=find;
  q('register').onclick=async()=>{
   if(busy||!match)return;
   const data={...input(),stamp:match.stamp,op:'register',description:q('summary').value.trim(),severity:q('severity').value,verified:q('check').checked};
   if(!data.verified||!data.severity||data.description.length<4){msg.textContent='심각도와 요약 4자 이상, 원문 확인이 필요합니다.';return;}
   if(!await confirmBox(q('match').textContent,{title:'클레임으로 등록하시겠습니까?',ok:'등록'}))return;
   busy=true;q('register').disabled=true;
   try{
    await confirmSupabaseSaved({timeoutMs:10000});
    const result=await request(data);
    if(!result?.registered)throw Error('등록 결과 확인 필요');
    busy=false;close();toast('클레임 등록 완료 · 평가 미확정','success');
    await reloadSupabase().catch(()=>toast('등록 완료 · 목록을 새로고침하세요.','warn'));
   }catch(e){busy=false;q('register').disabled=false;invalidate();msg.textContent=e.message;}
  };
  if(options.length===1&&mail.driver&&!mail.incomplete)find();
 }});
}
