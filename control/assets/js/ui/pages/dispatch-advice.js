import {noticeLabel,noticeOptions} from './notice-choices.js';
import {workspaceProfile,workspaceRpc} from '../../core/supabase-session.js';
import {esc,openModal} from '../../core/utils.js';

const kinds={route:'거점·브랜드',order:'개별 배차',general:'전체 기사'};
const periods={once:'한 번',daily:'매일',weekly:'7일마다',monthly:'매월'};
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
const call=(action,data={})=>workspaceRpc('mm_dispatch_advice_admin',{p_action:action,p_data:data});


export default function dispatchAdvice(view){
 const admin=workspaceProfile()?.role==='admin';
 const params=new URLSearchParams(location.hash.split('?')[1]);
 const order=params.get('order'),day=params.get('day');
 view.innerHTML='<section class="card card-pad"><h2>거점·브랜드 관리</h2><p>거점명은 배차판과 같은 표기를 사용하세요. 출발지·도착지·브랜드를 함께 입력하면 모두 일치하는 배차에 표시합니다.</p><div class="toolbar"><button class="btn btn-primary" data-new>거점 안내 등록</button><button class="btn" data-example>벤츠 포항 예시 불러오기</button>'+(admin?'<button class="btn" data-general>수시·정기 공지 작성</button>':'')+(order&&day?'<button class="btn btn-primary" data-order>이 배차의 지정 시각·안내 등록</button>':'')+'</div><p data-status role="status"></p><div data-list></div></section>';
 const status=view.querySelector('[data-status]'),list=view.querySelector('[data-list]');
 const newOrder={kind:'order',order,day,start:day,end:day,origin:params.get('origin')||'',destination:params.get('destination')||'',title:'지정 운송 일정'};
 let places,existingOrder;
 const orderButton=view.querySelector('[data-order]');if(orderButton)orderButton.disabled=true;
 function edit(record,defaults={}){
  const d=record?.settings||{kind:'route',start:today(),period:'once',...defaults};
  const input=(name,label,type='text',value=d[name]||'')=>'<label class="field">'+label+'<input class="input" name="'+name+'" type="'+type+'" '+(['origin','destination'].includes(name)?'list="advice-place-names"':name==='brand'?'list="advice-brand-names"':'')+' maxlength="120" value="'+esc(value)+'"></label>';
  const targets=d.kind==='route'?input('origin','출발지 · 선택')+input('destination','도착지 · 선택')+input('brand','브랜드 · GM과 GM 뷰익은 별도입니다')+'<datalist id="advice-brand-names" data-notice-options></datalist><small role="status" data-choice-status></small>':d.kind==='order'?'<p>'+esc([d.day,d.origin,d.destination].filter(Boolean).join(' · '))+'</p>'+input('departure','지정 출발 일시 (한국시간)','datetime-local')+input('arrival','지정 도착 일시 (한국시간)','datetime-local'):'<p>로그인한 모든 기사에게 표시합니다. 자료 제출 요청·주의사항·사고 사례를 등록할 수 있습니다.</p>';
  const id=record?.id||crypto.randomUUID();
  openModal({title:kinds[d.kind]+' 안내 '+(record?'수정':'작성'),size:'wide',body:'<form class="form-grid" data-form><datalist id="advice-place-names"></datalist>'+targets+input('title','제목')+'<label class="field full">기사 안내 내용<textarea class="input" name="body" maxlength="3000" rows="5">'+esc(d.body||'')+'</textarea></label>'+ (d.kind==='order'?'':input('start','게시 시작일','date')+input('end','게시 종료일 · 선택','date')+'<label class="field">확인 후 다시 알림<select name="period">'+Object.entries(periods).map(([v,label])=>'<option value="'+v+'" '+(d.period===v?'selected':'')+'>'+label+'</option>').join('')+'</select></label>')+'<label class="check"><input type="checkbox" name="urgent" '+(d.urgent?'checked':'')+'>긴급 · 먼저 표시</label></form><p data-error role="alert"></p>',foot:'<button class="btn" data-close>취소</button><button class="btn btn-primary" data-publish>기사 앱에 게시</button>',onMount(el,close){
   const form=el.querySelector('form');form.onsubmit=e=>e.preventDefault();
   if(d.kind==='route'){noticeOptions(el,workspaceRpc,[d.brand],true);places??=call('places').catch(()=>{places=null;return [];});places.then(names=>{if(el.isConnected)el.querySelector('datalist').innerHTML=names.map(n=>'<option value="'+esc(n)+'"></option>').join('');});}
   el.querySelector('[data-publish]').onclick=async e=>{const b=e.currentTarget;if(b.disabled)return;b.disabled=true;
    try{const value={...d,...Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,String(v).trim()])),urgent:form.elements.urgent.checked};
     if(value.kind==='route')value.brand=noticeLabel(value.brand);
     await call('save',{id,version:record?.version||0,settings:value});close();await load();
    }catch(err){el.querySelector('[data-error]').textContent=err.message;}finally{b.disabled=false;}};
  }});
 }
 async function load(){
  status.textContent='공지 목록 조회 중…';
  try{const rows=await call('list');existingOrder=rows.find(r=>r.active&&r.settings.kind==='order'&&r.settings.order===order&&r.settings.day===day);if(orderButton){orderButton.disabled=false;orderButton.textContent=existingOrder?'이 배차의 지정 시각·안내 수정':'이 배차의 지정 시각·안내 등록';}status.textContent='게시 중 '+rows.filter(r=>r.active).length+'건';
   list.innerHTML=rows.map((r,i)=>{const d=r.settings;return '<article class="card card-pad"><strong>'+esc(d.title)+'</strong><p>'+esc([r.active?'게시 중':'게시 종료',kinds[d.kind],d.brand,d.origin&&'출발 '+d.origin,d.destination&&'도착 '+d.destination,d.start,periods[d.period]].filter(Boolean).join(' · '))+'</p><p>'+esc(d.body||'')+'</p>'+((admin||d.kind!=='general')?'<button class="btn" data-edit="'+i+'">'+(r.active?'수정':'다시 게시')+'</button> '+(r.active?'<button class="btn" data-end="'+i+'">게시 종료</button>':''):'')+'</article>';}).join('');
   list.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>edit(rows[b.dataset.edit]));
   list.querySelectorAll('[data-end]').forEach(b=>b.onclick=async()=>{const r=rows[b.dataset.end];if(!confirm(r.settings.title+' 공지를 종료할까요?'))return;b.disabled=true;try{await call('end',{id:r.id,version:r.version});await load();}catch(e){status.textContent=e.message;b.disabled=false;}});
  }catch(e){status.textContent='공지 목록 조회 실패 · '+e.message;list.innerHTML='<button class="btn" data-retry>다시 조회</button>';list.querySelector('button').onclick=load;}
 }
 view.querySelector('[data-new]').onclick=()=>edit(null);
 view.querySelector('[data-example]').onclick=async e=>{const b=e.currentTarget;b.disabled=true;try{const draft=await call('example');if(!draft)throw Error('등록된 예시가 없습니다.');if(view.isConnected)edit(null,draft);}catch(err){status.textContent=err.message;}finally{b.disabled=false;}};
 view.querySelector('[data-general]')?.addEventListener('click',()=>edit(null,{kind:'general'}));
 view.querySelector('[data-order]')?.addEventListener('click',()=>edit(existingOrder,newOrder));
 void load();
}