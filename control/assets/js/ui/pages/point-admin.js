import {workspaceRpc} from '../../core/supabase-session.js';
import {state} from '../../core/data.js';
import {esc,exportXlsx} from '../../core/utils.js';
export const pointCall=(op,month,data={})=>workspaceRpc('mm_shop_admin',{p:{op,month,...data}});
export const routeName=r=>r==='cash'?'정산금':r==='points'?'구매 포인트':'선택 대기';
const tiers={S:130,A:120,B:110,C:105,D:100,F:100,N:100};
const label=g=>g==='N'?'미평가':g;
const n=v=>Number(v).toLocaleString('ko-KR');
const when=t=>t?new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'';
const states={requested:'신청',ready:'수령 대기',received:'수령',returning:'반품 요청',returned:'반품 완료',cancelled:'취소'};
const actions={item:'품목 승인·수정',launch:'운영 개시',stop:'적립 중지',toggle:'교환 상태 변경',ready:'수령 준비',refund:'반품 승인',deny:'반품 반려',cancel:'신청 취소',buy:'신청',choose:'수령 방식 선택',approve:'정산 승인',return:'반품 요청',receive:'수령 확인'};
const table=(cols,rows)=>'<div class="rw-table"><table><thead><tr>'+cols.map(k=>'<th>'+k+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const button=(op,name,attr='')=>'<button type="button" class="btn" data-pt="'+op+'" '+attr+'>'+name+'</button>';
const number=(key,value,min,max)=>'<input required type="number" name="'+key+'" min="'+min+'" max="'+max+'" step="1" value="'+(value??'')+'" aria-label="'+key+'">';
const sum=(rows,k)=>rows.reduce((a,x)=>a+(x[k]||0),0);
const kst=(d,m)=>d&&new Date(d).toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'}).startsWith(m);
async function loadGrades(month,signal,progress){
 const [{readScorePeriod},{readWorkspace},{evaluate},{evaluationMonthRange},{installDirectoryLinks}]=await Promise.all([
  import('../../core/supabase-cloud.js'),import('../../core/workspace-transfer.js'),import('../../core/evaluation.js'),
  import('../../core/evaluation-period.js'),import('../../core/driver-directory.js')]);
 const call=(name,args={})=>workspaceRpc(name,args,{signal});
 const links=await call('tms_directory_review',{p_action:'links'});
 const data=await readScorePeriod(evaluationMonthRange(month),{signal,progress,rpc:workspaceRpc});
 const master=await readWorkspace({manifest:()=>call('tms_workspace_manifest'),page:args=>call('tms_workspace_page_fast',args)},
  {stores:['drivers','assignments','incidents','equipment'],pageSize:1500,signal});
 const current=master.manifest;
 if(!['drivers','assignments','incidents','equipment'].every(k=>master.loadedStores.includes(k))||current.profile?.role!=='admin'||current.revision!==data.revision||current.baseImportId!==data.baseImportId||current.profile?.id!==data.profile?.id||current.profile?.accessRevision!==data.profile?.accessRevision)throw Error('조회 중 원장 또는 권한이 변경됐습니다. 다시 조회하세요.');
 signal.throwIfAborted();installDirectoryLinks(links);
 const result=evaluate({from:data.from,to:data.to,data:{...state,...data.records,...master.records,transportHistory:[]}});
 const map=new Map();
 for(const r of result.results)if(r.driverId&&(r.count||r.usage.checked)&&r.grade in tiers)map.set(r.driverId,map.has(r.driverId)?'N':r.grade);
 return map;
}

export function pointPanel(panel,b,s,tab,reload){
 const month=b.month.slice(0,7),$=k=>panel.querySelector(k),all=k=>[...panel.querySelectorAll(k)];
 if(!s){panel.innerHTML='<p>포인트 자료를 가져오지 못했습니다. 다시 조회하세요.</p>'+button('retry','다시 조회');$('button').onclick=()=>reload();return;}
 const byId=new Map(b.people.map(x=>[x.id,x]));
 const person=id=>[byId.get(id)?.name||'명부 확인',byId.get(id)?.plate].filter(Boolean).join(' · ');
 const top='<p role="status" data-shop-msg></p>';
 const status=text=>{if(panel.isConnected)$('[data-shop-msg]').textContent=text;};
 async function send(op,data,question){
  if(!panel.isConnected||panel.inert||!confirm(question))return;
  const note=prompt('처리 근거를 입력하세요. 개인정보는 제외합니다.');if(note===null)return;
  if(note.trim().length<2||note.length>140){status('처리 근거는 2~140자로 입력하세요.');return;}
  panel.inert=true;
  try{await pointCall(op,month,{...data,note});if(panel.isConnected)await reload(actions[op]+' 완료');}
  catch(e){status((e.message||'처리 결과를 확인하지 못했습니다.')+' 처리 전 새로 조회하세요.');}
  finally{panel.inert=false;}
 }
 if(tab==='store'){
  panel.innerHTML=top+'<h3>용품 관리 · 현재 '+(s.open?'신청 가능':'신청 중지')+'</h3>'+
   '<p>가격은 1개 기준입니다. 가용 재고는 이미 신청된 수량을 제외한 잔량입니다. 공급가와 실재고를 확인한 뒤 개별 품목을 승인하세요. 필수 보호구는 항상 무상이며 앱 중지·품절 시에도 직접 지급합니다.</p>'+
   button('toggle',s.open?'신규 신청 일시 중지':'신규 신청 재개')+
   s.items.map(x=>'<details><summary>'+esc(x.category+' · '+x.name)+' · '+n(x.price)+' P · '+n(x.stock)+'개 · '+(x.enabled?'승인':'미승인')+'</summary><form data-sku="'+x.id+'">'+
   '<label>개당 공급가(원) '+number('cost',x.cost,0,10000000)+'</label><label>교환 P '+(x.price?number('price',x.price,1,10000000):'0 P')+'</label><label>가용 재고 '+number('stock',x.stock,0,100000)+'</label><label><input type="checkbox" name="enabled" '+(x.enabled?'checked':'')+'> 품목 승인</label><button class="btn">확인 후 저장</button></form></details>').join('');
  $('[data-pt=toggle]').onclick=()=>send('toggle',{rev:s.rev},s.open?'기존 신청은 유지하고 신규 신청을 중지할까요?':'승인된 품목의 신규 신청을 재개할까요?');
  for(const f of all('[data-sku]'))f.onsubmit=e=>{
   e.preventDefault();const x=s.items.find(t=>t.id===+f.dataset.sku),fd=new FormData(f);
   const val={id:x.id,rev:x.rev,price:Number(fd.get('price')),stock:+fd.get('stock'),cost:+fd.get('cost'),enabled:fd.has('enabled')};
   send('item',val,x.name+' · '+n(val.price)+' P · 가용 '+val.stock+'개 · '+(val.enabled?'승인':'중지')+' 처리할까요?');
  };
  return;
 }
 if(tab==='orders'){
  panel.innerHTML=top+'<h3>용품 신청 · 현장 수령</h3><p>조회 월에 처리한 주문과 미처리 건을 함께 표시합니다. 실물 전달 시 기사가 앱에서 수령 확인합니다. 반품품의 재사용 여부는 직접 확인하세요.</p>'+
   (s.orders.length?table(['번호·신청일','기사·차량','품목','사용 P','상태','처리'],s.orders.map(x=>{
    const action=(op,title)=>button(op,title||actions[op],'data-order="'+x.id+'"');
    const ops=x.state==='requested'?action('ready')+action('cancel'):x.state==='ready'?action('cancel'):x.state==='returning'?action('refund','반품·재입고')+action('discard','반품·재입고 제외')+action('deny'):'';
    return ['#'+x.id+' · '+when(x.at_time),esc(person(x.person)),esc(x.name),n(x.price),states[x.state],ops];
   })):'<p>처리할 주문이 없습니다.</p>');
  for(const btn of all('[data-order]'))btn.onclick=()=>{
   const x=s.orders.find(t=>t.id===+btn.dataset.order),op=btn.dataset.pt;
   send(op==='discard'?'refund':op,{id:x.id,rev:x.rev,restock:op==='refund'},'#'+x.id+' '+x.name+' · '+btn.textContent+' 처리할까요?');
  };
  return;
 }
 if(tab==='reconcile'){
  const a=s.members,flows=s.flows,active=a.filter(x=>x.weeks).length,loyal=a.filter(x=>x.weeks>=s.weeks).length;
  const totals=['opening','issued','reserved','refunded','closing'].map(k=>sum(flows,k));
  const ok=flows.every(x=>x.opening+x.issued-x.reserved+x.refunded===x.closing&&x.closing>=0)&&a.every(x=>!x.approved||x.earned===x.total);
  const rows=a.map(x=>[person(x.person),label(x.grade),x.pct,x.weeks,x.earned,routeName(x.route),x.route==='cash'?x.total||0:0,x.route==='points'?x.total||0:0,when(x.approved),when(x.paid)]);
  const heads=['기사·차량','전월 등급','적립률 %','활동 주','월 적립 P','수령 선택','정산금 승인(원)','구매 P 발행','승인일','처리일'];
  const flowHeads=['기사·차량','기초 P','발행 P','구매 신청 P','환급 P','기말 P'];
  const movements=flows.map(x=>[person(x.person),x.opening,x.issued,x.reserved,x.refunded,x.closing]);
  const orders=s.orders.filter(x=>[x.at_time,x.received,x.returned,x.cancelled].some(d=>kst(d,month)));
  panel.innerHTML=top+'<h3>'+month+' 월말 대조 · '+(ok?'합계 일치':'차이 확인 필요')+'</h3>'+
  '<p>참여 대상 '+a.length+'명 · 활동 '+active+'명 ('+(a.length?Math.round(active/a.length*100):0)+'%) · 목표 주 수 충족 '+loyal+'명 · 수령 방식 미선택 '+a.filter(x=>x.earned&&!x.route).length+'명</p>'+
  '<p>실제 처리 월 기준 · 이체 확인 '+n(s.cashPaid)+'원 · 출고 공급가 '+n(s.costOut)+'원 · 반품 재입고 공급가 '+n(s.costIn)+'원</p>'+
  '<p>구매 P · 기초 '+n(totals[0])+' + 발행 '+n(totals[1])+' − 신청 '+n(totals[2])+' + 환급 '+n(totals[3])+' = 기말 '+n(totals[4])+'</p>'+
  button('export','월 정산 대조표 엑셀')+'<h3>적립 월 기준</h3>'+table(heads,rows.map(r=>r.map(v=>esc(String(v)))))+'<h3>구매 포인트 거래 월 기준</h3>'+table(flowHeads,movements.map(r=>r.map(v=>esc(String(v)))))+
  '<details><summary>처리 이력 · 최근 100건</summary>'+s.audit.map(r=>'<p>'+esc(when(r.at_time)+' · '+(actions[r.action]||r.action)+' · '+(r.person?person(r.person):'')+' '+(r.note||'')+' '+JSON.stringify(r.info))+'</p>').join('')+'</details>';
  $('[data-pt=export]').onclick=()=>exportXlsx({'적립월 정산':[heads,...rows],'구매P 흐름':[flowHeads,...movements,['합계',...totals]],
   '월말 재고 조회시점':[['품목','구분','가용 수량','교환 P','공급가 원','승인 여부','조회 시각'],...s.items.map(x=>[x.name,x.category,x.stock,x.price,x.cost,x.enabled?'예':'아니오',when(new Date())])],
   '실제 처리월':[['월','이체 확인 원','출고 공급가','재입고 공급가','순출고 공급가'],[month,s.cashPaid,s.costOut,s.costIn,s.costOut-s.costIn]],
   '용품 수불':[['신청 번호','기사·차량','품목','신청일','사용 P','신청 시 공급가','상태','수령일','반품일','취소일','재입고'],...orders.map(x=>[x.id,person(x.person),x.name,when(x.at_time),x.price,x.cost,states[x.state],when(x.received),when(x.returned),when(x.cancelled),x.restocked?'예':''])]},
   '기사 리워드 대조표 '+month+'.xlsx');
  return;
 }
 const people=b.people.filter(r=>r.eligible);
 const previous=new Date(Date.parse(s.month)-86400000).toISOString().slice(0,7);
 panel.innerHTML=top+'<h3>'+month+' · '+(s.stop?'적립 중지':s.start?'운영 중':'개시 전')+'</h3>'+
  '<p>전체 월 예산 '+n(s.budget||0)+'원 · 지급일 '+(s.due||'미정')+' · 승인 재고 '+s.items.filter(i=>i.enabled&&i.stock&&i.price>0).length+'종 · 신청 '+(s.open?'가능':'중지')+'</p>';
 if(s.start){
  panel.insertAdjacentHTML('beforeend','<p>개시 '+when(s.start)+' · '+s.members.length+'명 · 기본 예산 확보 '+n(s.reserve)+'원 · 월 첫 활동 '+n(s.first)+' P · '+s.weeks+'주 참여 '+n(s.repeat)+' P</p><p>'+Object.keys(tiers).map(g=>label(g)+' '+s.rates[g]+'%').join(' · ')+'</p>'+
   (s.stop?'중지 '+when(s.stop):month===s.current.slice(0,7)?button('stop','이번 달 적립 종료'):'적립 기간 종료')+'<p>참여 현황과 기사별 수령 방식은 월말 대조에서 확인하세요.</p>');
  const stop=$('[data-pt=stop]');if(stop)stop.onclick=()=>send('stop',{rev:s.rev},'이번 달 적립을 종료하면 이번 달에는 재개할 수 없습니다. 기존 정산·교환은 유지합니다. 종료할까요?');return;
 }
 if(month!==s.current.slice(0,7))return;
 panel.insertAdjacentHTML('beforeend','<p>① 적립 기준과 월 상한 설정 → ② 월 예산·지급일 저장 → ③ 품목 승인 → ④ 전월 등급과 참여 대상 검토 → ⑤ 이번 달 개시</p>'+
 '<form data-program><div class="rw-rules">'+Object.entries(tiers).map(([g,pct])=>'<label>'+label(g)+' 적립률 % '+(g==='N'?'100':number(g,pct,100,200))+'</label>').join('')+
 '<label>월 첫 활동 P '+number('first',1000,0,100000)+'</label><label>목표 주 수 '+number('weeks',3,2,5)+'</label><label>목표 달성 P '+number('repeat',3000,0,100000)+'</label></div>'+
 '<p>활성 업무의 건별 금액에 등급률을 반영하고, 월 첫 활동과 서로 다른 주의 참여 보너스를 더한 뒤 일·월 한도를 적용합니다. 별도 목표·제안은 잔여 예산 안에서만 승인됩니다.</p>'+
 button('grade',previous+' 기사 평가 가져오기')+'<p data-grade-status>전월 실적이 없으면 미평가 100%를 적용합니다. 평가 조회 후 확정 등급을 검토하세요.</p>'+
 '<input type="search" placeholder="기사·차량 검색" aria-label="참여 기사 검색">'+button('all','검색 결과 선택')+button('none','전체 해제')+
 '<p data-total></p><label><input type="checkbox" required name="confirmed"> 이번 달 명단, 등급과 예산 및 품목을 확인했습니다. 개시 후 명단·적립 기준은 다음 달부터 변경합니다.</label><button class="btn btn-primary">이번 달 적립 및 용품 신청 개시</button>'+
 table(['참여','기사·차량','전월 등급 확인'],people.map((x,i)=>['<input type="checkbox" data-person="'+i+'" aria-label="'+esc(x.name)+' 참여">',esc(person(x.id)),'<select aria-label="'+esc(x.name)+' 등급">'+['N','S','A','B','C','D','F'].map(k=>'<option value="'+k+'">'+label(k)+'</option>').join('')+'</select>']))+'</form>');
 const form=$('form'),boxes=all('[data-person]'),list=()=>boxes.filter(x=>x.checked).map(x=>({person:people[x.dataset.person].id,grade:x.closest('tr').querySelector('select').value}));
 const stats=()=>{const c=list().length,total=c*s.cap;$('[data-total]').textContent=c+'명 × 월 '+n(s.cap)+' P = '+n(total)+'원 확보 · '+(total>(s.budget||0)?'예산 부족':'잔여 '+n(s.budget-total)+'원');};
 form.onchange=stats;stats();
 $('input[type=search]').oninput=e=>{for(const x of boxes)x.closest('tr').hidden=!person(people[x.dataset.person].id).includes(e.target.value.trim());};
 $('[data-pt=all]').onclick=()=>{for(const x of boxes)if(!x.closest('tr').hidden)x.checked=true;stats();};
 $('[data-pt=none]').onclick=()=>{for(const x of boxes)x.checked=false;stats();};
 const grade=$('[data-pt=grade]'),progress=$('[data-grade-status]');
 let checked=false,ctrl;
 grade.onclick=async()=>{
  if(ctrl){ctrl.abort();return;}
  ctrl=new AbortController();grade.textContent='조회 취소';progress.textContent='전월 평가 조회 중';
  try{
   const map=await loadGrades(previous,ctrl.signal,p=>{if(!panel.isConnected)ctrl.abort();progress.textContent='전월 운송 조회 중 '+n(p.loaded)+'건';});
   if(!panel.isConnected)return;
   let count=0;
   for(const x of boxes){const g=map.get(people[x.dataset.person].id)||'N';x.closest('tr').querySelector('select').value=g;if(g!=='N')count++;}
   checked=true;progress.textContent=previous+' 운영 배차와 평가 기준 적용 '+count+'명 · 미평가 '+(boxes.length-count)+'명. 보류·중복은 개시 전 대조하세요.';
  }catch(e){progress.textContent='조회 중단 · '+e.message;}
  finally{ctrl=null;grade.textContent=previous+' 기사 평가 가져오기';}
 };
 form.onsubmit=e=>{
  e.preventDefault();const f=new FormData(form),members=list();
  if(ctrl||!members.length||members.length*s.cap>s.budget||!s.budget||!s.due||!s.items.some(i=>i.enabled&&i.stock>0&&i.price>0)){status('전월 조회 완료, 참여자, 예산, 지급일과 승인 재고를 확인하세요.');return;}
  const rates=Object.fromEntries(Object.keys(tiers).map(g=>[g,g==='N'?100:+f.get(g)]));
  const summary=Object.keys(tiers).map(g=>label(g)+' '+members.filter(x=>x.grade===g).length+'명').join(' · ');
  send('launch',{rev:s.rev,policy:s.policy,budgetVer:s.budgetVer,members,rates,first:+f.get('first'),weeks:+f.get('weeks'),repeat:+f.get('repeat'),confirm:true},
   (checked?'전월 평가 조회 후 선택':'전월 평가 자동 조회 없이 수동 확인')+' · '+members.length+'명\n'+summary+'\n기본 한도 '+n(members.length*s.cap)+'원 · 확인 즉시 해당 월 적립과 신청을 시작할까요?');
 };
}
