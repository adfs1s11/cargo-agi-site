import {esc} from '../core/utils.js';
const labels={manual:'수기 오더',reverse:'역탁송',recover:'회수',special:'특장작업'};
export const isSplit=r=>!!r.routeKind&&r.routeKind!=='manual';
export function legLabel(r){
 if(!r.routeKind)return '';
 return (r.orderNo?r.orderNo+' · ':'')+labels[r.routeKind]+(isSplit(r)?' '+r.leg+'/'+r.routeCount+'구간':'');
}
export function orderMatch(r,query){
 const tokens=query.trim().split(/[\s,]+/);
 return tokens.every(s=>/^\d+-[1-3]$/.test(s))?tokens.includes(r.orderNo):null;
}
export function pathText(r){return (r.origin?r.origin+' → ':'')+(r.destination||'도착지 미입력');}
export function routeTools(){
 return '<div class="kv-tools"><div class="kv-new"><button type="button" class="btn btn-primary" data-route="manual">＋ 수기 오더</button>'+
 ['reverse','recover','special'].map((key,i)=>'<button type="button" class="btn" data-route="'+key+'">'+labels[key]+' <small>'+[2,1,3][i]+'구간</small></button>').join('')+
 '</div><span data-route-help role="status">차량을 체크하거나 원하는 운송 유형을 먼저 누르세요.</span>'+
 '<div class="kv-state"><select aria-label="선택 오더 상태 변경" data-edit-state><option value="">상태 변경</option><option value="transit">운송 시작</option><option value="completed">배송 완료</option><option value="pending">미배차로 해제</option><option value="hold">보류</option></select><button class="btn btn-sm" type="button" data-do="state">적용</button></div></div>';
}
function blocked(r){
 if(r.source?.carriedTo)return '이월된 원본입니다. 이월 후 배차를 확인하세요.';
 if(isSplit(r)||Number(r.leg||1)!==1)return '이미 구간이 지정된 오더입니다.';
 if(r.trip||r.status==='transit'||r.status==='completed')return '출발·완료 차량은 변경할 수 없습니다.';
 if(r.draft)return '편성 세트를 먼저 해제하세요.';
 if(r.assignment||r.resourceId||r.status==='assigned')return '기사가 배정된 차량입니다. 배정 해제 여부를 확인하세요.';
 if(r.status!=='pending')return '미배차 상태인 차량만 변경할 수 있습니다.';
 return '';
}
export function chooseRoute(view,kind,day,all,selection,send,done){
 const open=rows=>routeDialog(view,kind,day,rows,send,done);
 if(kind==='manual'||selection.length===1&&!blocked(selection[0]))return open(selection);
 const el=document.createElement('dialog');el.className='kgm-workspace kgm-dialog kv-picker';
 const hint=selection.length===1?blocked(selection[0]):selection.length?'여러 대가 선택돼 있습니다. 한 대씩 처리하세요.':'차대번호나 도착지로 차량 한 대를 선택하세요.';
 el.innerHTML='<div class="kroute-title"><h2>'+labels[kind]+' · 차량 선택</h2><button type="button" class="btn" data-dismiss>닫기</button></div>'+
 '<p role="status">'+esc(hint)+'</p><input class="input" autofocus type="search" aria-label="구간 차량 검색" placeholder="차대번호 · 차종 · 출발지 · 도착지"><div data-count></div><div data-choices></div>';
 view.append(el);
 const find=s=>el.querySelector(s),input=find('input'),list=find('[data-choices]');
 const close=()=>{el.close();el.remove()};
 find('[data-dismiss]').onclick=close;el.oncancel=e=>{e.preventDefault();close()};
 const selected=new Set(selection.map(r=>r.id));
 const choices=all.slice().sort((a,b)=>Number(selected.has(b.id))-Number(selected.has(a.id))||Number(!!blocked(a))-Number(!!blocked(b)));
 function paint(){
  const terms=input.value.trim().toUpperCase().split(/[\s,]+/).filter(Boolean);
  const visible=choices.filter(r=>!terms.length||terms.some(t=>[r.chassis,r.model,r.origin,r.destination,r.orderNo].join(' ').toUpperCase().includes(t)));
  find('[data-count]').textContent=day+' · '+visible.length+'건 중 변경 가능 '+visible.filter(r=>!blocked(r)).length+'건';
  list.innerHTML=visible.map((r,i)=>'<button type="button" data-pick="'+i+'" '+(blocked(r)?'disabled':'')+'><b>'+esc(r.model)+' · '+esc(r.chassis)+'</b><span>'+esc(pathText(r))+'</span><small>'+esc(blocked(r)||'선택 →')+'</small></button>').join('')||'<p>일치하는 차량이 없습니다.</p>';
  list.onclick=e=>{const b=e.target.closest('[data-pick]');if(!b||b.disabled)return;const r=visible[+b.dataset.pick];close();open([r]);};
 }
 input.oninput=paint;paint();el.showModal();
}
export function routeDialog(view,kind,day,rows,send,done){
 const manual=kind==='manual',special=kind==='special',r=rows[0],n=special?3:kind==='reverse'?2:1,factory='KGM공장';
 if(!manual){
  if(rows.length!==1)throw Error('경로를 변경할 미편성 차량 한 대만 선택하세요.');
  if(r.draft||r.status!=='pending'||r.resourceId||r.assignment||r.source?.carriedTo||isSplit(r)||Number(r.leg||1)!==1)
   throw Error('편성·배정 전인 1구간만 가능합니다. 기존 세트나 배정을 먼저 확인하세요.');
 }
 const el=document.createElement('dialog');el.className='kgm-dialog kgm-workspace kroute';
 const input=(name,label,val='',type='text',required=true,max=300)=>'<label>'+label+'<input class="input" name="'+name+'" type="'+type+'" maxlength="'+max+'" value="'+esc(val||'')+'" '+(required?'required':'')+'></label>';
 const defaultShowroom=r?.origin&&!/^(KGM)?(평택)?(공장|출고장)$/.test(r.origin.replace(/\s/g,''))?r.origin:r?.destination;
 const fields=manual?
 input('model','차종',null,'text',true,20)+input('chassis','차대번호 5~6자리 또는 VIN',null,'text',true,17)+input('origin','출발지',factory)+input('destination','도착지')+
 input('customer','매출처','쌍용','text',true,120)+input('customerName','고객명 (선택)','','text',false,120)+input('region','지역 코드 (선택)','','text',false,80)+input('color','색상 (선택)','','text',false,80)+input('releaseDate','출고일 (선택)','','date',false)+input('releaseTime','출고 시간 (선택)','','time',false)
 :special?input('shop','특장업체')+input('destination','최종 고객 · 전시장 또는 용품점',r.destination):input('showroom','전시장',defaultShowroom);
 el.innerHTML=`<form><div class="kroute-title"><div><small>KGM · ${esc(day)}</small><h2>${labels[kind]} ${manual?'생성':'경로 설정'}</h2></div><button class="btn" type="button" data-dismiss>닫기</button></div>
 ${manual?'':'<p class="kroute-original"><b>'+esc(r.model)+' · '+esc(r.chassis)+'</b>　기존 '+esc(pathText(r))+' · '+esc(r.region||'코드 미등록')+'</p>'}
 <div class="kroute-fields">${fields}</div>
 <h3>운송일과 경로 확인</h3>
 ${Array.from({length:n},(_,i)=>'<div class="kroute-leg"><b>'+(i+1)+'구간</b><input class="input" type="date" required aria-label="'+(i+1)+'구간 운송일" data-leg value="'+day+'" min="'+day+'" '+(!i?'readonly':'')+'><span data-path></span></div>').join('')}
 <p>${manual?'선택일에 미배차 오더를 생성합니다.':('기타 권역으로 변경합니다. 기존 1건의 경로를 수정하고 '+(n===1?'추가 오더는 만들지 않습니다.':(n-1)+'건을 추가합니다.'))}
 ${manual?'':kind==='recover'?'회수 차량은 고객 문자에서 제외됩니다.':'최종 고객 배송 구간만 출문 문자를 승인할 수 있습니다. 기존 출문 기록이 있거나 고객 도착지가 바뀌면 발송을 보류합니다.'}</p>
 ${input('note',manual?'비고 (선택)':'변경 사유 (선택)','','text',false,500)}
 <div role="alert" class="kgm-error"></div><button type="submit" class="btn btn-primary">${manual?'수기 오더 생성':n===1?'회수 경로로 변경':n+'구간으로 변경 · '+(n-1)+'건 추가'}</button></form>`;
 view.append(el);
 const f=el.querySelector('form'),dates=[...el.querySelectorAll('[data-leg]')],paths=[...el.querySelectorAll('[data-path]')];
 let saving=false,last='',request;
 function preview(){
  const a=Object.fromEntries(new FormData(f));
  const stops=manual?[a.origin,a.destination]:special?[factory,a.shop,factory,a.destination]:kind==='reverse'?[a.showroom,factory,a.showroom]:[a.showroom,factory];
  for(let i=0;i<n;i++){
   paths[i].textContent=(stops[i]?.trim()||'출발지 입력')+' → '+(stops[i+1]?.trim()||'도착지 입력');
   if(i)dates[i].min=dates[i-1].value||day;
  }
  return {...a,kind,day,days:dates.map(x=>x.value),...(!manual?{id:r.id,revision:r.revision}:{})};
 }
 const close=()=>{el.close();el.remove()};
 el.querySelector('[data-dismiss]').onclick=close;
 el.oncancel=e=>{e.preventDefault();if(!saving)close()};
 f.oninput=preview;f.onchange=preview;
 f.onsubmit=async e=>{
  e.preventDefault();if(saving)return;
  const data=preview(),raw=JSON.stringify(data);
  if(!f.reportValidity()||!confirm(labels[kind]+' · '+data.days.map((date,i)=>date+' '+paths[i].textContent).join('\n')+'\n저장할까요? 기사 배정이나 문자 발송은 하지 않습니다.'))return;
  if(raw!==last){request=crypto.randomUUID();last=raw}
  saving=true;f.inert=true;
  const msg=f.querySelector('[role=alert]');msg.textContent='배차 대조 및 저장 중…';
  try{
   const result=await send({...data,request});close();await done(labels[kind]+' 저장 완료',result,data);
  }catch(error){msg.textContent=error.message||'저장 결과 확인 필요';msg.scrollIntoView({block:'nearest'});}
  finally{saving=false;f.inert=false}
 };
 preview();el.showModal();
}
