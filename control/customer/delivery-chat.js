import {brandNames,question,readDeliveries,statusText,vinText} from './delivery-query.js';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const count=n=>n.toLocaleString('ko-KR');
const time=value=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(value?new Date(value):new Date());
const paths={
  send:'M4 12 20 4l-6 16-3-6-7-2Zm7 2 9-10',
  close:'m6 6 12 12M6 18 18 6',
  date:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Zm2-3v6m10-6v6M3 11h18m-13 5h3',
  search:'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Zm-2 5 5.5 5.5',
  help:'M4 14v-3a8 8 0 0 1 16 0v6q0 4-5 4h-3M4 11h3v7H4q-2 0-2-2v-3q0-2 2-2Zm16 0h-3v7h3q2 0 2-2v-3q0-2-2-2Z',
  next:'m9 6 6 6-6 6',reset:'M4 4v6h6m-6 0a8.5 8.5 0 1 1 1 7'
};
const icon=name=>`<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
const notes={
  '배차 완료':'운송 기사가 배정되었습니다. 출발과 도착 여부는 담당자에게 확인해 주세요.',
  '배차 대기':'아직 운송 기사가 배정되지 않았습니다.',
  '배차 연기':'배차가 연기되었습니다. 새 일정은 담당자에게 문의해 주세요.',
  '정보 확인 중':'배송 정보를 확인하고 있습니다. 정확한 내용은 담당자에게 문의해 주세요.'
};
const askContact='<button class="dc-action" data-contact>담당자 문의</button>';
const examples='“오늘 배송 현황”, “내일 미배차”처럼 묻거나 차대번호 뒤 6자리를 입력해 주세요.';
// The count endpoint aggregates all models and destinations for one day.
// Never silently discard another condition and present the full total as a filtered count.
function simplePlanCount(text){
  const dates=/(?:(?:20\d{2})[-./년])?\d{1,2}[-./월]\d{1,2}일?자?|어제|전일|오늘|금일|내일|익일|모레/g;
  if((text.match(dates)||[]).length>1)return false;
  const rest=text.replace(dates,'').replace(/[?!.~,]/g,'')
    .replace(/BYD|비야디|비와이디|출고|배송|예정일|예정|딜러도착|차량수|차량|자동차|몇대|몇건|건수|대수|물량|수량|합계|총계|전체|모두|총|현황|기준|확인|조회/gi,'')
    .replace(/알려주세요|알려줘요?|부탁드립니다|부탁해요?|어떻게되나요|어떻게돼요|가능할까요|가능한가요|궁금합니다|궁금해요|인가요|입니까|일까요|인지|이죠|이야|예요|이에요|있나요|있어|되나요|돼요|될까요|나가나요|나가요|들어오나요|오나요|와요|도착할|도착예정|배달올|오게될/g,'');
  return /^[은는이가를을의에로인할될야요좀차량수일자]*$/.test(rest);
}
const errorText={
  range:'조회 가능한 운송일을 벗어났습니다.',
  invalidPage:'목록이 바뀌었거나 조회 결과를 확인할 수 없습니다. 처음부터 다시 조회해 주세요.',
  requestLimit:'요청이 많습니다. 잠시 후 다시 시도해 주세요.',
  expired:'조회 권한이 변경되었습니다. 다시 로그인해 주세요.'
};

export function mountDeliveryChat(root,{scope,read,release,submit,logo,close,deny,onBrand,initial='',demo=false}){
  const brands=[...new Set(scope.brands.filter(b=>Object.hasOwn(brandNames,b)))];
  if(!brands.length)throw Error('scope');
  let brand='',alive=true,busy=false,version=0;
  root.classList.add('mm-chat');
  root.innerHTML=`<div class="dc-head">
    <img src="${esc(logo)}" width="60" height="32" alt="M&amp;M">
    <div class="dc-title"><strong></strong><small>차량 배송 조회</small></div>
    ${brands.length>1?'<select aria-label="조회 브랜드"><option value="">브랜드 선택</option>'+brands.map(b=>'<option value="'+b+'">'+brandNames[b]+'</option>').join('')+'</select>':''}
    <button class="dc-icon" data-reset aria-label="새 대화" title="새 대화">${icon('reset')}</button>
    ${close?'<button class="dc-icon" data-close aria-label="닫기">'+icon('close')+'</button>':''}
  </div>
  <div class="dc-log" tabindex="0" role="log" aria-live="polite" aria-label="배송 안내 대화"></div>
  <div class="dc-wait" role="status"></div>
  <div class="dc-tools">
  <button class="dc-release" data-say="출고 예정" hidden>${icon('date')}BYD 출고 예정<small>날짜별 대수 · 차대번호</small>${icon('next')}</button>
  <div class="dc-quick">
    <button data-say="오늘 배송 현황">오늘 배송</button><button data-say="내일 배송 현황">내일 배송</button>
    <button data-say="차대번호로 찾기">${icon('search')}차대번호</button><button data-say="담당자 문의">${icon('help')}담당자 문의</button>
  </div>
  <form class="dc-ask" autocomplete="off">
    <button type="button" class="dc-icon" data-date title="운송일 선택" aria-label="운송일 선택">${icon('date')}</button>
    <input name="question" maxlength="100" autocomplete="off" aria-label="질문 입력" placeholder="차대번호 뒤 6자리 또는 질문">
    <button class="dc-send" aria-label="보내기">${icon('send')}<span>보내기</span></button>
  </form></div>`;
  const $=s=>root.querySelector(s), log=$('.dc-log'), form=$('.dc-ask'), input=form.elements.question,selector=$('select');
  const canPlan=()=>brand==='BYD'&&!!release;
  function lock(working=false,label='배송 정보를 조회하고 있습니다…'){
    busy=working;
    $('.dc-wait').textContent=working?label:'';
    for(const b of root.querySelectorAll('.dc-tools button,.dc-tools input'))b.disabled=working||!brand;
    for(const b of root.querySelectorAll('.dc-log button,.dc-log input,.dc-log textarea,select,[data-reset]'))b.disabled=working;
  }
  function append(html,me=false,at){
    const item=document.createElement('div');
    item.className=me?'dc-me':'dc-reply';
    item.innerHTML=html+(me?'':`<small class="dc-time">${demo?'가상 데이터 · ':''}${time(at)}${at?' 조회':''}</small>`);
    log.append(item);
    const prev=item.previousElementSibling;
    const start=prev?.classList.contains('dc-me')?prev.offsetTop:item.offsetTop;
    log.scrollTop=me?log.scrollHeight:Math.max(0,start-13);
    return item;
  }
  const say=(msg,extra='',at)=>append('<p>'+esc(msg)+'</p>'+extra,false,at);
  function recover(e){
    if(['scope','expired'].includes(e.message))return deny();
    say((errorText[e.message]||'조회 서버의 응답을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.')+
      (e.message==='range'?' '+scope.allowedFrom+' ~ '+scope.allowedTo:''));
  }
  function clear(next){
    if(!alive||busy)return;
    version++;
    brand=brands.includes(next)?next:'';
    input.value=''; log.replaceChildren();
    root.dataset.brand=brand;
    $('.dc-release').hidden=!canPlan();
    if(selector)selector.value=brand;
    $('.dc-title strong').textContent=(brand?brandNames[brand]+' ':'')+'배송 안내';
    lock();
    onBrand?.(brand);
    if(!brand){
      const pick=say('조회할 브랜드를 선택해 주세요.',brands.map(b=>`<button class="dc-action" data-brand-pick="${b}">${brandNames[b]}</button>`).join(''));
      pick.querySelector('button').focus({preventScroll:true});
    }else{
      const hello=say('안녕하세요. '+brandNames[brand]+' 배송 안내입니다.\n운송일이나 차대번호로 조회해 보세요.',
        '<div class="dc-starters"><button data-say="'+(canPlan()?'오늘 배송은 몇 대인가요?':'오늘 배송 현황')+'">오늘 배송은 몇 대인가요? '+icon('next')+'</button><button data-say="내일 미배차">내일 미배차 차량 보기 '+icon('next')+'</button></div>');
      hello.classList.add('dc-intro');
    }
  }
  function showDate(){
    const item=say('조회할 운송일을 선택해 주세요.',`<form class="dc-calendar"><input aria-label="운송일" type="date" min="${esc(scope.allowedFrom)}" max="${esc(scope.allowedTo)}" required><button class="dc-primary">조회</button></form>`);
    const day=item.querySelector('input');
    day.focus();
    item.querySelector('form').onsubmit=e=>{e.preventDefault();if(!busy)ask(day.value+' 배송 현황');};
  }
  const stateMark=r=>`<span class="dc-state" data-state="${esc(r.status)}">${esc(r.status)}</span>`;
  const route=r=>esc(r.origin)+' <span aria-label="도착">→</span> '+esc(r.destination);
  const card=(r,showFullVin)=>`<button class="dc-vehicle"><span class="dc-row"><strong>${esc(r.model)}</strong>${stateMark(r)}</span>
    <span class="dc-route">${route(r)}</span><span class="dc-id">${esc(r.date)} · ${esc((showFullVin?r.vin:r.vin.slice(-6))||'차대번호 확인 중')}</span>${icon('next')}</button>`;
  function detail(r,at){
    const item=say(notes[r.status]||'이 운송은 유효 대수에서 제외됩니다.',
      `<div class="dc-detail"><div class="dc-row"><strong>${esc(r.model)}</strong>${stateMark(r)}</div>
      <div class="dc-route">${route(r)}</div><div class="dc-id">운송일　${esc(r.date)}<br>차대번호　${esc(r.vin||'확인 중')}</div>
      </div><button class="dc-action">이 차량 문의하기</button>`,at);
    item.querySelector('button').onclick=()=>inquiry(r);
    if(canPlan()&&/^[A-Z0-9]{6,17}$/.test(r.vin))planButton(item,r.vin);
  }
  function planButton(item,vin){
    const b=document.createElement('button');
    b.className='dc-action';b.textContent='이 차량 출고 예정일 조회';
    b.onclick=()=>{if(!busy&&canPlan()){append(esc(vin)+' 출고 예정',true);plans({vin});}};
    item.querySelector('.dc-time').before(b);
  }
  function planVin(){
    const item=say('출고 예정일을 확인할 차대번호를 입력해 주세요.',
      '<form class="dc-calendar" autocomplete="off"><input aria-label="출고 예정 차대번호" placeholder="전체 또는 뒤 6자리" pattern="[a-zA-Z0-9]{6,17}" maxlength="17" required><button class="dc-primary">조회</button></form>');
    const field=item.querySelector('input');
    field.focus();
    item.querySelector('form').onsubmit=e=>{
      e.preventDefault();
      if(busy||!canPlan())return;
      const vin=vinText(field.value);
      item.remove();append(esc(vin)+' 출고 예정',true);plans({vin});
    };
  }
  async function plans(query={},more=null,countOnly=false){
    if(!canPlan())return;
    const seq=version;
    const inScope=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&d>=scope.allowedFrom&&d<=scope.allowedTo;
    const search='<button class="dc-action" data-plan-vin>차대번호로 출고 예정일 찾기</button>';
    lock(true,'BYD 출고 예정 정보를 조회하고 있습니다…');
    try{
      if(query.day&&!inScope(query.day))throw Error('releaseRange');
      const data=await release(query);
      if(!alive||version!==seq)return;
      const {days,rows,total,queriedAt,revision,nextOffset}=data;
      if(data.brand!=='BYD'||days.some(d=>!inScope(d.date))||
         rows.some(r=>!inScope(r.date)||!(/^[A-Z0-9]{17}$/.test(r.vin))||
            query.day&&query.day!==r.date||query.vin&&!r.vin.endsWith(query.vin)))throw Error('scope');
      const end=(query.offset||0)+rows.length,list=query.day||query.vin;
      if(!revision||query.revision&&query.revision!==revision||!Number.isFinite(Date.parse(queriedAt))||
         days.some(d=>!Number.isSafeInteger(d.units)||d.units<1)||
         !Number.isSafeInteger(total)||total<0||days.reduce((n,d)=>n+d.units,0)!==total||
         (list&&(end>total||total&&!rows.length||nextOffset!==(end<total?end:null))))throw Error('invalidPage');
      more?.remove();
      const range=scope.allowedFrom+' ~ '+scope.allowedTo;
      const title=(query.day?query.day+' ':'')+'BYD 출고 예정';
      if(!total)return say(title+' 차량이 없습니다.'+(query.day?'':'\n조회 기간 '+range),search+askContact,queriedAt);
      if(countOnly&&query.day&&!query.vin){
        const [year,month,day]=query.day.split('-').map(Number);
        return say(`${year}년 ${month}월 ${day}일 BYD 출고 예정 차량은 ${count(total)}대입니다.`,
          '<div class="dc-note">딜러 도착일 기준이며 일정은 변경될 수 있습니다.</div>'+
          `<button class="dc-action" data-say="${esc(query.day)} 출고 예정">차량 목록 보기</button>`,queriedAt);
      }
      const heading=`<strong class="dc-heading">${esc(title)} · ${count(total)}대</strong>`;
      if(!list){
        append(heading+'<div class="dc-note">딜러 도착일 기준 · 날짜를 선택하면 차량 목록을 볼 수 있습니다.</div>'+
          '<div class="dc-stack dc-days">'+days.map(d=>`<button data-say="${esc(d.date)} 출고 예정">${esc(d.date)}<b>${count(d.units)}대</b>${icon('next')}</button>`).join('')+
          '</div>'+search+'<div class="dc-id">조회 기간 '+esc(range)+'</div>',false,queriedAt);
        return;
      }
      const item=append(heading+'<div class="dc-note">출고 예정일은 딜러 도착일 기준이며 변경될 수 있습니다.</div>'+
        '<div class="dc-stack">'+rows.map(r=>`<div class="dc-detail dc-plan">
          <div class="dc-row"><strong>${esc(r.model)}</strong><time>${esc(r.date)}</time></div>
          <div class="dc-route">도착지　${esc(r.destination)}</div><div class="dc-id">차대번호　${esc(r.vin)}</div></div>`).join('')+'</div>'+
        (nextOffset!==null?`<button class="dc-action dc-more">더 보기 (${count(end)}/${count(total)})</button>`:'')+
        search+askContact,false,queriedAt);
      const next=item.querySelector('.dc-more');
      if(next)next.onclick=()=>{if(!busy)plans({...query,offset:nextOffset,revision},next);};
    }catch(e){
      if(!alive||version!==seq)return;
      if(e.message==='releaseRange')return say('출고 예정일은 '+scope.allowedFrom+' ~ '+scope.allowedTo+' 범위에서 조회해 주세요.');
      if(e.message==='invalidPage')more?.remove();
      recover(e);
    }finally{if(alive&&seq===version)lock();}
  }
  async function find(intent,cursor=null,picked=null,moreButton=null){
    const seq=version;
    lock(true);
    try{
      const page=await readDeliveries(read,scope,brand,intent,cursor);
      if(!alive||version!==seq)return;
      if(moreButton)moreButton.remove();
      if(picked){
        const hit=page.rows.find(r=>r.id===picked.id&&r.date===picked.date&&r.vin===picked.vin);
        if(hit)return detail(hit,page.at);
        return say('해당 운송 정보가 변경되었습니다. 다시 조회해 주세요.','',page.at);
      }
      const vin=intent.kind==='vin',s=page.summary;
      if(vin&&page.total===1)return detail(page.rows[0],page.at);
      if(vin&&!page.total&&canPlan()){
        const item=say('운송 내역에 일치하는 차량이 없습니다. 출고 예정 목록에서도 확인해 보세요.','',page.at);
        return planButton(item,intent.q);
      }
      const prefix=(intent.relative?intent.relative+' · ':'')+(intent.date||'')+(intent.status?' '+(intent.status==='미배차'?'미배차':statusText(intent.status)):'');
      if(!page.total)return say(vin?'일치하는 차량이 없습니다. 차대번호와 선택한 브랜드를 확인해 주세요.':prefix+'에 해당하는 운송 내역이 없습니다.',askContact,page.at);
      let index=0;
      function showNext(){
        const start=index, first=start===0&&!cursor;
        const batch=page.rows.slice(start,start+5);
        index+=batch.length;
        const remaining=index<page.rows.length||page.cursor;
        const heading=vin?`일치하는 운송이 ${count(page.total)}건 있습니다. 운송일과 구간을 확인해 선택해 주세요.`:prefix;
        const summary=first&&!vin?`<div class="dc-summary">
          <div><span>총 운송량</span><b>${count(s.units)}<small>대</small></b></div>
          <div><span>배차 완료</span><b>${count(s.assigned)}<small>대</small></b></div>
          <div><span>배차 대기</span><b>${count(s.pending)}<small>대</small></b></div></div>
          ${s.checking?'<div class="dc-note">정보 확인 중 '+count(s.checking)+'건은 총 운송량에서 제외했습니다.</div>':''}
          ${page.rows.some(r=>r.status==='배차 연기')?'<div class="dc-note">배차 대기에 연기 건이 포함됩니다.</div>':''}`:'';
        const item=append((first?'<strong class="dc-heading">'+esc(heading)+'</strong>'+summary:'')+
          '<div class="dc-stack">'+batch.map(r=>card(r,vin)).join('')+'</div>'+
          (remaining?`<button class="dc-action dc-more">더 보기 (${count((cursor?.offset||0)+index)}/${count(page.total)})</button>`:''),false,page.at);
        item.querySelectorAll('.dc-vehicle').forEach((b,i)=>b.onclick=()=>{
          if(busy)return;
          const r=batch[i];
          append(esc(r.model)+' · '+esc(r.vin.slice(-6)||r.date),true);
          // Re-authorize instead of displaying an old card as current data.
          if(/^[A-Z0-9]{6,17}$/.test(r.vin))find({kind:'vin',q:r.vin,date:r.date},null,r);
          else find(intent,cursor,r);
        });
        const more=item.querySelector('.dc-more');
        if(more)more.onclick=()=>{
          if(busy)return;
          if(index<page.rows.length){more.remove();showNext();}
          else find(intent,page.cursor,null,more);
        };
      }
      showNext();
    }catch(e){if(alive&&version===seq)recover(e);}
    finally{if(alive&&version===seq)lock(false);}
  }
  function inquiry(row){
    if(!submit)return say('관리자 미리보기에서는 문의를 접수할 수 없습니다.');
    const value=row&&/^[A-Z0-9]{6,17}$/.test(row.vin)?row.vin:'';
    const item=say(demo?'체험용 문의입니다. 실제로 전송되지 않습니다.':'등록된 휴대폰 번호로 회신드립니다. 문의 기록은 처리 완료 후 90일간 보관합니다.',
      `<form class="dc-inquiry" autocomplete="off">
      <label>차대번호 전체 (선택)<input name="vin" autocapitalize="characters" pattern="[A-Za-z0-9]{6,17}" minlength="6" maxlength="17" value="${esc(value)}" placeholder="차량 관련 문의만 입력"></label>
      <label>문의 내용<textarea name="message" rows="3" maxlength="500" required placeholder="개인정보를 제외하고 입력해 주세요."></textarea></label>
      <div class="dc-row"><small>0 / 500</small><button class="dc-primary">${demo?'접수 체험':'문의 접수'}</button></div>
      <div class="dc-error" role="status"></div></form>`);
    const f=item.querySelector('form'),msg=f.elements.message,err=f.querySelector('.dc-error');
    let requestId=crypto.randomUUID(),previous='';
    msg.oninput=()=>{f.querySelector('small').textContent=msg.value.length+' / 500';};
    msg.focus({preventScroll:true});
    f.onsubmit=async e=>{
      e.preventDefault();
      if(busy||!alive||!root.contains(f))return;
      const vin=vinText(f.elements.vin.value),message=msg.value.trim();
      if(!message){err.textContent='문의 내용을 입력해 주세요.';msg.focus();return;}
      const payload={brand,vin,message,date:vin&&vin===value?row.date:''};
      const body=JSON.stringify(payload);
      if(previous&&previous!==body)requestId=crypto.randomUUID();
      previous=body;
      lock(true,'접수번호를 확인하고 있습니다…');err.textContent='';
      try{
        const result=await submit({...payload,requestId});
        if(!alive)return;
        if(!result?.receipt)throw Error('failed');
        item.remove();
        say((demo?'체험을 마쳤습니다. 실제 접수되지 않았습니다.':'담당자에게 문의를 접수했습니다.')+'\n접수번호 '+result.receipt);
      }catch(e){
        if(!alive)return;
        if(['expired','scope'].includes(e.message))return deny();
        err.textContent=errorText[e.message]||(e.message==='vehicle'?'조회 가능한 차량의 전체 차대번호를 확인해 주세요.':
          '접수 여부를 확인하지 못했습니다. 같은 내용으로 다시 누르면 중복 없이 확인합니다.');
        err.scrollIntoView({block:'nearest'});
      }finally{if(alive)lock();}
    };
  }
  async function ask(value){
    const text=value.trim();
    if(!alive||!brand||busy||!text)return;
    append(esc(text),true);
    // Both names refer to the same planned date for this BYD link.
    const query=canPlan()?text.normalize('NFKC').replace(/(?:배송|출고)\s*예\s*정/g,'출고 예정'):text;
    const intent=question(query);
    if((brand==='BYD'&&/(?:\bzeekr\b|지커)/i.test(text))||
       (brand==='ZEEKR'&&/(?:\bbyd\b|비야디|비와이디)/i.test(text))){
      return say('현재 '+brandNames[brand]+' 차량만 조회합니다. '+(brands.length>1?'상단에서 브랜드를 변경해 주세요.':'담당자에게 조회 권한을 확인해 주세요.'));
    }
    const compact=query.normalize('NFKC').replace(/\s/g,'');
    const countOnly=/몇(?:대|건)|대수|물량|수량|차량수|건수/.test(compact);
    // A BYD delivery quantity question asks for the plan, unless it names a dispatch or live status.
    const arrivalCount=/(?:몇대|차량수)(?:들어)?(?:와요|오나요)|도착할차|배달올차/.test(compact);
    const deliveryCount=countOnly&&(/배송/.test(compact)&&['date','badDate'].includes(intent.kind)||arrivalCount)&&
      !/배차|배정|완료|대기|연기|취소|진행|실적|실제|배송중|미배송|배송된|배송한|배송했/.test(compact);
    if(canPlan()&&(deliveryCount||/출고|딜러도착/.test(compact))&&!['private','contact'].includes(intent.kind)&&
       !/미출고|출고완료|출고됐|출고되었|실제출고|출고여부|실시간|위치/.test(compact)){
      if(countOnly&&!simplePlanCount(compact)){
        return say('입력하신 조건으로는 정확한 대수를 계산할 수 없습니다. 날짜별 BYD 전체 출고 예정을 보시겠어요?',
          '<button class="dc-action" data-say="출고 예정">날짜별 전체 대수 보기</button>'+askContact);
      }
      const clean=query.replace(/언제|몇\s*시|딜러\s*도착|도착|어디|출발|소요\s*시간/g,' ');
      const vehicle=question(clean);
      if(vehicle.kind==='vinHelp'||vehicle.kind!=='vin'&&/(?:^|\D)\d{5}(?!\d)/.test(clean))return planVin();
      const vin=vehicle.kind==='vin'?vehicle.q:'';
      let dateText=clean.replace(/[A-Za-z0-9]{6,}/g,' ').replace(/차대(?:번호)?|VIN|현황|배송|배정|운송|대기|배차/gi,' ');
      // In a Dec–Jan scope, resolve an omitted year only when exactly one date is allowed.
      const first=Number(scope.allowedFrom.slice(0,4)),last=Number(scope.allowedTo.slice(0,4));
      if(last===first+1&&!/20\d{2}\s*[-./년]/.test(dateText)){
        dateText=dateText.replace(/(?<!\d)(\d{1,2})\s*[-./월]\s*(\d{1,2})일?(?!\d)/,(raw,m,d)=>{
          const candidates=[first,last].map(y=>y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0'))
            .filter(s=>s>=scope.allowedFrom&&s<=scope.allowedTo);
          return candidates.length===1?candidates[0]:raw;
        });
      }
      const day=question(dateText);
      if(day.kind==='badDate')return say('출고 예정일을 “12월 30일 출고 예정”처럼 입력해 주세요.');
      const plannedDay=day.kind==='date'?day.date:(deliveryCount?intent.date||'':'');
      return plans({day:plannedDay,vin},null,countOnly);
    }
    switch(intent.kind){
      case 'private': return say('운임·정산과 기사 개인정보는 챗봇에서 안내하지 않습니다.',askContact);
      case 'tracking': return say('현재는 배차 여부까지만 확인할 수 있습니다. 실제 출발·도착 및 위치는 담당자에게 문의해 주세요.',askContact);
      case 'contact': return inquiry();
      case 'vinHelp': input.focus();return say('차대번호 전체 또는 뒤 6자리를 한 대씩 입력해 주세요.');
      case 'badDate':return showDate();
      case 'vin':case 'date':return find(intent);
      default:return say(examples);
    }
  }
  form.onsubmit=e=>{e.preventDefault();if(!busy){const t=input.value;input.value='';ask(t);}};
  if(selector)selector.onchange=()=>clear(selector.value);
  root.onclick=e=>{
    const b=e.target.closest('button');
    if(!b)return;
    if(b.hasAttribute('data-close'))return close?.();
    if(busy)return;
    if(b.hasAttribute('data-reset'))clear(brand);
    if(b.dataset.brandPick)clear(b.dataset.brandPick);
    if(b.dataset.say)ask(b.dataset.say);
    if(b.hasAttribute('data-date'))showDate();
    if(b.hasAttribute('data-plan-vin')&&canPlan())planVin();
    if(b.hasAttribute('data-contact'))inquiry();
  };
  clear(brands.length===1?brands[0]:initial);
  return {ask,choose:clear,dispose(){alive=false;version++;root.onclick=null;root.replaceChildren();}};
}
