import {workspaceRpc} from '../../core/supabase-session.js';
import {confirmBox,esc} from '../../core/utils.js';

const korea=v=>new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'short'});
export default function renderInquiries(view){
  const call=(p_action,p_ticket=null,p_before=null)=>workspaceRpc('mm_customer_inbox',{p_action,p_ticket,p_before},{timeoutMs:15000});
  let mode='open',version=0,last=null;
  view.innerHTML=`<div class="card card-pad"><div class="row-between"><h2>고객 문의함</h2>
    <div class="row"><button class="btn" data-mode="open">미처리</button><button class="btn" data-mode="closed">처리 완료</button>
    <button class="btn btn-ghost" data-refresh>새로고침</button></div></div>
    <p class="small muted">배송 안내 챗봇으로 접수된 문의입니다. 등록 번호로 회신한 뒤 처리 완료를 눌러 주세요. 처리 완료 후 90일이 지나면 자동 삭제됩니다.</p>
    <p role="status"></p><div data-list></div><button class="btn btn-ghost" data-more hidden>더 보기</button></div>`;
  const status=view.querySelector('[role=status]'),list=view.querySelector('[data-list]'),more=view.querySelector('[data-more]');
  function render(t){
    const card=document.createElement('article');
    card.className='card card-pad';
    card.innerHTML=`<div class="row-between"><strong>${esc(t.receipt)} · ${esc(t.brand)} · ${esc(t.label||'고객 조회 링크')}</strong>
      <span class="small muted">접수 ${esc(korea(t.createdAt))}</span></div>
      <p>${esc(t.name||'계정 확인 필요')} ${t.last4?'· 연락처 끝자리 '+esc(t.last4):''}
      ${t.vin?' · 차량 '+esc(t.vin):''} ${t.date?' · 운송일 '+esc(t.date):''}</p>
      <p data-message dir="auto"></p>
      ${t.closedAt?'<p class="small">처리 완료 '+esc(korea(t.closedAt))+'</p>':
        '<div class="row">'+(t.last4?'<button class="btn btn-ghost" data-callback>회신 번호 확인</button>':'')+
        '<button class="btn btn-primary" data-resolve>처리 완료</button></div>'}
      <p role="status"></p>`;
    const message=card.querySelector('[data-message]');
    message.textContent=t.message;
    message.style.whiteSpace='pre-wrap';message.style.overflowWrap='anywhere';
    card.onclick=async e=>{
      const b=e.target.closest('button');
      if(!b||b.disabled)return;
      const note=card.querySelector('[role=status]');
      b.disabled=true;
      try{
        if(b.hasAttribute('data-callback')){
          const {phone}=await call('callback',t.id);
          if(!/^010[0-9]{8}$/.test(phone))throw Error();
          const a=document.createElement('a');
          a.href='tel:'+phone;a.textContent=phone.replace(/^(010)(\d{4})(\d{4})$/,'$1-$2-$3');
          note.replaceChildren(a);
          setTimeout(()=>a.remove(),30000);
        }else if(await confirmBox('회신을 마치셨나요? 이 문의를 처리 완료로 이동합니다.',{title:t.receipt,ok:'처리 완료'})){
          await call('close',t.id);
          if(view.isConnected)await load();
        }
      }catch{note.textContent='처리 상태와 계정 권한을 확인한 뒤 새로고침해 주세요.';}
      finally{b.disabled=false;}
    };
    list.append(card);
  }
  async function load(append=false){
    const seq=++version;
    for(const b of view.querySelectorAll('[data-mode]')){
      const active=b.dataset.mode===mode;
      b.classList.toggle('btn-primary',active);b.setAttribute('aria-pressed',String(active));
    }
    more.hidden=true;status.textContent='고객 문의를 확인하고 있습니다…';
    if(!append){last=null;list.replaceChildren();}
    try{
      const data=await call(mode,null,last);
      if(seq!==version||!view.isConnected)return;
      data.items.forEach(render);
      last=data.items.at(-1)?.id??null;
      more.hidden=!data.more;
      status.textContent=list.children.length?'현재 '+list.children.length+'건 표시':'해당 문의가 없습니다.';
    }catch{
      if(seq!==version)return;
      list.replaceChildren();status.textContent='문의함에 연결할 수 없습니다. 접속 권한과 서버 상태를 확인해 주세요.';
    }
  }
  for(const b of view.querySelectorAll('[data-mode]'))b.onclick=()=>{mode=b.dataset.mode;load();};
  more.onclick=()=>load(true);
  view.querySelector('[data-refresh]').onclick=()=>load();
  load();
}
