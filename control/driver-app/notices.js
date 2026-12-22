import {touchFields} from './touch-controls.js';
import {rpc} from './api.js';
import {NOTICE_CATEGORIES,noticeCategory,noticeList} from './notice-model.js';
import {loadDemoNotices,acknowledgeDemoNotice} from './notice-demo.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=v=>v?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric'}).format(new Date(v)):'';
export async function renderNoticeCenter(view,{data,demo=false,readOnly=false,onReload,startUnread=false,onPlans,onChange=()=>{},onTasks=()=>{}}){
 let scope='all',filters={category:'',brand:'',query:'',unread:false},selected=null,busy=false,loadError='',checkedAt='';
 function counts(){return {unread:data.notices.filter(n=>!n.read).length,required:data.notices.filter(n=>n.important&&!n.read).length};}
 function draw(){if(!view.isConnected)return;const count=counts();view.classList.add('notice-center');
  if(selected){detail(selected);return;}
  view.innerHTML=`<section class="nc-hero"><span class="nc-eyebrow">기사 공지함</span><h1>${count.required?'필독 공지 '+count.required+'건을 확인해 주세요':count.unread?'새 공지가 있습니다':'모두 확인했습니다'}</h1><div class="nc-stats">${[['all','전체',data.notices.length],['new','미확인',count.unread],['must','미확인 필독',count.required]].map(([key,label,num])=>`<button type="button" data-scope="${key}" aria-pressed="${scope===key}"><strong>${num}</strong><span>${label}</span></button>`).join('')}</div></section><section><div class="nc-toolbar"><h2>공지 찾아보기</h2><button class="secondary" id="nc-refresh">새로고침</button></div><p class="muted" role="status" id="nc-status">${esc(loadError||checkedAt)}</p><details ${filters.category||filters.query||filters.brand?'open':''}><summary>분류·브랜드·키워드 검색</summary><div class="nc-tabs" role="group" aria-label="공지 분류">${['전체',...NOTICE_CATEGORIES].map((c,i)=>`<button type="button" data-category="${i?esc(c):''}" aria-pressed="${filters.category===(i?c:'')}">${esc(c)} <span>${data.notices.filter(n=>!i||noticeCategory(n)===c).length}</span></button>`).join('')}</div><div class="nc-filters"><label>검색<input type="search" id="nc-search" placeholder="제목·내용·브랜드 검색" value="${esc(filters.query)}"></label><label>브랜드<select id="nc-brand"><option value="">모든 브랜드</option>${[...new Set(data.notices.map(n=>n.brand).filter(Boolean))].sort().map(b=>`<option ${b===filters.brand?'selected':''}>${esc(b)}</option>`).join('')}</select></label></div></details><div id="nc-list"></div></section>`;
  if(onPlans){const plans=document.createElement('button');plans.className='plans-shortcut secondary';plans.textContent='관리자 작성 계획서 보기';plans.onclick=onPlans;view.querySelector('.nc-hero').after(plans);}
  touchFields(view);
  view.querySelector('#nc-refresh').onclick=readOnly?onReload:()=>refresh();view.querySelectorAll('[data-category]').forEach(b=>b.onclick=()=>{filters.category=b.dataset.category;filters.brand='';draw();});
  view.querySelector('#nc-search').oninput=e=>{filters.query=e.target.value;list();};view.querySelector('#nc-brand').onchange=e=>{filters.brand=e.target.value;list();};view.querySelectorAll('[data-scope]').forEach(b=>b.onclick=()=>{scope=b.dataset.scope;filters.unread=scope!=='all';draw();});list();
 }
 function list(){const rows=noticeList(data.notices,filters).filter(n=>scope!=='must'||n.important),target=view.querySelector('#nc-list');target.innerHTML=`<p class="muted">${rows.length}건 · 미확인 필독 → 상단 고정 → 미확인 순</p>`+(rows.map(n=>`<article class="nc-card ${n.important&&!n.read?'nc-required':''}"><div class="nc-tags"><span>${esc(noticeCategory(n))}</span>${n.brand?`<span>${esc(n.brand)}</span>`:''}${n.pinned?'<span>상단 고정</span>':''}${n.important?'<span class="nc-important">필독</span>':''}<span class="${n.read?'nc-read':'nc-unread'}">${n.read?'확인 완료':'미확인'}</span></div><h3>${esc(n.title)}</h3><p>${esc(n.summary||n.body.slice(0,100))}</p><div class="nc-toolbar"><small>${date(n.updated_at)} · ${n.revision}차 개정</small><button data-open="${esc(n.id)}">내용 ${n.read?'다시 보기':'확인하기'} →</button></div></article>`).join('')||'<div class="nc-empty">조건에 맞는 공지가 없습니다.<br>검색어나 미확인 필터를 바꿔 보세요.</div>');target.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>{selected=data.notices.find(n=>n.id===b.dataset.open);draw();view.scrollIntoView({block:'start'});});}
 function detail(n){view.innerHTML=`<section><button id="nc-back" class="secondary">← 공지 목록</button><div class="nc-tags"><span>${esc(noticeCategory(n))}</span>${n.brand?`<span>${esc(n.brand)}</span>`:''}${n.important?'<span class="nc-important">필독</span>':''}</div><h1>${esc(n.title)}</h1><p class="muted">${date(n.updated_at)} · ${n.revision}차 개정 · ${n.expires_at?date(n.expires_at)+'까지 게시':'상시 게시'}</p>${n.summary?`<p class="nc-summary">${esc(n.summary)}</p>`:''}<div class="nc-body">${esc(n.body)}</div><button id="nc-tasks" class="secondary">이 공지의 입력 요청·처리 결과 확인</button><div class="nc-confirm">${n.read?'<p class="nc-read">이 버전의 내용을 확인했습니다.</p>':'<label class="check"><input id="nc-understood" type="checkbox">내용과 필요한 조치를 읽고 확인했습니다.</label><button id="nc-ack" disabled>확인했습니다</button>'}<p id="nc-result" role="status">${demo?'체험 화면 · 확인 기록은 회사에 전송되지 않습니다.':''}</p></div></section>`;
  view.querySelector('#nc-tasks').onclick=onTasks;view.querySelector('#nc-back').onclick=()=>{selected=null;draw();};if(readOnly){
   view.querySelectorAll('#nc-tasks,#nc-ack,#nc-understood').forEach(el=>el.disabled=true);
   view.querySelector('#nc-result').textContent=n.read?'기사 확인 완료':'기사 미확인 · 관리자 열람은 확인 처리되지 않습니다.';
   return;
  }
  const ack=view.querySelector('#nc-ack');if(!ack){
    const remaining=noticeList(data.notices,{unread:true});
    if(remaining.length){
     const next=document.createElement('button');next.id='nc-next';next.textContent='다음 미확인 공지 · '+remaining.length+'건 남음 →';
     next.onclick=()=>{selected=remaining[0];draw();view.scrollIntoView({block:'start'});};
     view.querySelector('.nc-confirm').append(next);
    }
    return;
  }view.querySelector('#nc-understood').onchange=e=>ack.disabled=!e.target.checked;
  ack.onclick=async()=>{if(busy)return;busy=true;ack.disabled=true;try{if(!demo)await rpc('tms_driver_ack',{p_notice:n.id,p_revision:n.revision});else acknowledgeDemoNotice(n.id,n.revision);n.read=true;onChange(data.notices);if(view.isConnected&&selected===n)detail(n);}catch(error){if(view.isConnected&&selected===n){view.querySelector('#nc-result').textContent=error.message+' 목록에서 새로고침한 뒤 최신 내용을 확인해 주세요.';ack.disabled=false;}}finally{busy=false;}};
 }
 async function refresh(){if(busy)return;busy=true;loadError='';const refreshButton=view.querySelector('#nc-refresh');if(refreshButton)refreshButton.disabled=true;try{if(!demo){const result=await rpc('tms_driver_notices');if(!view.isConnected)return;data.notices=result.notices;}else data.notices=loadDemoNotices();checkedAt=(demo?'체험 자료 · ':'최근 확인 ')+new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'}).format(new Date());onChange(data.notices);}catch(error){loadError='최신 공지 조회 실패 · '+error.message+' 아래 내용은 이전 조회 자료입니다.';}finally{
   busy=false;
   if(startUnread&&!selected&&!loadError)selected=noticeList(data.notices,{unread:true})[0]||null;
   draw();if(startUnread&&view.isConnected)view.scrollIntoView({block:'start'});startUnread=false;
  }}
 if(readOnly){
  if(startUnread)selected=noticeList(data.notices,{unread:true})[0]||null;
  draw();return;
 }
 view.textContent='공지 확인 중…';await refresh();
}

