import {validVin} from './domain.js';

import {turn,sortTurns,isMissing,division} from './turn-list.js';
export function inView(sheet,r){
  return (!sheet.dataset.turn||sheet.dataset.turn===turn(r))&&(!sheet.dataset.division||sheet.dataset.division===division(r));
 }
const stage=r=>r.arrivedAt?'':r.departedAt?'arrive':r.gate?'':'depart';
const yard=r=>String(r.origin||'').trim();
const dest=r=>String(r.destination||'').trim();
const key=(r,a)=>JSON.stringify([division(r),turn(r),a==='depart'?yard(r):dest(r)]);
const name=r=>[division(r),turn(r),yard(r)||'출발지 미등록', '→',dest(r)||'도착지 미등록',r.vin||r.model||'번호 없음'].join(' ');
const node=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;return el};
const pending=r=>validVin(r.vin)&&!r.vinCheckedAt;
export function remember(host){
 const sheet=host.querySelector('.run-sheet');
 return {division:sheet?.dataset.division,turn:sheet?.dataset.turn,only:sheet?.dataset.only==='1',q:host.querySelector('.yard-list input')?.value,
  open:host.querySelector('.yard-find')?.open,unknown:host.querySelector('.yard-tabs button:last-child')?.ariaPressed==='true'};
}
export function mountCarrier(host,rows,state,report,enabled){
 if(!rows.length)return;
 const sheet=host.querySelector('.run-sheet'),finder=sheet.querySelector('#find-vehicles');
 const panel=node('div',''),dock=node('div','');
 panel.className='carrier-panel';dock.className='carrier-dock';
 panel.innerHTML='<div class="carrier-divisions"></div><div class="carrier-turns"></div><div class="carrier-progress"></div><button type="button" data-only>미확인만 보기</button><span role="status"></span>';
 dock.innerHTML='<button type="button" data-overview>모아보기</button><button type="button" data-next>다음 차량 촬영</button><button type="button" data-group="depart">일괄 출발</button><button type="button" data-group="arrive">일괄 도착</button>';
 finder.before(panel);sheet.append(dock);
 const search=finder.querySelector('input'),only=panel.querySelector('[data-only]');
 if(search){
  search.value=state.q||'';
  if(state.unknown)finder.querySelector('.yard-tabs button:last-child').click();
  finder.querySelector('details').open=state.open!==false;
 }
 const turns=['',...[...new Set(rows.map(turn))].sort(sortTurns)];
 sheet.dataset.turn=turns.includes(state.turn)?state.turn:'';
 sheet.dataset.only=state.only?'1':'0';
 const kinds=['',...new Set(rows.map(division))];
 sheet.dataset.division=kinds.includes(state.division)?state.division:'';
 const byKind=r=>!sheet.dataset.division||division(r)===sheet.dataset.division;
 const inTurn=r=>inView(sheet,r);
 const visible=r=>inTurn(r)&&(sheet.dataset.only==='0'||!r.vinCheckedAt);
 function paint(){
  panel.querySelectorAll('[data-kind]').forEach(b=>b.setAttribute('aria-pressed',String(sheet.dataset.division===b.dataset.kind)));
  for(const b of panel.querySelectorAll('[data-filter]')){
   const t=b.dataset.filter,n=rows.filter(r=>byKind(r)&&(!t||turn(r)===t)).length;
   b.hidden=!n;b.textContent=(t||'전체')+' '+n;
  }
  const list=rows.filter(inTurn),done=list.filter(r=>r.vinCheckedAt).length;
  const tabs=finder.querySelectorAll('.yard-tabs button');
  if(tabs.length===2){
   tabs[0].textContent='전체 '+list.filter(visible).length;
   tabs[1].textContent='위치 미등록 '+list.filter(r=>visible(r)&&isMissing(r)).length;
  }
  panel.querySelector('.carrier-progress').textContent='실차 확인 '+done+' / '+list.length+'대 · 미확인 '+(list.length-done)+'대 · 도착 '+list.filter(r=>r.arrivedAt).length+'대';
  only.setAttribute('aria-pressed',String(sheet.dataset.only==='1'));
  panel.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(sheet.dataset.turn===b.dataset.filter)));
  sheet.querySelectorAll('[data-row]').forEach(c=>c.hidden=!visible(rows[+c.dataset.row]));
  panel.querySelector('[role=status]').textContent=list.some(visible)?'':'미확인 차량이 없습니다.';
  search?.dispatchEvent(new Event('input'));
  dock.querySelectorAll('[data-group]').forEach(b=>{
   b.disabled=!enabled||!list.some(r=>stage(r)===b.dataset.group);
  });
 }
 if(kinds.length>2)for(const kind of kinds){
  const b=node('button',(kind||'전체 배차')+' '+rows.filter(r=>!kind||division(r)===kind).length);
  b.type='button';b.dataset.kind=kind;
  b.onclick=()=>{sheet.dataset.division=kind;panel.querySelector('[data-filter=""]').click()};
  panel.querySelector('.carrier-divisions').append(b);
 }
 for(const t of turns){
  const b=node('button',(t||'전체')+' '+rows.filter(r=>!t||turn(r)===t).length);
  b.type='button';b.dataset.filter=t;b.onclick=()=>{sheet.dataset.turn=t;finder.querySelector('details').open=true;sheet.querySelector('#vin').value='';sheet.querySelector('#vin').dispatchEvent(new Event('input'));paint()};
  panel.querySelector('.carrier-turns').append(b);
 }
 only.onclick=()=>{sheet.dataset.only=sheet.dataset.only==='1'?'0':'1';paint()};
 dock.querySelector('[data-overview]').onclick=()=>{
  finder.querySelector('details').open=true;
  panel.scrollIntoView({block:'start'});
 };
 dock.querySelector('[data-next]').onclick=()=>{
  const shoot=sheet.querySelector('#shoot');
  shoot.scrollIntoView({block:'center'});shoot.click();
 };
 dock.querySelectorAll('[data-group]').forEach(b=>b.onclick=()=>{
  const action=b.dataset.group;
  choose(rows.filter(r=>inTurn(r)&&stage(r)===action),action,report);
 });
 paint();
}
function choose(list,action,report){
 const box=node('dialog',''),depart=action==='depart';
 box.className='carrier-choice';
 box.append(node('h2',depart?'회전·출발지별 출발':'회전·도착지별 도착'),node('p','검색·미확인 필터와 관계없이 해당 회전의 운행 대상을 표시합니다. 실제 차량만 선택하세요.'));
 const groups=new Map();
 for(const r of list){
  if(turn(r)==='회전 미지정'||!yard(r)||!dest(r)||!validVin(r.vin)||!r.id||depart&&!r.vinCheckedAt)continue;
  const k=key(r,action);
  if(!groups.has(k))groups.set(k,[]);
  groups.get(k).push(r);
 }
 const excluded=list.length-[...groups.values()].flat().length;
 if(excluded)box.append(node('p','일괄 제외 '+excluded+'대 · 회전, 구간, 차대번호 및 출발 전 실차 확인을 점검하세요.'));
 const close=node('button','닫기');close.onclick=()=>box.close();box.append(close);
 for(const group of groups.values()){
  const first=group[0],field=node('fieldset','');
  field.append(node('legend',division(first)+' · '+turn(first)+' · '+(depart?yard(first):dest(first))+' · '+group.length+'대'));
  if(depart&&new Set(group.map(r=>r.destination)).size>1)field.append(node('p','도착지가 다르면 예정 시각을 함께 입력할 수 없습니다.'));
  const all=node('button','이 그룹 전체 선택'),go=node('button','선택 확인');
  field.append(all);
  const inputs=group.map(r=>{
   const label=node('label',''),c=node('input','');c.type='checkbox';
   label.append(c,node('span',name(r)));field.append(label);return c;
  });
  const picked=()=>group.filter((_,i)=>inputs[i].checked);
  const update=()=>{const n=picked().length;go.disabled=!n;go.textContent=n+'대 '+(depart?'출발':'도착')+' 확인';all.textContent=n===group.length?'전체 해제':'이 그룹 전체 선택'};
  field.onchange=update;all.onclick=()=>{const value=picked().length!==group.length;inputs.forEach(c=>c.checked=value);update()};
  go.onclick=()=>{const items=picked();if(!items.length)return;box.close();report(items,action,true)};
  update();field.append(go);box.append(field);
 }
 box.onclose=()=>box.remove();document.body.append(box);box.showModal();
}
export function tripTitle(items,action,canCheck,batch){
 const depart=action==='depart';
 if(!items.length||items.some(r=>stage(r)!==action)||new Set(items.map(r=>r.id)).size!==items.length)throw Error('배차 상태를 다시 조회하세요.');
 if(batch&&items.some(r=>key(r,action)!==key(items[0],action)))throw Error('같은 회전과 구간을 선택하세요.');
 if(depart&&canCheck&&items.some(pending))throw Error('출발 전 차대번호를 대조하고 실차 확인을 저장하세요.');
 if(depart&&items.some(r=>!validVin(r.vin)||!canCheck)&&!confirm('실차 확인을 저장할 수 없습니다. 배차 담당자와 차량 및 구간을 확인했습니까?'))return '';
 return items.length+'대 '+(depart?'출발':'도착 완료')+' · '+items.map(name).join(' / ');
}
export function unchanged(items,fresh,reserved,action){
 return items.every(r=>fresh.some(x=>x.id===r.id&&!reserved.includes(x.id)&&x.scope===r.scope&&
  x.vin===r.vin&&key(x,'depart')===key(r,'depart')&&dest(x)===dest(r)&&stage(x)===action&&
  !!x.gate===!!r.gate&&x.channel===r.channel&&(action!=='depart'||x.vinCheckedAt)));
}
