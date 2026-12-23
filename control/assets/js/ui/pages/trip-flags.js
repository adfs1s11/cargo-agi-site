import {workspaceRpc,workspaceProfile} from '../../core/supabase-session.js';
import {esc} from '../../core/utils.js';
const rpc=p=>workspaceRpc('mm_trip_flags',{p},{timeoutMs:10000});
const time=t=>t?new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'수신 대기';
const risk=r=>['사고','운송데미지','고객컴플레인'].includes(r.kind);
const car=o=>[o.day,o.vin,o.driver||'기사 확인',o.plate,o.dest].filter(Boolean).join(' · ');
const board=o=>'#/board?from='+encodeURIComponent(o.day)+'&date='+encodeURIComponent(o.day)+'&q='+encodeURIComponent(o.vin);
const b=(op,title,cls='')=>'<button type="button" class="btn btn-sm '+(cls||'btn-outline')+'" data-act="'+op+'">'+title+'</button>';
const nums=r=>{
 const primary=[...new Set([r.match?.vin,r.manualVin,...(r.vins||[]),...(r.numbers?.extra||[])].filter(Boolean))];
 const parts=r.numbers?.parts||[],candidates=(r.numbers?.candidates||[]).filter(v=>!primary.includes(v));
 return {primary,parts,candidates};
};
const vinButton=v=>/^[A-HJ-NPR-Z0-9]{17}$/.test(v)?'<button type="button" class="btn btn-sm btn-outline tf-vin" data-act="preview-vin" data-vin="'+esc(v)+'">'+esc(v)+' ↗</button>':'<b class="tf-vin">'+esc(v)+'</b>';
const vinBlock=r=>{
 const {primary,parts,candidates}=nums(r);
 const main=primary.map(vinButton).join('<br>');
 const possible=candidates.map(vinButton).join('<br>');
 return main+(possible?'<small>배차 후보 · 접수 당일 뒷자리 일치</small>'+possible:'')+
 (parts.length?'<small>시트 번호 단서　'+esc(parts.join(' · '))+'</small>':'')+
 (!main&&!possible&&!parts.length?'<small>원본에 식별 가능한 차대번호 없음</small>':'');
};
const reason=r=>r.off?'표시 제외':r.match?r.manual?'직접 연결':r.day?'운송일 일치':'접수일 대조':!r.vins.length?'미연결':r.vins.length>1?'복수 VIN':r.orders.length>1?'복수 배차':!r.orders.length?'일치 배차 없음':'운송일 확인';
const label=r=>r.registered?'기존 접수':r.sent?'접수 이력 있음':r.grade==='무결점'?'감점 없음':r.grade?'감점 미확정':'등급 미확인';
export async function tripHome(view,legacy){
 if(workspaceProfile()?.role!=='admin')return legacy(view);
 view.innerHTML='<div class="tf-root"><nav class="tf-nav"><button type="button" data-page="trip">운송 특이사항</button><button type="button" data-page="mail" data-op="alerts">메일 알림 · 보류 · 이력</button></nav><div data-body></div></div>';
 const root=view.firstElementChild,body=root.querySelector('[data-body]');
 async function show(page){
  root.querySelectorAll('[data-page]').forEach(e=>e.setAttribute('aria-pressed',String(e.dataset.page===page)));
  const panel=document.createElement('div');body.replaceChildren(panel);
  if(page==='mail')return legacy(panel);
  await dashboard(panel);
 }
 root.querySelector('nav').onclick=e=>{if(e.target.dataset.page)show(e.target.dataset.page)};
 return show(location.hash.includes('tab=alerts')?'mail':'trip');
}
async function dashboard(panel){
 panel.innerHTML=`<section class="tf-intro"><div><h2>운송 특이사항</h2><p data-time></p></div><div class="tf-flex">${b('reload','저장 자료 조회')}${b('sync','시트 최신 불러오기','btn-primary')}</div></section>
 <div role="status"></div><div data-content hidden>
 <div class="tf-kpis"></div><div class="tf-tools"><input class="input" type="search" placeholder="차대번호 · 기사 · 리마크 검색" aria-label="특이사항 검색">
 <select class="select" aria-label="유형"></select><label>접수일 <input type="date" aria-label="접수 시작"></label>~<input type="date" aria-label="접수 종료">${b('clear','초기화')}</div>
 <div class="tf-count"></div><div data-list></div><div class="tf-pager"></div></div>`;
 const $=s=>panel.querySelector(s),notice=$('[role=status]'),list=$('[data-list]'),q=$('input[type=search]'),kind=$('select'),[from,to]=panel.querySelectorAll('input[type=date]');
 let data,filter='all',offset=0,busy=false,seq=0;
 function paint(){
  const words=q.value.trim().toLowerCase().split(/\s+/);
  const items=data.rows.filter(r=>{
    const day=new Date(Date.parse(r.seen)+32400000).toISOString().slice(0,10);
    const {primary,parts,candidates}=nums(r);
    const text=[...primary,...parts,...candidates,r.kind,r.tag,r.grade,...r.orders.map(car)].join(' ').toLowerCase();
    return (!kind.value||kind.value===r.kind)&&(!from.value||from.value<=day)&&(!to.value||day<=to.value)&&words.every(w=>text.includes(w))
  });
  const groups=[['all','전체 접수',()=>true],['on','배차판 표시',r=>!!r.match],['pending','연결 확인',r=>!r.match&&!r.off],['risk','사고·손상·민원',risk],['grade','등급 대기',r=>risk(r)&&!r.grade],['off','표시 제외',r=>r.off]];
  $('.tf-kpis').innerHTML=groups.map(([id,title,test])=>'<button type="button" data-filter="'+id+'" aria-pressed="'+(id===filter)+'">'+title+'<strong>'+items.filter(test).length+'<small>건</small></strong></button>').join('');
  const rows=items.filter(groups.find(g=>g[0]===filter)[2]);
  if(offset>=rows.length)offset=0;
  $('.tf-count').textContent=rows.length+'건 · '+(rows.length?(offset+1)+'–'+Math.min(rows.length,offset+20)+'건 보기':'조건에 맞는 접수가 없습니다.')+'  /  비고는 배차판에만 표시됩니다. 원장과 문자 보류 상태는 유지됩니다.';
  list.innerHTML=rows.slice(offset,offset+20).map(r=>{
    const m=r.match;
    const link=data.source+r.line+':I'+r.line;
    return `<article class="tf-row" data-id="${esc(r.id)}">
     <div><b>${esc(r.kind)}</b><small>접수 ${time(r.seen)}</small>${/^https:\/\/docs\.google\.com\/spreadsheets\//.test(link)?'<a target="_blank" rel="noopener noreferrer" href="'+esc(link)+'">원본 '+r.line+'행 ↗</a>':''}</div>
     <div>${vinBlock(r)}<small>${esc(m?[m.day,m.driver||'기사 확인',m.plate,m.dest].filter(Boolean).join(' · '):r.day?'운송일 '+r.day:'운송일 미기재')}</small>
     <span class="tf-tag">${m?'비고':'표시안'}　${esc(r.tag)}</span></div>
     <div><span class="tf-state ${m?'tf-on':''}">${reason(r)}</span>${m?'<a href="'+esc(board(m))+'">배차 보기 →</a>':''}</div>
     <div>${risk(r)?'<b>'+esc(r.grade||'분류 대기')+'</b><small>'+label(r)+'</small>':''}${b('detail','확인 · 이력')}</div>
     <section hidden class="tf-detail"></section></article>`;
  }).join('');
  $('.tf-pager').innerHTML=(offset?b('prev','이전'):'')+(offset+20<rows.length?b('next','다음'):'');
 }
 function choices(a){
  return a.length? a.map(o=>'<div class="tf-option"><span>'+esc(car(o))+'</span><a href="'+esc(board(o))+'">배차 보기</a><button class="btn btn-sm btn-outline" data-act="link" data-stamp="'+esc(o.stamp)+'" data-vin="'+esc(o.vin)+'">이 배차에 표시</button></div>').join(''):'일치하는 유효 배차가 없습니다.';
 }
 function detail(box,r){
  if(!box.hidden){box.hidden=true;return}
  box.hidden=false;
  const m=r.match;
  const {primary,candidates}=nums(r);
  const suggestion=primary.length===1?primary[0]:!primary.length&&candidates.length===1?candidates[0]:'';
  box.innerHTML=`<div class="tf-flex"><b>운송일과 차대번호 확인</b>${!r.off?b('hide','비고 표시 제외'):''}</div>
  ${!r.sent?`<div class="tf-flex">${r.vins.length?'<select aria-label="원본 차대번호">'+r.vins.map(v=>'<option>'+esc(v)+'</option>').join('')+'</select>':'<input aria-label="원본 확인 VIN" maxlength="17" value="'+esc(suggestion)+'" placeholder="원본 확인 후 VIN 17자리">'}${b('lookup','배차 찾기')}</div>
  <div data-orders>${r.orders.length?choices(r.orders):'시트 원본에서 차대번호를 확인한 뒤 조회하세요.'}</div>`:''}
  ${risk(r)?`<hr><b>관리자 분류</b><p>분류만으로 점수는 바뀌지 않습니다. 무결점은 감점 검토에서 제외됩니다. 기존 사고의 확정 점수는 사고 화면에서 관리하세요.</p>
  <div class="tf-flex">${!r.sent?['상','중','하','무결점'].map(g=>b('grade',g,r.grade===g?'btn-primary':'btn-outline')).join(' '):'기존 접수에서 관리'}
  ${m&&r.grade&&r.grade!=='무결점'&&!r.sent&&!r.registered?b('transfer',r.kind==='고객컴플레인'?'클레임으로 접수':'운송 사고로 접수'):''}
  ${m&&(r.registered||r.sent)?'<a href="#/incidents?q='+encodeURIComponent(m.vin)+'">사고 이력 · 감점 검토 →</a>':''}</div>`:''}
  <hr><b>처리 이력</b>${r.log.map(l=>'<p>'+time(l.at)+' · '+esc([l.action,l.grade,l.day].filter(Boolean).join(' · '))+'</p>').join('')||'<p>관리자 처리 전</p>'}<div role="alert"></div>`;
 }
 async function read(msg='',poll=0){
  const n=++seq;
  notice.textContent='자료 조회 중…';
  try{
   const res=await rpc({op:'list'});
   if(n!==seq||!panel.isConnected)return;
   data=res;
   const k=kind.value;
   kind.innerHTML='<option value="">전체 유형</option>'+[...new Set(data.rows.map(r=>r.kind))].sort((a,b)=>a.localeCompare(b,'ko')).map(v=>'<option>'+esc(v)+'</option>').join('');
   if([...kind.options].some(x=>x.value===k))kind.value=k;
   $('[data-time]').textContent='최근 수신 '+time(data.ok)+' · 10분 간격 자동 확인 · 운송일 미기재 시 전체 유효 배차 중 VIN이 한 건이고 접수 당일에 운송하는 경우만 자동 표시';
   notice.textContent=data.state==='reading'?'시트 수신 중 · 직전 자료 표시':data.state!=='publish'||!data.ok||Date.now()-Date.parse(data.ok)>1500000?'시트 갱신 지연 · 직전 자료 표시 '+(data.state==='viewer'?'읽기 권한을 확인하세요.':data.state==='header'?'열 이름과 중복방지키를 확인하세요.':''):msg;
   $('[data-content]').hidden=false;
   paint();
   if(data.state==='reading'&&poll<8)setTimeout(()=>{if(n===seq&&panel.isConnected&&!busy)read('',poll+1)},3000);
  }catch{
   data=null;list.replaceChildren();$('[data-content]').hidden=true;
   notice.textContent='운송 특이사항 조회 불가 · 관리자 권한과 서버 연결을 확인하세요. 기존 메일은 위 메뉴에서 열 수 있습니다.';
  }
 }
 panel.oninput=e=>{if(e.target.closest('.tf-tools')){offset=0;paint()}};
 panel.onclick=async e=>{
  const btn=e.target.closest('button');if(!btn||busy)return;
  const op=btn.dataset.act;
  if(btn.dataset.filter){filter=btn.dataset.filter;offset=0;return paint()}
  if(op==='clear'){q.value=kind.value=from.value=to.value='';filter='all';offset=0;return paint()}
  if(op==='prev'||op==='next'){offset+=op==='next'?20:-20;paint();$('.tf-tools').scrollIntoView({block:'start'});return}
  const row=btn.closest('[data-id]'),r=data?.rows.find(x=>x.id===row?.dataset.id),box=row?.querySelector('.tf-detail');
  if(op==='preview-vin'&&r)return previewTrip(panel,row,r,btn);
  if(op==='close-preview')return btn.closest('.tf-history-preview')?.remove();
  if(op==='detail')return detail(box,r);
  busy=true;btn.disabled=true;
  try{
   if(op==='reload')return await read();
   if(op==='sync'){
    const v=await rpc({op:'refresh'});
    return await read(v.requested?'수신 요청 완료':'최근 조회가 있습니다. 잠시 후 다시 확인하세요.');
   }
   if(op==='lookup'){
    const vin=box.querySelector('input,select').value.trim().toUpperCase();
    if(!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)){box.querySelector('[data-orders]').textContent='차대번호 17자리를 확인하세요.';return}
    const result=await rpc({op:'search',vin});
    box.querySelector('[data-orders]').innerHTML=choices(result.orders);return;
   }
   const grade=btn.textContent,link=op==='link';
   const msg=link?'선택한 운송일·차대번호가 원본과 일치합니까? 배차 변경 시 등급 재확인이 필요합니다.':op==='hide'?'배차판에서 이 비고만 숨길까요? 기존 사고와 감점은 유지됩니다.':op==='grade'?grade+' 등급으로 분류할까요? 점수는 바뀌지 않습니다.':'원본과 담당 기사, 기존 사고 유무를 확인했습니까? '+(r.kind==='고객컴플레인'?'클레임':'실제 운송 사고')+'으로 등록합니다. 감점은 사고 화면에서 따로 확정합니다.';
   if(!confirm((r.match?car(r.match)+'\n':link?btn.closest('.tf-option').querySelector('span').textContent+'\n':'')+msg))return;
   await rpc({op,id:r.id,rev:r.rev,verified:true,vin:btn.dataset.vin,stamp:link?btn.dataset.stamp:r.match?.stamp,grade:op==='grade'?grade:null});
   await read('저장했습니다.');const again=Array.from(list.children).find(x=>x.dataset.id===r.id);
   if(again)detail(again.querySelector('.tf-detail'),data.rows.find(x=>x.id===r.id));
  }catch{
   const msg=op==='transfer'?'접수 보류 · 원본 최신 수신, 기사와 차량 연결, 기존 사고를 확인하세요.':'처리 결과를 확인할 수 없습니다. 저장 자료를 다시 조회하세요.';
   (box?.querySelector('[role=alert]')||notice).textContent=msg;
  }finally{btn.disabled=false;busy=false}
 };
 await read();
}
export async function previewTrip(panel,row,r,btn){
 let preview=row.querySelector('.tf-history-preview');
 if(!preview){
  preview=document.createElement('section');preview.className='tf-history-preview tf-detail';row.append(preview);
 }
 const vin=btn.dataset.vin;
 const selected=r.match||{};
 const received=Number.isFinite(Date.parse(r.seen))?new Date(Date.parse(r.seen)+32400000).toISOString().slice(0,10):new Date(Date.now()+32400000).toISOString().slice(0,10);
 const base=r.day||received;
 const heading=()=>'<div class="tf-flex"><b>'+esc(vin)+' · 배차 미리보기</b><button type="button" class="btn btn-sm" data-act="close-preview">닫기</button></div><p>'+esc([r.kind,r.tag,'접수 '+received,r.day?'지정 운송일 '+r.day:''].filter(Boolean).join(' · '))+'</p>';
 const body=document.createElement('div');preview.replaceChildren(body);
 body.innerHTML=heading()+'<p role="status">전체 유효 배차 이력 조회 중…</p>';
 try{
  const result=await rpc({op:'search',vin});
  if(!body.isConnected||!panel.isConnected)return;
  const diff=o=>(Date.parse(o.day)-Date.parse(base))/86400000;
  const orders=result.orders.filter(o=>o.vin===vin&&Number.isFinite(diff(o))).sort((a,b)=>Math.abs(diff(a))-Math.abs(diff(b))||b.day.localeCompare(a.day));
  const when=o=>diff(o)===0?'당일':diff(o)===1?'다음 날':diff(o)===-1?'전날':Math.abs(diff(o))+'일 '+(diff(o)>0?'후':'전');
  body.innerHTML=heading()+'<small>'+esc(base)+' 기준 가까운 순 · '+orders.length+'건 · 조회만으로 연결이나 보류 상태는 바뀌지 않습니다.</small>'+
   (orders.length?orders.map(o=>'<div class="tf-option"><span><b>'+esc(o.day)+' ('+esc(when(o))+')</b>'+(o.order&&o.order===selected.order?' · 현재 연결':'')+'<br>'+esc([o.driver||'기사 미정',o.plate,o.dest||'도착지 미정'].filter(Boolean).join(' · '))+'</span><a class="btn btn-sm btn-outline" href="'+esc(board(o))+'">배차판 열기 →</a></div>').join(''):'<p>이 차대번호와 일치하는 유효 배차가 없습니다.</p>');
 }catch{body.innerHTML=heading()+'<p role="alert">배차 이력을 불러오지 못했습니다. 차대번호를 눌러 다시 조회하세요.</p>'}
}
