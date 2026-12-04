import {touchFields} from './touch-controls.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const channels={sms:'회사 문자 안내',external:'고객사 자체 프로그램',internal:'사내 처리',unset:'안내 방식 확인 필요'};
export function tripControls(row){
 const stage=row.arrivedAt?'도착 완료':row.departedAt?'운송 중':'출발 대기';
 return '<div class="trip-progress"><strong>'+stage+'</strong><small>'+esc(channels[row.channel]||channels.unset)+'</small>'+
 (row.gate&&!row.departedAt?'<small>경비실 QR 촬영으로 출발</small>':row.arrivedAt?'':('<button type="button" data-trip="'+esc(row.id)+'" data-action="'+(row.departedAt?'arrive':'depart')+'">'+(row.departedAt?'도착 완료 처리':'출발 처리')+'</button>'))+'</div>';
}
export function renderFreight(view,{rpc,demo,today}){
 view.innerHTML='<section><h1>내 정산</h1><label>운송 월<input type="month" data-month></label><p>개인·소속회사 마감 중 본인에게 확정된 운송을 조회합니다. 회사별 공개 설정에 따라 금액이 표시됩니다.</p><div data-list role="status"></div><button data-download disabled>조회 내역 엑셀 다운로드</button></section>';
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
 download.onclick=async()=>{if(!await load())return;const monetary=rows.some(r=>Object.hasOwn(r,'amount'));const sheet=XLSX.utils.aoa_to_sheet([['운송일','차대번호','도착지',...(monetary?['공급가','부가세','합계']:[])],...rows.map(r=>[r.date,r.vin,r.destination,...(Object.hasOwn(r,'amount')?[Number(r.amount),Number(r.vat),Number(r.amount)+Number(r.vat)]:[])])]);const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'내 정산');XLSX.writeFile(book,'기사_매입정산_'+month.value+'.xlsx');};
 touchFields(view);
 month.onchange=load;load();
}
