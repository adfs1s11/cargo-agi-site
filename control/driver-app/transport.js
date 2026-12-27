import {loadTool} from './lazy-tool.js';
import {touchFields} from './touch-controls.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const channels={sms:'회사 문자 안내',external:'고객사 자체 프로그램',internal:'사내 처리',unset:'안내 방식 확인 필요'};
export function tripControls(row,readOnly=false){
 const stage=row.arrivedAt?'도착 완료':row.departedAt?'운송 중':'출발 대기';
 return '<div class="trip-progress"><strong>'+stage+'</strong><small>'+esc(channels[row.channel]||channels.unset)+'</small>'+
 (row.gate&&!row.departedAt?'<small>경비실 QR 촬영으로 출발</small>':row.arrivedAt?'':('<button type="button" '+(readOnly?'disabled title="기사 본인만 처리할 수 있습니다" ':'')+'data-trip="'+esc(row.id)+'" data-action="'+(row.departedAt?'arrive':'depart')+'">'+(row.departedAt?'도착 완료 처리':'출발 처리')+'</button>'))+'</div>';
}
export function renderFreight(view,{rpc,demo,today}){
 view.innerHTML='<section><h1>내 정산</h1><label>운송 월<input type="month" data-month></label><p>개인·소속회사 마감 중 본인에게 확정된 운송을 조회합니다. 협력사 관리에 등록된 소속 기사에게는 운송 내역만 표시됩니다.</p><div data-list role="status"></div><button data-download disabled>조회 내역 엑셀 다운로드</button></section>';
 const month=view.querySelector('[data-month]'),list=view.querySelector('[data-list]'),download=view.querySelector('[data-download]');let ticket=0,rows=[];
 month.value=today.slice(0,7);
 async function load(){const seq=++ticket;rows=[];download.disabled=true;list.textContent='정산 조회 중…';
 try{if(!/^\d{4}-\d{2}$/.test(month.value))throw Error('조회 월을 선택하세요.');
 const result=demo?[{date:month.value+'-01',destination:'체험 도착지',vin:'DEMO',amount:50000,vat:5000}]:await rpc('mm_driver_freight',{p_month:month.value+'-01'});
 if(seq!==ticket||!month.isConnected)return;rows=result;
 const priced=rows.filter(r=>Object.hasOwn(r,'amount'));const total=key=>priced.reduce((sum,r)=>sum+Number(r[key]),0).toLocaleString('ko-KR');
 list.innerHTML=rows.length?'<h2>확정 '+rows.length+'건</h2>'+(priced.length?'<p>금액 공개 '+priced.length+'건 · 공급가 '+total('amount')+'원 · 부가세 '+total('vat')+'원</p>':'')+rows.map(r=>'<article><b>'+esc(r.date)+' · '+esc(r.destination)+'</b><p>'+esc(r.vin)+'</p>'+(Object.hasOwn(r,'amount')?'<p>공급가 '+esc(Number(r.amount).toLocaleString('ko-KR'))+'원 · 부가세 '+esc(Number(r.vat).toLocaleString('ko-KR'))+'원</p>':'<p>운송 내역만 공개</p>')+'</article>').join(''):'<p>선택한 월에 본인에게 확정된 매입 마감 건이 없습니다.</p>';download.disabled=!rows.length;
 return rows.length>0;
 }catch(e){if(seq===ticket)list.textContent='조회 실패 · '+e.message;}}
 download.onclick=async()=>{if(!await load())return;let XLSX;try{XLSX=await loadTool('XLSX')}catch(e){list.textContent=e.message;return}const monetary=rows.some(r=>Object.hasOwn(r,'amount'));const sheet=XLSX.utils.aoa_to_sheet([['운송일','차대번호','도착지',...(monetary?['공급가','부가세','합계']:[])],...rows.map(r=>[r.date,r.vin,r.destination,...(Object.hasOwn(r,'amount')?[Number(r.amount),Number(r.vat),Number(r.amount)+Number(r.vat)]:[])])]);const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'내 정산');XLSX.writeFile(book,'기사_매입정산_'+month.value+'.xlsx');};
 touchFields(view);
 month.onchange=load;load();
}

// One position per explicitly confirmed event. Coordinates are coarsened before transmission.
export function eventPoint(){
 return new Promise(resolve=>{
  let done=false;
  const finish=value=>{if(!done){done=true;clearTimeout(timer);resolve(value);}};
  const timer=setTimeout(()=>finish(null),8000);
  try{
   if(!navigator.geolocation)return finish(null);
   navigator.geolocation.getCurrentPosition(({coords:c,timestamp})=>{
    if(!Number.isFinite(c.accuracy)||c.accuracy>200||!Number.isFinite(timestamp)||Math.abs(Date.now()-timestamp)>60000||!Number.isFinite(c.latitude)||!Number.isFinite(c.longitude))return finish(null);
    finish({lat:+c.latitude.toFixed(3),lng:+c.longitude.toFixed(3)});
   },()=>finish(null),{enableHighAccuracy:true,maximumAge:0,timeout:7000});
  }catch{finish(null);}
 });
}
export function eventChoice(title,departure,day,allowEta=true){
 const box=document.createElement('dialog');
 box.className='trip-checkpoint';
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
 box.innerHTML='<h2></h2>'+(departure&&allowEta?'<fieldset><legend>도착 예정 · 선택</legend><label>도착일<input type="date" data-date></label><label>시각 (한국시간)<input type="time" data-time></label></fieldset>':'')+
 '<p>운송 확인을 위해 지금 한 번만 휴대폰 위치를 확인합니다. 약 100m 단위로 반올림한 위치를 M&amp;M통운(주) 관리자와 배차 담당자가 확인하며 24시간 후 삭제합니다. 동의하지 않아도 처리할 수 있습니다.</p>'+
 '<label class="share-once"><input type="checkbox"> 이번 위치 공유에 동의합니다</label><p role="status"></p><button data-ok></button><button class="trip-dismiss" data-back>취소</button>';
 box.querySelector('h2').textContent=title;
 if(!navigator.geolocation||document.featurePolicy?.allowsFeature?.('geolocation')===false){
  box.querySelector('.share-once').textContent='위치를 사용할 수 없어 위치 없이 처리합니다.';
 }
 if(departure&&allowEta){const date=box.querySelector('[data-date]');date.min=today;date.value=day>today?day:today;}
 const ok=box.querySelector('[data-ok]'),label=departure?'출발 처리':'도착 완료 처리';
 ok.textContent=label;
 document.body.append(box);
 return new Promise(resolve=>{
  let sent=false;
  const stop=v=>{if(sent)return;sent=true;box.close();box.remove();resolve(v);};
  box.oncancel=e=>{e.preventDefault();stop(null);};
  box.querySelector('[data-back]').onclick=()=>stop(null);
  ok.onclick=async()=>{
   const time=box.querySelector('[data-time]')?.value,date=box.querySelector('[data-date]')?.value,share=!!box.querySelector('[type=checkbox]')?.checked;
   const when=Date.parse(date+'T'+time+':00+09:00');
   if(time&&(!date||!Number.isFinite(when)||when<Date.now()-60000||when>Date.now()+7*86400000))return box.querySelector('[role=status]').textContent='지금부터 7일 이내의 예정 시각을 입력하거나 시각을 비워 주세요.';
   ok.disabled=true;ok.textContent=share?'현재 위치 확인 중…':label;
   stop({eta:time?date+' '+time:null,share,point:share?await eventPoint():null});
  };
  box.showModal();
 });
}
export async function saveEvent(rpc,day,stage,items,choice){
 const {share,point}=choice,wanted=items.some(x=>x.eta);
 const lost=share&&!point?'위치 미확인 · 휴대폰 권한 또는 수신 상태를 확인하세요.':'';
 if(!point&&!wanted)return lost;
 try{
  const n=await rpc('mm_trip_checkpoint',{p_day:day,p_stage:stage,p_items:items,p_lat:point?.lat??null,p_lng:point?.lng??null,p_consent:!!(share&&point)});
  if(n!==items.filter(x=>point||x.eta).length)return '운행 처리는 유지됩니다. 위치·예정 정보는 담당자 확인이 필요합니다.';
  return [lost,point?'이번 위치 공유 완료':'',wanted?'도착 예정 등록 완료':''].filter(Boolean).join(' · ');
 }catch{return '운행 처리는 유지됩니다. 위치·예정 정보 저장을 확인하지 못했습니다.';}
}
