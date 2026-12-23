import {settlementIssue,inferredUnit} from "../core/quantity.js";
import {weeklyReport} from './weekly-review.js';
import {partySteps,linkOrderCustomer} from './party-steps.js';
import {directoryOrder} from '../core/directory-sort.js';
import {matchMany} from '../core/multi-search.js';
import {directoryDrivers} from '../core/driver-directory.js';
import {orderCustomer} from '../core/billing-names.js';
import {loadDispatchReview,needsReviewBeforeAssignment,pendingReview,reviewLabels} from '../core/dispatch-review.js';
import {bindFreight} from './freight-statement.js';
import {bindClosingOverview} from './closing-overview.js';
import {state} from '../core/data.js';
import {calculateSettlement,loadSettlementData} from '../core/settlement.js';
import {workspaceRpc,workspaceProfile,workspaceSession} from '../core/supabase-session.js';
import {supabaseReviewBasis,ensureWorkspaceStores} from '../core/supabase-cloud.js';
import {esc,nf,confirmBox} from '../core/utils.js';
import {validDate} from '../core/schedule.js';
import {bindConfirmedExport} from './confirmed-export.js';

const modes={sale:'매출 · 거래처별',driver:'매입 · 기사별',company:'매입 · 소속회사별'};
const options=items=>items.map(([key,name])=>'<option value="'+esc(key)+'">'+esc(name)+'</option>').join('');
const sideOf=mode=>mode==='sale'?'sale':'purchase';
import {openActualReview,actualForClosing,finalBasis} from './actual-review.js';
import {renderClosingQueue} from './closing-queue.js';
export async function renderPartyClosing(body,{month,side='sale',day=''}){
 const panel=document.createElement('section');panel.className='card card-pad'+(side==='sale'?' nt-close':'');body.replaceChildren(panel);
 const admin=workspaceProfile()?.role==='admin';
 const purchase=side==='purchase',partyKind=purchase?'company':'sale';
 const last=new Date(Number(month.slice(0,4)),Number(month.slice(5)),0).getDate();
 panel.innerHTML=`${purchase?partySteps(side,2):'<div class="pd-steps" hidden></div>'}<div data-empty hidden><strong>매출처를 먼저 등록하세요</strong> <a class="btn btn-primary" href="#/sale-parties">매출 거래처 등록</a></div>${purchase?'<h3>기사·소속회사별 매입 마감</h3>':'<p class="nt-help">매출처와 운송 기간을 선택하면 배차판의 운송 건별로 금액을 대조합니다. 공급가는 부가세 별도입니다.</p>'}<div class="form-grid">
 <label ${purchase?'':'hidden'}>마감 구분<select class="select" data-mode>${options(Object.entries(modes).filter(([mode])=>sideOf(mode)===side))}</select></label>
 <label data-picker hidden>기사명 · 차량번호 검색<input class="input" type="search" list="closing-driver-options" data-search-driver autocomplete="off"><datalist id="closing-driver-options"></datalist><span data-driver-matches hidden></span></label><label data-target-label>${purchase?"마감 대상":"매출처"}<select class="select" data-target></select></label>
 <label>운송 시작일<input class="input" type="date" data-from value="${esc(day||month+'-01')}"></label>
 <label>운송 종료일<input class="input" type="date" data-to value="${esc(day||month+'-'+last)}"></label></div>
 <p><button type="button" class="btn btn-primary" data-preview>${purchase?"기간 운송 조회":"배차 조회"}</button> <button type="button" class="btn" data-actual>실운송 검증</button> <button type="button" class="btn" data-weekly>주간 대조 · 마감</button> ${purchase?'<button type="button" class="btn" data-history>기간 마감 이력</button>':'<a class="btn" href="#/sale-parties?tab=link">배차 거래처 연결</a>'}</p>
 <div class="${purchase?'closing-workspace':''}"><aside class="closing-overview" data-overview></aside><section class="closing-detail"><p role="status" data-msg></p><div data-result></div></section></div>
${purchase?"":'<details class="nt-more"><summary>마감 내역 · 정산서 · 관리</summary><button type="button" class="btn" data-history>기간 마감 이력</button><a class="btn" href="#/sale-parties">매출처 등록</a>'} <details data-recipient-box><summary>선택한 마감 거래처의 수신처 설정</summary>
 <p>거래처를 선택한 뒤 수신처를 조회하세요. 기사 개인의 이메일은 기사 관리에서 수정합니다. 입력한 수신처는 이후 확정하는 건부터 적용됩니다.</p>
 <button class="btn" data-contact-load>수신처 조회</button>
 <fieldset data-contact-fields disabled><label>담당자<input class="input" data-person maxlength="100"></label>
 <label>전화<input class="input" data-telephone maxlength="60"></label><label>이메일<input type="email" class="input" data-email maxlength="254"></label>
 <button type="button" class="btn" data-contact-save>선택 거래처 수신처 저장</button></fieldset><p role="status" data-contact-msg></p></details>
 <button class="btn" data-confirmed-export>${esc(month)} 전체 매출·매입 확정 엑셀</button><p role="status" data-export-msg></p>
 <section class="card card-pad" data-freight></section>
 ${admin&&!purchase?'<details><summary>매출 마감 확정 취소</summary><p>선택한 매출처와 기간의 확정 건만 취소합니다.</p><label>취소 사유 <input class="input" maxlength="250" data-reopen-reason></label> <button class="btn btn-danger" data-reopen>취소 대상 확인</button><p role="status" data-reopen-status></p></details>':''}
${purchase?"":"</details>"} ${admin&&purchase?'<p><a class="btn btn-ghost" href="#/customer-share?tab=sms">배송 안내 거래처 설정</a></p>':''}`;
 const el=key=>panel.querySelector('[data-'+key+']'),result=el('result'),msg=el('msg');
 let parties=[],version=0;
 bindConfirmedExport(el('confirmed-export'),el('export-msg'),month);
 const drivers=directoryOrder(directoryDrivers(state.drivers).filter(d=>d.id),d=>d.name,d=>d.vehicleNo);
 const ntAccess=purchase?null:import('./sales/nt-sales.js').then(async x=>({tools:x,ok:await x.bindSalesTools(panel)})).catch(error=>({error}));
 const driverNames=new Map(),byLabel=new Map();
 for(const d of drivers){
   const base=d.name+' · '+(d.vehicleNo||'차량 미등록');
   const count=(driverNames.get(base)||0)+1;driverNames.set(base,count);
   byLabel.set(count===1?base:base+' ('+count+')',d.id);
 }
 const driverOptions=options([...byLabel].map(([label,id])=>[id,label]));
 panel.querySelector('datalist').innerHTML=[...byLabel.keys()].map(label=>'<option value="'+esc(label)+'"></option>').join('');
 el('search-driver').oninput=()=>{
   const field=el('search-driver'),id=byLabel.get(field.value)||'';
   const matches=[...byLabel.keys()].filter(label=>matchMany(label,field.value));
   panel.querySelector('datalist').innerHTML=matches.map(label=>'<option value="'+esc(label)+'"></option>').join('');
   const choices=panel.querySelector('[data-driver-matches]');
   choices.hidden=!!id||!field.value.trim();choices.innerHTML=matches.slice(0,50).map(label=>'<button class="btn btn-sm" type="button">'+esc(label)+'</button>').join('')||'일치하는 기사가 없습니다.';
   choices.onclick=e=>{if(e.target.tagName==='BUTTON'){field.value=e.target.textContent;field.dispatchEvent(new Event('input'));}};
   if(el('target').value===id)return;
   el('target').value=id;
   if(id)el('target').dispatchEvent(new Event('change'));else {invalidate();overview.draw();}
 };
 function targets(){
   const mode=el('mode').value;el('picker').hidden=mode!=='driver';el('target-label').hidden=mode==='driver';el('search-driver').value='';panel.querySelector('[data-driver-matches]').hidden=true;
   el('target').innerHTML=(purchase?'<option value="">대상 선택</option>':'<option value="">전체 현황 · 거래처 선택</option>')+(mode==='driver'?driverOptions:options(parties.filter(p=>p.kind===mode).map(p=>[p.id,p.name])));
 }
 async function registry(){
   parties=directoryOrder(await workspaceRpc('tms_billing_parties'),p=>p.name);
   const previous=el('target').value;targets();
   if([...el('target').options].some(o=>o.value===previous))el('target').value=previous;
   if(el('mode').value==='driver')el('search-driver').value=el('target').value?el('target').selectedOptions[0].textContent:'';
   el('empty').hidden=purchase||parties.some(p=>p.kind==='sale');
   overview.setParties(parties);
 }
 function resetRecipient(){el('contact-fields').disabled=true;el('recipient-box').hidden=el('mode').value==='driver';for(const k of ['person','telephone','email'])el(k).value='';el('contact-msg').textContent='';}
 function invalidate(){version++;result.replaceChildren();msg.textContent='';resetRecipient();}
 el('contact-load').onclick=async()=>{
   const target=el('target').value,ticket=version;
   if(!target){el('contact-msg').textContent='먼저 마감 거래처를 선택하세요.';return;}
   try{const r=await workspaceRpc('tms_party_recipient',{p_party:target});
     if(ticket!==version||target!==el('target').value)return;
     el('person').value=r.contact||'';el('telephone').value=r.phone||'';el('email').value=r.email||'';
     el('contact-fields').disabled=false;el('contact-msg').textContent=r.email?'등록 수신처를 확인했습니다.':'지정 이메일이 없습니다.';
   }catch(e){if(ticket===version)el('contact-msg').textContent=e.message;}
 };
 el('contact-save').onclick=async()=>{
   const target=el('target').value,ticket=version;
   if(!target||!el('email').reportValidity())return;
   const r={contact:el('person').value.trim(),phone:el('telephone').value.trim(),email:el('email').value.trim()};
   el('contact-fields').disabled=true;
   try{const saved=await workspaceRpc('tms_party_recipient',{p_party:target,p_value:r});
     if(ticket!==version||target!==el('target').value)return;
     if(Object.keys(r).some(k=>r[k]!==saved[k]))throw Error('저장값을 다시 확인하세요.');
     el('contact-msg').textContent='선택한 거래처의 수신처가 저장됐습니다.';
   }catch(e){if(ticket===version)el('contact-msg').textContent=e.message;}
   finally{if(ticket===version)el('contact-fields').disabled=false;}
 };
 const overview=bindClosingOverview(el('overview'),{state,side,period,chooseParty(name){const found=parties.filter(p=>p.kind==='sale'&&p.name===name);if(found.length===1){el('target').value=found[0].id;el('target').dispatchEvent(new Event('change'));}},promote:['admin','settlement'].includes(workspaceProfile()?.role)?linkOrderCustomer:null,selected:()=>el('mode').value==='driver'?el('target').value:'',
   selectDriver(id){if(el('mode').value!=='driver'){el('mode').value='driver';el('mode').dispatchEvent(new Event('change'));}el('target').value=id;el('target').dispatchEvent(new Event('change'));}});
 el('mode').onchange=()=>{invalidate();targets();overview.draw();};
 const toggleSummary=()=>{if(!purchase)el('overview').hidden=!!el('target').value};
 el('target').onchange=()=>{toggleSummary();if(el('mode').value==='driver')el('search-driver').value=el('target').value?el('target').selectedOptions[0].textContent:'';overview.draw();if(el('target').value)preview();else invalidate();};
 for(const key of ['from','to'])el(key).onchange=()=>{overview.refresh();if(el('target').value)preview();else invalidate();};
 function period(){
   const p_from=el('from').value,p_to=el('to').value;
   if(!validDate(p_from)||!validDate(p_to)||p_from>p_to||Date.parse(p_to)-Date.parse(p_from)>366*86400000)throw Error('시작일과 종료일을 확인하세요. 한 번에 최대 1년까지 조회할 수 있습니다.');
   return {p_from,p_to};
 }
 if(admin&&!purchase){
   const button=el('reopen'),notice=el('reopen-status');
   button.onclick=async()=>{
     button.disabled=true;
     try{
       const target=el('target'),args={p_target:target.value,...period()},name=target.selectedOptions[0]?.text;
       if(!args.p_target)throw Error('먼저 매출처를 선택하세요.');
       const data=await workspaceRpc('tms_sale_reopen',args);
       if(!data.count){notice.textContent='선택한 매출처와 기간에 취소할 매출 확정 건이 없습니다.';return;}
       if(data.checked)throw Error('계산서 확인 기록이 있는 '+nf(data.checked)+'건이 포함되어 있습니다. 기간을 확인하세요.');
       const reason=el('reopen-reason').value.trim();
       if(!reason)throw Error('취소 사유를 입력하세요.');
       const scope=name+' · '+args.p_from+' ~ '+args.p_to+' · 매출 확정 '+nf(data.count)+'건';
       if(!await confirmBox(scope+' · 공급가 '+BigInt(data.amount).toLocaleString('ko-KR')+'원 · 부가세 '+BigInt(data.vat).toLocaleString('ko-KR')+'원',{title:'1단계 · 취소 대상 확인',ok:'대상 확인'}))return;
       if(!await confirmBox(scope+'을 미마감으로 되돌립니다. 사유 · '+reason,{title:'2단계 · 매출 확정 취소',ok:'매출 확정 취소',danger:true}))return;
       if(!panel.isConnected||target.value!==args.p_target||el('from').value!==args.p_from||el('to').value!==args.p_to)throw Error('조회 조건이 변경됐습니다. 다시 확인하세요.');
       const saved=await workspaceRpc('tms_sale_reopen',{...args,p_token:data.token,p_reason:reason});
       el('reopen-reason').value='';notice.textContent=nf(saved.count)+'건 매출 확정 취소 완료';
       await overview.refresh();await preview();
     }catch(e){notice.textContent=e.message;}finally{button.disabled=false;}
   };
 }
 el('history').onclick=async()=>{
   invalidate();if(!purchase){el('overview').hidden=true;panel.querySelector('.nt-more').open=false;}const ticket=version;
   try{msg.textContent='마감 이력 조회 중…';const rows=(await workspaceRpc('tms_billing_history',period())).filter(r=>r.side===side);if(version!==ticket)return;
     msg.textContent='선택한 기간의 확정 내역 '+nf(rows.length)+'건';
     result.innerHTML=table(['구분','마감 대상','기간 내 운송일','건수','공급가','부가세','마감자','마감 시각 (한국)'],rows.map(r=>[r.side==='sale'?'매출':'매입',r.party_name,r.first_day+' ~ '+r.last_day,nf(r.orders),nf(r.amount),nf(r.vat),r.actor_label||r.actor||'기록 미제공',r.closed_at?new Date(r.closed_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'—']));
   }catch(e){if(version===ticket)msg.textContent=e.message;}
 };
 let resume=null;
 async function preview(){
   invalidate();const ticket=version;
   try{
     const mode=el('mode').value,side=sideOf(mode),target=el('target');
     if(!target.value)throw Error('마감 대상을 선택하세요.');
     const args={...period(),p_mode:mode,p_target:target.value,p_revision:supabaseReviewBasis().revision};
     msg.textContent='선택 기간의 오더와 기존 마감 대조 중…';
     const nonce=workspaceSession()?.nonce,profile=workspaceProfile();
     const key=JSON.stringify([nonce,profile?.id,profile?.accessRevision,args]);
     const allowed=()=>version===ticket&&panel.isConnected&&workspaceSession()?.nonce===nonce&&workspaceProfile()?.id===profile?.id&&workspaceProfile()?.accessRevision===profile?.accessRevision;
     const progress=resume?.key===key?resume:{key,cursor:args.p_from,through:null,rows:[],days:7};
     resume=null;
     while(progress.cursor){
       let page;
       try{
         page=await workspaceRpc('tms_billing_preview_page',{...args,p_cursor:progress.cursor,p_days:progress.days});
       }catch(e){
         if(!allowed())return;
         const timeout=e.code==='57014'||e.code==='read_timeout'||/시간 초과|timeout/i.test(e.message);
         if(timeout&&progress.days>1){progress.days=Math.max(1,Math.floor(progress.days/2));continue;}
         if(progress.through&&(timeout||e.status>=500)&&supabaseReviewBasis().revision===args.p_revision){
           resume=progress;
           msg.textContent='일부 자료만 표시 중 · '+args.p_from+' ~ '+progress.through+' 조회 완료 · '+nf(progress.rows.length)+'건';
           result.innerHTML=table(['운송일','오더 거래처','차대번호','도착지'],progress.rows.map(r=>[r.day,orderCustomer(r.customer),r.vin,r.destination]));
           const retry=document.createElement('button');retry.type='button';retry.className='btn';retry.textContent=progress.cursor+'부터 이어서 조회';retry.onclick=()=>preview();result.append(retry);return;
         }
         throw e;
       }
       if(!allowed())return;
       if(page.revision!==args.p_revision||!Array.isArray(page.rows)||!validDate(page.through)||page.through<progress.cursor||page.through>args.p_to
        ||(page.next_cursor!==null&&(!validDate(page.next_cursor)||page.next_cursor<=page.through||page.next_cursor>args.p_to))
        ||(!page.next_cursor&&page.through!==args.p_to))throw Error('마감 조회 기준이 변경됐습니다. 다시 조회하세요.');
       progress.rows.push(...page.rows);progress.through=page.through;progress.cursor=page.next_cursor;
       msg.textContent=page.through+'까지 조회 완료 · '+nf(progress.rows.length)+'건';
     }
     const rows=progress.rows;
     let orders=state.dispatch;
     if(rows.length){
       msg.textContent='선택 기간의 운송 상세와 단가 조회 중…';
       await ensureWorkspaceStores(['rates','products','settlements','closings','settlementImports']);
       orders=[];
       for(let offset=0;offset<rows.length;offset+=200){
         if(!allowed())return;
         const ids=rows.slice(offset,offset+200).map(r=>r.id);
         const details=await workspaceRpc('tms_sale_detail_orders',{p_ids:ids,p_from:args.p_from,p_to:args.p_to,p_revision:args.p_revision});
         const known=new Set(details.map(r=>r.id));
         if(known.size!==ids.length||ids.some(id=>!known.has(id)))throw Error('운송 상세 자료가 변경됐습니다. 다시 조회하세요.');
         orders.push(...details);
       }
     }
     const [data,reviews,actual]=await Promise.all([loadSettlementData(),loadDispatchReview(args.p_from,args.p_to),actualForClosing(rows)]);
     if(version!==ticket||!panel.isConnected)return;
     if(supabaseReviewBasis().revision!==args.p_revision)throw Error('단가 또는 배차가 변경됐습니다. 다시 조회하세요.');
     const ids=new Set(rows.filter(r=>!r.closed).map(r=>r.id));
     const candidates=orders.filter(r=>ids.has(r.id)&&inferredUnit(r)).map(r=>r.id);
     const checked=new Set();
     for(let offset=0;offset<candidates.length;offset+=200){
       if(!allowed())return;
       const verified=await workspaceRpc('mm_quantity_review',{p_ids:candidates.slice(offset,offset+200),p_revision:args.p_revision});
       if(!allowed())return;
       for(const id of verified)checked.add(id);
     }
     orders=orders.map(r=>({...r,quantityReviewed:checked.has(r.id)}));
     const calculated=new Map(calculateSettlement(orders.filter(r=>ids.has(r.id)&&!settlementIssue(r)),data.rates,data.settlements,state.assignments,state.products).map(e=>[e.orderId,e]));
     const nt=await ntAccess;
     if(version!==ticket||!panel.isConnected)return;
     if(nt?.error&&nt.error.code!=='42501'&&nt.error.status!==403)throw Error('단가 이력 권한 조회 지연 · 다시 조회하세요.');
     if(nt?.ok)msg.textContent='상품차량 기준표와 과거 마감 단가 대조 중…';
     const verifyNT=nt?.ok?await nt.tools.applyPrivatePrices(args.p_target,orders.filter(r=>calculated.has(r.id)),calculated,true,actual):null;
     if(version!==ticket||!panel.isConnected)return;
     if(!allowed()||supabaseReviewBasis().revision!==args.p_revision)throw Error('조회 기준이 바뀌었습니다. 다시 조회하세요.');
     const listed=new Set(rows.map(r=>r.id));
     const dispatchById=new Map(orders.filter(r=>listed.has(r.id)).map(r=>[r.id,r]));
     const legacy=new Map();
     for(const c of data.closings||[]){
       if(c.status!=='closed'||(c.side&&c.side!==side))continue;
       for(const e of c.entries||[])if(listed.has(e.orderId)&&e[side])legacy.set(e.orderId,e[side]);
     }
     const reviewFor=(r,evidence)=>{
       const record=actual.get(r.id);
       if(!record?.done)return record?.blocked?'실운송 검증 · 배차 보완':record?.peers>1?'실운송 검증 · 중복 대조':'실운송 검증 필요';
       const order={...dispatchById.get(r.id),id:r.id,date:r.day,driver:r.driver};
       return needsReviewBeforeAssignment(order,evidence)?reviewLabels[pendingReview(order,evidence)]:'';
     };
     const details=rows.map(r=>{
       if(!r.closed){const reason=reviewFor(r,reviews);if(reason)return {...r,dispatchReview:reason};}
       if(!r.closed||r.closed_amount!=null||!legacy.has(r.id))return r;
       const snapshot=legacy.get(r.id);
       return {...r,closed_amount:snapshot.amount,closed_vat:snapshot.vat};
     });
     const name=target.selectedOptions[0].text;
     msg.textContent=name+' · '+args.p_from+' ~ '+args.p_to+' · '+nf(rows.length)+'건';
     renderClosingQueue(result,{privateView:!!verifyNT,rows:details,calculated,dispatchById,side,admin,subject:name,from:args.p_from,to:args.p_to,async reviewQuantity(selected,reason){
        if(!admin||!allowed())throw Error('새로 조회한 뒤 진행하세요.');
        await workspaceRpc('mm_quantity_review',{p_ids:selected,p_revision:args.p_revision,p_reason:reason});
        if(allowed())await preview();
      },async save(lines,amount,vat){
               if(lines.some(l=>settlementIssue(dispatchById.get(l.id))))throw Error('대수 확인 필요 · 마감 제외');
        const settlementBasis=await finalBasis(name,side,lines,actual,amount,vat);
       if(!settlementBasis)return;
       if(version!==ticket||!panel.isConnected)return;
       if(supabaseReviewBasis().revision!==args.p_revision)throw Error('원장이 변경됐습니다. 기간 오더를 다시 조회하세요.');
       const evidence=await loadDispatchReview(args.p_from,args.p_to);
       const picked=new Set(lines.map(line=>line.id));
       if(rows.some(r=>picked.has(r.id)&&reviewFor(r,evidence)))throw Error('배차 대조 결과가 변경됐습니다. 별도 확인 대상 운송을 확인하세요.');
       if(verifyNT){await verifyNT(lines);if(!allowed()||supabaseReviewBasis().revision!==args.p_revision)throw Error("조회 기준이 변경되었습니다.");}
       if(version!==ticket||!panel.isConnected)return;
       const saved=await workspaceRpc('tms_billing_period',{...args,p_lines:lines.map(line=>({...line,actualRef:actual.get(line.id).ref,checkedSide:side,settlementBasis}))});
       if(saved.count!==lines.length)throw Error('저장 건수를 확인하려면 다시 조회하세요.');
       if(panel.isConnected)overview.refresh();
       if(version===ticket){await preview();if(panel.isConnected)msg.textContent='선택한 '+nf(saved.count)+'건 마감 완료 · '+msg.textContent;}
     }});
     if(verifyNT)nt.tools.drawAssist(result,panel,verifyNT,args.p_target,name,preview,allowed);
   }catch(e){if(ticket===version)msg.textContent=e.message;}
 }
 bindFreight(panel,drivers,{side,period,refresh:async()=>{invalidate();await registry();}});
 el('weekly').onclick=()=>weeklyReport({actual:openActualReview,period(from,to){
   el('from').value=from;el('to').value=to;el('to').dispatchEvent(new Event('change'));
 }});
 el('actual').onclick=()=>openActualReview(el('from').value,el('to').value,removed=>{if(removed){location.reload();return;}invalidate();msg.textContent='검증 내역이 변경됐습니다. 기간 운송을 다시 조회하세요.';});
 el('preview').onclick=()=>{overview.refresh();if(!purchase&&!el('target').value){invalidate();toggleSummary();msg.textContent='정산할 매출처를 선택하세요.';return}return preview();};
 targets();resetRecipient();overview.refresh();
 try{await registry();
   const preset=new URLSearchParams(location.hash.split('?')[1]).get('party');
   if(preset&&panel.isConnected&&parties.some(p=>p.kind===partyKind&&p.id===preset)){
    el('mode').value=partyKind;targets();el('target').value=preset;el('target').dispatchEvent(new Event('change'));
   }
 }catch(e){msg.textContent='거래처 조회 실패 · '+e.message;}
}
function table(head,rows){
 return '<div class="scroll-x"><table class="data"><thead><tr>'+head.map(s=>'<th>'+esc(s)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(s=>'<td>'+esc(s??'—')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
