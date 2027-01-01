import {isPlanQuestion} from './byd-language.js';
import {planChat} from './byd-answers.js';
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
  <button class="dc-release" data-plan-table hidden>${icon('date')}BYD 출고 예정<small>예정표만 보기 · 날짜별 대수</small>${icon('next')}</button>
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
  const planner=planChat({scope,release,read,append,say,esc,count,icon,lock,active:()=>alive&&canPlan(),recover,planVin,card,openOrder});
  const plans=filters=>planner.run({filters,view:'list'});
  function recover(e){
    if(['scope','expired'].includes(e.message))return deny();
    say((errorText[e.message]||'조회 서버의 응답을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.')+
      (e.message==='range'?' '+scope.allowedFrom+' ~ '+scope.allowedTo:''));
  }
  function clear(next){
    if(!alive||busy)return;
    version++;planner.reset();
    brand=brands.includes(next)?next:'';
    input.value=''; log.replaceChildren();
    root.dataset.brand=brand;
    $('.dc-release').hidden=!canPlan();
    if(selector)selector.value=brand;
    $('.dc-title strong').textContent=(brand?brandNames[brand]+' ':'')+'배송 안내';
    $('.dc-title small').textContent=canPlan()?'AI 질문 분석 · 차량 조회':'차량 배송 조회';
    lock();
    onBrand?.(brand);
    if(!brand){
      const pick=say('조회할 브랜드를 선택해 주세요.',brands.map(b=>`<button class="dc-action" data-brand-pick="${b}">${brandNames[b]}</button>`).join(''));
      pick.querySelector('button').focus({preventScroll:true});
    }else{
      const hello=say('안녕하세요. '+brandNames[brand]+' 배송 안내입니다.\n운송일이나 차대번호로 조회해 보세요.',
        '<div class="dc-starters"><button data-say="'+(canPlan()?'오늘 배송은 몇 대인가요?':'오늘 배송 현황')+'">오늘 배송은 몇 대인가요? '+icon('next')+'</button><button data-say="내일 미배차">내일 미배차 차량 보기 '+icon('next')+'</button></div>');
      if(canPlan()){
        const hint=document.createElement('div');hint.className='dc-note';
        hint.textContent='배차판의 운송오더를 먼저 찾고, 일치하는 오더가 없으면 배송 예정 정보를 안내합니다. “내일 부산 아토3 몇 대?”처럼 물어보세요.';
        hello.querySelector('.dc-starters').before(hint);
        const b=document.createElement('button');
        b.dataset.say='이번 주 차종별 출고 예정';b.innerHTML='이번 주 차종별 출고 예정 '+icon('next');
        hello.querySelector('.dc-starters').append(b);
      }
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
  function card(r,showFullVin){return `<button class="dc-vehicle"><span class="dc-row"><strong>${esc(r.model)}</strong>${stateMark(r)}</span>
    <span class="dc-route">${route(r)}</span><span class="dc-id">${esc(r.date)} · ${esc((showFullVin?r.vin:r.vin.slice(-6))||'차대번호 확인 중')}</span>${icon('next')}</button>`;}
  function openOrder(r){
    if(busy)return;
    append(esc(r.model)+' · '+esc(r.vin.slice(-6)||r.date),true);
    return find(/^[A-Z0-9]{6,17}$/.test(r.vin)?{kind:'vin',q:r.vin,date:r.date}:{kind:'date',date:r.date},null,r);
  }
  function detail(r,at){
    const item=say('배차판 · 운송오더\n'+(notes[r.status]||'이 운송은 유효 대수에서 제외됩니다.'),
      `<div class="dc-detail"><div class="dc-row"><strong>${esc(r.model)}</strong>${stateMark(r)}</div>
      <div class="dc-route">${route(r)}</div><div class="mm-eta">운송일 ${esc(r.date)}</div><div class="dc-id">차대번호　${esc(r.vin||'확인 중')}</div>
      </div><button class="dc-action">이 차량 문의하기</button>`,at);
    item.querySelector('button').onclick=()=>inquiry(r);
    if(canPlan()&&/^[A-Z0-9]{6,17}$/.test(r.vin))planButton(item,r.vin);
  }
  function planButton(item,vin){
    const b=document.createElement('button');
    b.className='dc-action';b.textContent='이 차량 출고 예정일 조회';
    b.onclick=()=>{if(!busy&&canPlan()){append(esc(vin)+' 출고 예정',true);planner.run({filters:{vin},view:'list',sheetOnly:true});}};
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
      if(page.total&&canPlan()&&!cursor&&!intent.status)planner.remember(vin?{vin:intent.q}:{day:intent.date});
      if(vin&&page.total===1)return detail(page.rows[0],page.at);
      if(!page.total&&!cursor&&canPlan()&&!intent.status){
        const filters={...(vin?{vin:intent.q}:{}),...(intent.date?{day:intent.date}:{})};
        return await planner.run({filters,view:'list',checked:true});
      }
      const prefix=(intent.relative?intent.relative+' · ':'')+(intent.date||'')+(intent.status?' '+(intent.status==='미배차'?'미배차':statusText(intent.status)):'');
      if(!page.total)return say(vin?'일치하는 차량이 없습니다. 차대번호와 선택한 브랜드를 확인해 주세요.':prefix+'에 해당하는 운송 내역이 없습니다.',askContact,page.at);
      let index=0;
      function showNext(){
        const start=index, first=start===0&&!cursor;
        const batch=page.rows.slice(start,start+5);
        index+=batch.length;
        const remaining=index<page.rows.length||page.cursor;
        const heading='배차판 · 운송오더\n'+(vin?`일치하는 운송이 ${count(page.total)}건 있습니다. 운송일과 구간을 확인해 선택해 주세요.`:prefix);
        const summary=first&&!vin?`<div class="dc-summary">
          <div><span>총 운송량</span><b>${count(s.units)}<small>대</small></b></div>
          <div><span>배차 완료</span><b>${count(s.assigned)}<small>대</small></b></div>
          <div><span>배차 대기</span><b>${count(s.pending)}<small>대</small></b></div></div>
          ${s.checking?'<div class="dc-note">정보 확인 중 '+count(s.checking)+'건은 총 운송량에서 제외했습니다.</div>':''}
          ${page.rows.some(r=>r.status==='배차 연기')?'<div class="dc-note">배차 대기에 연기 건이 포함됩니다.</div>':''}`:'';
        const item=append((first?'<strong class="dc-heading">'+esc(heading)+'</strong>'+summary:'')+
          '<div class="dc-stack">'+batch.map(r=>card(r,vin)).join('')+'</div>'+
          (remaining?`<button class="dc-action dc-more">더 보기 (${count((cursor?.offset||0)+index)}/${count(page.total)})</button>`:''),false,page.at);
        if(first&&canPlan()&&!vin&&!intent.status){
          const b=document.createElement('button');b.className='dc-action';b.textContent='이 날짜 예정표만 보기';
          b.onclick=()=>planner.run({filters:{day:intent.date},view:'list',sheetOnly:true});
          item.querySelector('.dc-time').before(b);
        }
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
  async function showContact(item){
    if(!canPlan()||demo)return;
    const v=version,box=document.createElement('div');
    box.className='dc-contact';box.setAttribute('role','status');
    box.textContent='BYD 배송 담당자 확인 중…';
    item.prepend(box);
    try{
      const data=await release({mode:'contact'});
      if(!alive||v!==version||!canPlan()||!root.contains(box))return;
      const c=data?.contact;
      if(data?.brand!=='BYD'||data.allowedFrom!==scope.allowedFrom||data.allowedTo!==scope.allowedTo||
         !c?.name||!/^010-\d{4}-\d{4}$/.test(c.phone))throw Error('unavailable');
      const label=document.createElement('strong'),link=document.createElement('a');
      label.textContent='BYD 배송 담당자 · '+c.name;
      link.href='tel:'+c.phone.replaceAll('-','');link.textContent=c.phone+' 전화하기';
      box.replaceChildren(label,link);
    }catch(e){
      if(!alive||v!==version||!root.contains(box))return;
      if(e.message==='expired'||e.message==='scope')return deny();
      box.textContent='현재 BYD 담당자 연락처를 불러올 수 없습니다.';
    }
  }
  function inquiry(row){
    if(!submit){
      const item=say('관리자 미리보기에서는 문의를 접수할 수 없습니다.');
      showContact(item);return;
    }
    const value=row&&/^[A-Z0-9]{6,17}$/.test(row.vin)?row.vin:'';
    const item=say(demo?'체험용 문의입니다. 실제로 전송되지 않습니다.':'등록된 휴대폰 번호로 회신드립니다. 문의 기록은 처리 완료 후 90일간 보관합니다.',
      `<form class="dc-inquiry" autocomplete="off">
      <label>차대번호 전체 (선택)<input name="vin" autocapitalize="characters" pattern="[A-Za-z0-9]{6,17}" minlength="6" maxlength="17" value="${esc(value)}" placeholder="차량 관련 문의만 입력"></label>
      <label>문의 내용<textarea name="message" rows="3" maxlength="500" required placeholder="개인정보를 제외하고 입력해 주세요."></textarea></label>
      <div class="dc-row"><small>0 / 500</small><button class="dc-primary">${demo?'접수 체험':'문의 접수'}</button></div>
      <div class="dc-error" role="status"></div></form>`);
    showContact(item);
    const f=item.querySelector('form'),msg=f.elements.message,err=f.querySelector('.dc-error');
    let requestId=crypto.randomUUID(),previous='';
    msg.oninput=()=>{f.querySelector('small').textContent=msg.value.length+' / 500';};
    if(!canPlan())msg.focus({preventScroll:true});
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
    const quantity=canPlan()&&/대수|물량|수량|건수|얼마나/.test(query);
    const intent=question(quantity?query.replace(/얼마나/g,'몇 대').replace(/얼마인가요/g,'몇 대인가요'):query);
    if(/테슬라|tesla/i.test(text)||(brand==='BYD'&&/(?:\bzeekr\b|지커)/i.test(text))||
       (brand==='ZEEKR'&&/(?:\bbyd\b|비야디|비와이디)/i.test(text))){
      return say('현재 '+brandNames[brand]+' 차량만 조회합니다. '+(brands.length>1?'상단에서 브랜드를 변경해 주세요.':'담당자에게 조회 권한을 확인해 주세요.'));
    }
    if(canPlan()&&/(?:담당|매니[저져]|문의처|고객센터|상담원)/.test(query)&&
       !/기사|운전자|운전원|차주|딜러|고객사|운임|정산|요금|금액|비용|단가|가격|매입|매출|개인정보|비밀번호/.test(query.replace(/\s/g,''))){
      planner.reset();return inquiry();
    }
    if(canPlan()&&!['private','contact'].includes(intent.kind)&&isPlanQuestion(query,planner.last()))return planner.run(query);
    planner.reset();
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
    if(b.hasAttribute('data-plan-table')&&canPlan()){
      append('BYD 출고 예정표',true);planner.run({filters:{},view:'summary',sheetOnly:true});
    }
    if(b.hasAttribute('data-date'))showDate();
    if(b.hasAttribute('data-plan-vin')&&canPlan())planVin();
    if(b.hasAttribute('data-contact'))inquiry();
  };
  clear(brands.length===1?brands[0]:initial);
  return {ask,choose:clear,dispose(){alive=false;version++;root.onclick=null;root.replaceChildren();}};
}
