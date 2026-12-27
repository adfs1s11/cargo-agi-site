import {workspaceRpc,workspaceProfile} from '../../core/supabase-session.js';
import {partnerLabel} from '../../core/dispatch-metrics.js';
import {esc,openModal,toast} from '../../core/utils.js';
const labels={sent:'회신 대기',review:'배차팀 확인',applied:'배차판 반영',withdrawn:'회수'};
const dateNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
const displayTime=value=>new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'short'});
const rpc=(name,args)=>workspaceRpc('mm_partner_'+name,args,{timeoutMs:18000});
export function choosePartner(rows,whenSent,current){
  const ids=rows.map(r=>r.id);
  const preview='<div class="scroll-x partner-order-check"><table class="data"><thead><tr><th>운송일</th><th>차대번호</th><th>도착지</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(r.date)+'</td><td class="mono">'+esc(r.vin||'확인 필요')+'</td><td>'+esc(r.destination)+'</td></tr>').join('')+'</tbody></table></div>';
  if(!ids.length)return toast('전달할 오더를 선택하세요.','warn');
  openModal({title:'협력사에 오더 전달',sub:'선택한 '+ids.length+'건',size:'wide',body:preview+'<label>운송 협력사 <select class="select" disabled></select></label><p role="status">업체 확인 중…</p>',
    foot:'<button class="btn" data-close>취소</button><button class="btn btn-primary" data-send disabled>선택 오더 전달</button>',
    async onMount(el,close){
      const select=el.querySelector('select'),send=el.querySelector('[data-send]'),msg=el.querySelector('[role=status]');
      try{const names=await rpc('companies',{});select.replaceChildren(new Option('업체 선택',''),...names.map(n=>new Option(partnerLabel(n),n)));
        select.disabled=false;msg.textContent='선택한 업체의 등록 담당자가 협력사 화면에서 조회할 수 있습니다.';
      }catch(e){msg.textContent=e.message;return;}
      select.onchange=()=>{send.disabled=!select.value;};
      send.onclick=async()=>{
        if(!select.value||!current())return toast('목록이 바뀌었습니다. 전달 대상을 다시 선택하세요.','warn');
        if(!confirm(select.value+'에 위 '+ids.length+'건을 전달할까요?'))return;
        if(!current())return;
        send.disabled=true;select.disabled=true;try{const n=await rpc('send',{p_partner:select.value,p_ids:ids});
        close();whenSent();toast(select.value+'에 '+n+'건을 전달했습니다.','success');
      }catch(e){msg.textContent=e.message;select.disabled=false;send.disabled=false;}};
    }});
}
export default function render(view){
  view.innerHTML='<section class="card card-pad"><div class="row-between"><h2>협력사 오더 관리</h2><div><a class="btn btn-primary" href="#/partner-accounts" data-manage hidden>협력사 계정 관리</a> <a class="btn" target="_blank" rel="noopener" data-portal>협력사 회신 화면</a></div></div><p>배차판에서 오더를 선택해 전달하세요. 회신한 기사와 차량이 명부와 일치하면 배차판에 반영됩니다.</p><form class="row" data-filter><label>운송일 <input class="input" type="date" required></label><label>처리 상태 <select class="select"><option value="">전체</option></select></label><button class="btn btn-primary">조회</button><a class="btn" data-board>배차판 열기</a></form><p role="status"></p><div data-list class="scroll-x"></div><button class="btn" data-more hidden>더 보기</button></section>';
  const get=q=>view.querySelector(q),date=get('input'),filter=get('[data-filter] select'),more=get('[data-more]'),msg=get('[role=status]');
  get('[data-manage]').hidden=workspaceProfile()?.role!=='admin';
  get('[data-portal]').href=new URL('partner/',new URL('./',document.baseURI)).href;
  date.value=dateNow();Object.entries(labels).forEach(([key,label])=>filter.add(new Option(label,key)));
  let items=[],cursor=null,seq=0,day='';
  function paint(){
    const rows=items.filter(r=>!filter.value||r.stage===filter.value);
    get('[data-list]').innerHTML=rows.length?'<table class="data"><thead><tr><th>협력사</th><th>운송 오더</th><th>기사 · 차량</th><th>도착예정</th><th>처리 상태</th><th>작업</th></tr></thead><tbody>'+rows.map(r=>{
      const query=new URLSearchParams({view:'manage',from:r.day,date:r.day,q:r.brief.vin||r.brief.destination||''});
      const alerts=(r.alerts||[]).map(a=>esc(a.source)+' · '+(a.result==='mismatch'?'출고 정보 불일치':'미출고')).join('<br>');
      return '<tr><td>'+esc(r.partner)+'</td><td>'+esc([r.brief.model,r.brief.vin].filter(Boolean).join(' · '))+'<br>'+esc([r.brief.origin,r.brief.destination].join(' → '))+'</td><td>'+esc(r.reply?[r.reply.name,r.reply.plate].join(' · '):'—')+'</td><td>'+esc(r.reply?displayTime(r.reply.eta):'—')+'</td><td><strong>'+esc(labels[r.stage])+'</strong><br>'+esc(r.reason||'')+(alerts?'<br>'+alerts:'')+'</td><td>'+(r.stage==='review'?'<button class="btn btn-sm btn-primary" data-again="'+esc(r.id)+'">재회신 요청</button> ':'')+'<a class="btn btn-sm" href="#/board?'+esc(query.toString())+'">배차 확인</a> '+(['sent','review'].includes(r.stage)?'<button class="btn btn-sm" data-recall="'+esc(r.id)+'">전달 회수</button>':'')+'</td></tr>';}).join('')+'</tbody></table>':'<p>현재 불러온 오더 중 해당 상태의 건이 없습니다.</p>';
  }
  async function load(append=false){
    const cur=++seq;if(!append){day=date.value;items=[];cursor=null;paint();}
    get('[data-board]').href='#/board?'+new URLSearchParams({view:'manage',from:day,date:day});
    more.hidden=true;msg.textContent='확인 중…';
    try{const data=await rpc('inbox',{p_day:day,p_external:false,p_after:cursor});
      if(cur!==seq||!view.isConnected)return;
      items.push(...data.items);cursor=data.items.at(-1)?.id;more.hidden=data.items.length!==100;paint();msg.textContent=day+' · '+items.length+'건 조회';
    }catch(e){if(cur===seq){msg.textContent=e.message;more.hidden=!append;}}
  }
  get('[data-list]').onclick=async e=>{const again=e.target.closest('[data-again]');
    if(again){if(!confirm('기사 명부와 배차를 확인하셨나요? 기존 회신은 이력으로 보관하고 최신 오더로 재회신을 요청합니다.'))return;
      again.disabled=true;try{await rpc('request_again',{p_id:again.dataset.again});await load();}catch(err){msg.textContent=err.message;again.disabled=false;}return;}
    const button=e.target.closest('[data-recall]');if(!button||!confirm('오더 전달을 회수할까요? 담당자는 더 이상 이 오더에 회신할 수 없습니다.'))return;
    button.disabled=true;try{await rpc('withdraw',{p_id:button.dataset.recall});await load();}catch(err){msg.textContent=err.message;button.disabled=false;}};
  get('form').onsubmit=e=>{e.preventDefault();load();};filter.onchange=paint;more.onclick=()=>load(true);load();
}
