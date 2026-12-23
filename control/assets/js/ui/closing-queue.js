import {selectKeys} from './selection.js';
import {settlementIssue,inferredUnit,unitsOf} from "../core/quantity.js";
import {listOrder} from './column-order.js';
import {esc,nf,exportXlsx,confirmBox} from '../core/utils.js';

const states={all:'기간 전체',open:'미마감 전체',ready:'마감 가능',hold:'별도 확인',closed:'마감 완료'};
const filters={customer:'오더 거래처',model:'차종',driver:'기사'};
const limit=80;
function classify(row,entry,original,side){
  if(row.closed)return {status:'closed',amount:row.closed_amount,vat:row.closed_vat,reason:'기마감'};
  const issue=settlementIssue(original);
  if(issue)return {status:'hold',quantityIssue:true,canCheck:inferredUnit(original)&&unitsOf(original)===1&&!!original.vin,blocked:true,amount:null,vat:null,reason:issue};
  if(row.dispatchReview&&side==='purchase')return {status:'hold',blocked:true,reason:row.dispatchReview};
  const quote=entry?.[side];
  if(side==='sale'&&quote?.match?.original){
    const info=quote.match,ok=!quote.issues.length;
    return {status:'hold',blocked:true,info,amount:ok?quote.amount:null,vat:ok?quote.vat:null,reason:[...info.flags,row.dispatchReview,...quote.issues].filter(Boolean).join(' · '),source:'review',rateIds:[]};
  }
  if(!quote||entry.issues.includes('기사 미배정'))return {status:'hold',blocked:true,reason:quote?'기사 미배정 · 배차 확인 필요':'운송 원장 다시 조회 필요'};
  const reasons=[...quote.issues],info=quote.match;
  if(row.dispatchReview)reasons.unshift(row.dispatchReview);
  if(info?.draft)reasons.push(info.qty===1?'이력 입력안 · 승인 필요':'묶음 입력안 · 건별 확인');
  if(info?.flags.length&&(!info.flags.includes('이력 없음')||quote.issues.length))reasons.push(...info.flags);
  const notes=[original?.otherCondition,original?.note,entry.otherCondition,entry.note].map(v=>String(v||'').trim()).filter(Boolean);
  reasons.push(...new Set(notes));
  const rateIds=quote.lines.map(l=>l.rateId).filter(Boolean);
  if(quote.manual||entry.source==='import'||quote.lines.some(l=>!l.rateId)&&!info?.draft&&!info?.contract)reasons.push('수기·가져온 금액 확인');
  if(!reasons.length&&((!rateIds.length&&!info?.contract)||!Number.isSafeInteger(quote.amount)||quote.amount<=0||!Number.isSafeInteger(quote.vat)||quote.vat<0))reasons.push('금액 확인 필요');
  return {blocked:!!row.dispatchReview,info,status:reasons.length?'hold':'ready',amount:quote.issues.length?null:quote.amount,vat:quote.issues.length?null:quote.vat,
    missingRate:quote.issues.includes('기본단가 없음'),reason:reasons.join(' · ')||(info?.contract?quote.nt:quote.nt?'구간 승인단가 · '+quote.nt:'단가표 적용'),source:quote.nt?'review':'rate',rateIds};
}
export function renderClosingQueue(host,{privateView=false,rows,calculated,dispatchById,side,admin,save,reviewQuantity,subject,from,to}){
  const items=rows.map(row=>({...row,...classify(row,calculated.get(row.id),dispatchById.get(row.id),side)}));
  const selected=new Set();
  const labels=privateView?{open:'미마감',draft:'입력안',diff:'단가 확인',ready:'마감 가능',hold:'별도 확인',closed:'마감 완료'}:states;
  const purchase=side==='purchase';
  const selectable=row=>row.quantityIssue?false:purchase?row.status!=='closed':admin&&row.status==='ready';
  let stage=side==='purchase'?'all':'open',page=0,locked=false,visible=[],filtered=[];
  const label=side==='sale'?'매출':'매입';
  const option=v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>';
  const heldCount=items.filter(r=>r.quantityIssue).length;
  host.innerHTML=(heldCount?'<p class="insight" role="status">대수 확인 필요 '+nf(heldCount)+'건 · 공급가와 마감 제외. 원본 공란은 실제 1대인 경우에만 확인하고, 나머지는 원배차를 수정하세요.</p>'+(admin&&reviewQuantity?'<button type="button" class="btn" data-qty-approve>선택한 VIN별 1대 확인</button>':''):'')+(privateView?'<details class="nt-filters"><summary>거래처 · 차종 · 기사 필터</summary>':'')+'<div class="form-grid">'+Object.entries(filters).map(([key,title])=>{
    const values=[...new Set(items.map(r=>r[key]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko'));
    return '<label>'+title+'<select class="select" data-filter="'+key+'"><option value="">전체</option>'+values.map(option).join('')+'</select></label>';
  }).join('')+'</div>'+(privateView?'</details>':'')+'<div class="tabs" data-stages></div><p><button type="button" class="btn" data-list-export>조회 목록 엑셀</button> '+
    (purchase?'<button type="button" class="btn" data-picked-export>선택 건 엑셀</button>':'')+'</p>'+
    '<div data-selection><p data-total aria-live="polite"></p>'+(admin?'<button class="btn btn-primary" data-confirm>선택한 '+label+' 마감 확정</button>':'<p>마감 확정은 관리자가 진행합니다.</p>')+'</div>'+
    '<div data-orders></div><p><button class="btn" data-prev>이전</button> <span data-page></span> <button class="btn" data-next>다음</button></p><p role="status" data-notice></p>';
  if(!purchase&&!privateView){
    const missing=items.filter(r=>r.missingRate);
    if(missing.length){const link=document.createElement('a');link.className='btn';link.href='#/sale-rates?upload=rates';link.textContent='기본단가 미등록 '+nf(missing.length)+'건 · '+new Set(missing.map(r=>r.customer)).size+'개 거래처 · 단가 일괄 등록';host.prepend(link);}
  }
  if(!purchase&&!privateView){
    const open=rows.filter(row=>!row.closed);
    const linked=open.filter(row=>calculated.get(row.id)?.sale?.match?.original||calculated.get(row.id)?.sale?.match?.contract||calculated.get(row.id)?.sale?.lines?.some(l=>l.kind==='base'&&l.rateId)).length;
    const coverage=document.createElement('p');
    coverage.className='insight';
    coverage.textContent=open.length?'조회한 미마감 '+nf(open.length)+'건 중 기본단가 연결 '+nf(linked)+'건 ('+(linked*100/open.length).toFixed(1)+'%) · 미연결 또는 확인 필요 '+nf(open.length-linked)+'건':'선택 범위의 미마감 건이 없습니다.';
    if(linked<open.length){
      const link=document.createElement('a');link.href='#/sale-rates?upload=rates';link.className='btn btn-sm';link.textContent='단가 엑셀 일괄 등록';
      coverage.append(' ',link);
    }
    host.prepend(coverage);
  }
  const el=k=>host.querySelector('[data-'+k+']');
  const queueTable=el('orders');
  const selectors=Array.from(host.querySelectorAll('[data-filter]'));
  const selectedLines=()=>Array.from(selected,i=>items[i]);
  const sum=(lines,key)=>lines.reduce((n,l)=>n+l[key],0);
  function totals(){
    if(!admin&&!purchase)return;
    const lines=selectedLines();
    const ready=lines.filter(r=>r.status==='ready'),held=lines.length-ready.length;
    el('total').textContent='선택 '+nf(lines.length)+'건 · 마감 가능 '+nf(ready.length)+'건 (공급가 '+nf(sum(ready,'amount'))+'원 · 부가세 '+nf(sum(ready,'vat'))+'원)'+(held?' · 별도 확인 '+nf(held)+'건의 사유를 확인하거나 선택을 해제하세요.':'');
    if(admin)el('confirm').disabled=locked||!lines.length||held>0;
    if(purchase)el('picked-export').disabled=!lines.length;
    const all=el('all'),eligible=visible.filter(i=>selectable(items[i]));
    all.disabled=!eligible.length;all.checked=eligible.length>0&&eligible.every(i=>selected.has(i));all.indeterminate=!all.checked&&eligible.some(i=>selected.has(i));
  }
  function unit(r){
    const n=Number(dispatchById.get(r.id)?.count);
    return n>0&&r.amount!=null&&Number.isInteger(r.amount/n)?r.amount/n:null;
  }
  function proof(r){
    const x=r.info;
    if(!privateView||!x)return '';
    if(x.contract)return '<details class="nt-proof"><summary>'+esc(x.mark==='차이'?'계약 적용 · 확인필요':x.mark)+' · '+nf(x.price)+'원</summary><div>'+esc(x.mode)+' · '+esc(x.cell)+'<br>NTMS '+(x.hist==null?'—':nf(x.hist)+'원')+' · '+nf(x.repeats)+' / '+nf(x.samples)+'건</div></details>';
    if(x.original){
     const [net,vat,n,client,model,day,bill,tag,file,line]=x.receipt;
     return '<details class="nt-proof"><summary>NTMS '+nf(net/n)+'원 · '+esc(tag)+'</summary><div>'+esc(client)+' · '+esc(model)+'<br>하차 '+esc(day)+' · 매출 '+esc(bill)+'<br>공급가 '+nf(net)+'원 · 부가세 '+nf(vat)+'원 · '+(file===1?'상반기':'하반기')+' #'+nf(line-1)+'</div></details>';
    }
    const a=x.rows;
    const count=a.reduce((s,z)=>s+z.n,0);
    const header=x.approved?'승인 '+x.approved.starts+' · '+nf(x.approved.price)+'원':a.length?'과거 '+nf(count)+'건 대조':'';
    if(!header)return '';
    return (x.flags.length&&a.length?'<br><button type="button" class="btn btn-sm" data-nt-check="'+esc(x.ref)+'">단가 비교</button>':'')+'<details class="nt-proof"><summary>'+esc(header)+'</summary><b>'+esc(x.name)+' · '+nf(x.qty)+'대</b>'+
      (x.approved?'<p>'+esc(x.approved.why)+'</p>':'')+a.slice().sort((a,b)=>b.last.localeCompare(a.last)).map(v=>'<div>'+esc(v.first+' ~ '+v.last)+' · '+esc(v.model)+'<br>'+nf(v.a)+'원 / '+nf(v.q)+'대 × '+nf(v.n)+'건 · 원본 '+esc(v.month)+' #'+nf(v.row-1)+'</div>').join('')+'</details>';
  }

  const columnOrder=listOrder();
  function draw(){
    const matches=items.map((_,i)=>i).filter(i=>selectors.every(s=>!s.value||items[i][s.dataset.filter]===s.value));
    const inStage=(i,k)=>k==='draft'?items[i].info?.draft===true:k==='diff'?!!(items[i].missingRate||items[i].info?.flags?.length):k==='all'||(k==='open'?items[i].status!=='closed':items[i].status===k);
    filtered=matches.filter(i=>inStage(i,stage));
    el('list-export').disabled=!filtered.length;
    el('list-export').textContent='조회 목록 엑셀 · '+nf(filtered.length)+'건';
    page=Math.min(page,Math.max(0,Math.ceil(filtered.length/limit)-1));
    visible=columnOrder.rows(filtered,i=>{const r=items[i];return [null,r.day+' '+r.vin,r.customer+' '+r.driver,r.model+' '+r.destination,privateView?unit(r):r.amount,...(privateView?[r.amount]:[]),states[r.status]]}).slice(page*limit,(page+1)*limit);
    el('stages').innerHTML=Object.entries(labels).map(([k,title])=>'<button type="button" aria-pressed="'+(stage===k)+'" class="'+(stage===k?'active':'')+'" data-stage="'+k+'">'+title+' '+nf(matches.filter(i=>inStage(i,k)).length)+'</button>').join('');
    el('orders').innerHTML='<div class="scroll-x"><table class="data"><thead><tr><th>'+(admin||purchase?'<label class="check"><input type="checkbox" data-all aria-label="이 페이지 선택 가능한 건 전체 선택"> 페이지 선택</label>':'')+'</th><th>운송일 / VIN</th><th>거래처 / 기사</th><th>'+(privateView?'차종 / 운송구간':'차종 / 도착지')+'</th>'+(privateView?'<th>대수 / 대당 단가</th>':'')+'<th>공급가 / 부가세</th><th>상태 · 근거</th></tr></thead><tbody>'+visible.map(i=>{
      const r=items[i];
      const draft=new URLSearchParams({newRate:'1'});
      for(const key of ['customer','origin','destination','model'])draft.set(key,dispatchById.get(r.id)?.[key]||r[key]||'');
      const rateLink=r.missingRate&&!privateView?'<a class="btn btn-sm" href="#/'+(purchase?'purchase':'sale')+'-rates?'+esc(draft.toString())+'">단가 없음 · 등록</a>':'';
      const pick=admin&&reviewQuantity&&r.canCheck?'<label><input type="checkbox" data-qty-row="'+i+'"> 1대 확인</label>':selectable(r)?'<label class="check"><input type="checkbox" aria-label="'+esc((r.vin||r.id)+' 선택')+'" data-pick="'+i+'" '+(selected.has(i)?'checked':'')+'> 선택</label>':r.quantityIssue?'대수 확인 필요':purchase?'마감 완료':'';
      const pair=(a,b)=>esc(a||'—')+'<div class="small muted">'+esc(b||'—')+'</div>';
      return '<tr><td>'+pick+'</td><td>'+pair(r.day,r.vin)+'</td><td>'+pair(r.customer,r.driver)+'</td><td>'+pair(r.model,privateView?(dispatchById.get(r.id)?.origin||'—')+' → '+(r.destination||'—'):r.destination)+'</td><td>'+(privateView?pair((dispatchById.get(r.id)?.count??'—')+'대',unit(r)==null?'—':nf(unit(r))+'원')+'</td><td>':'')+pair(r.amount==null?'—':nf(r.amount),r.vat==null?'—':nf(r.vat))+'</td><td><span class="badge '+(r.status==='closed'?'green':r.status==='hold'?'amber':'blue')+'">'+(r.info?.draft?'입력안':states[r.status])+'</span> '+rateLink+' '+esc(r.reason)+proof(r)+(admin&&r.status==='hold'&&!r.blocked?' <button class="btn btn-sm" data-review="'+i+'">금액·사유 검토</button>':'')+'</td></tr>';
    }).join('')+(visible.length?'':'<tr><td colspan="6">해당 조건의 운송 건이 없습니다.</td></tr>')+'</tbody></table></div>';
    columnOrder.bind(el('orders'),()=>{page=0;draw();});
  el('page').textContent=(filtered.length?page+1:0)+' / '+Math.ceil(filtered.length/limit)+'쪽';
    el('prev').disabled=!page;el('next').disabled=(page+1)*limit>=filtered.length;totals();
  }
  function reset(){page=0;selected.clear();el('notice').textContent='';draw();}
  function download(indices,scope){
    const lines=indices.map(i=>{
      const r=items[i],d=dispatchById.get(r.id)||{};
      return [r.day,r.customer,r.driver,r.vin,r.model,d.origin||'',r.destination,d.count??'',states[r.status],r.amount??'',r.vat??'',r.amount!=null&&r.vat!=null?r.amount+r.vat:'',r.reason,r.id,...(privateView?[r.info?.name||'',unit(r)??'',r.info?.flags.join(' · ')||'',r.info?.draft?'입력안':'']:[])];
    });
    const file=[label,subject,from,to,scope].join('_').replace(/[\\/:*?"<>|]/g,'_')+'.xlsx';
    exportXlsx({'조회 조건':[['구분','대상','시작일','종료일','상태','건수'],[label,subject,from,to,labels[stage],lines.length]],'운송 내역':[['운송일','오더 거래처','기사','차대번호','차종','출발지','도착지','운송 대수','마감 상태','공급가','부가세','합계','금액 근거','운송 ID',...(privateView?['기준 차종','대당 환산','이력 대조','입력 상태']:[])],...lines]},file);
  }
  el('list-export').onclick=()=>download(filtered,'조회목록');
  if(purchase)el('picked-export').onclick=()=>download(filtered.filter(i=>selected.has(i)),'선택건');
  selectors.forEach(s=>s.onchange=reset);
  el('stages').onclick=e=>{const b=e.target.closest('[data-stage]');if(b){stage=b.dataset.stage;reset();}};
  for(const [key,step] of [['prev',-1],['next',1]])el(key).onclick=()=>{page+=step;if(!purchase)selected.clear();draw();};
  el('orders').onchange=e=>{
    if(e.target.hasAttribute('data-all')){
      selectKeys(selected,[...visible].filter(i=>selectable(items[i])),e.target.checked); draw();
    }else if(e.target.hasAttribute('data-pick')){
      const i=Number(e.target.dataset.pick);selectKeys(selected,[i],e.target.checked);totals();
    }
  };
  const quantityButton=host.querySelector('[data-qty-approve]');
  if(quantityButton)quantityButton.onclick=async()=>{
    if(locked)return;
    const picks=[...el('orders').querySelectorAll('[data-qty-row]:checked')].map(box=>items[Number(box.dataset.qtyRow)]);
    if(!picks.length){el('notice').textContent='현재 페이지에서 실제 대수를 확인한 VIN만 선택하세요.';return;}
    const reason=window.prompt('선택한 '+picks.length+'건을 각각 1대로 확인합니다. 매출·매입에 함께 적용됩니다. 확인 근거를 입력하세요. (마감 확정은 별도)');
    if(reason===null)return;
    if(reason.trim().length<2||reason.trim().length>300){el('notice').textContent='확인 근거는 2~300자로 입력하세요.';return;}
    locked=true;host.inert=true;
    try{await reviewQuantity(picks.map(r=>r.id),reason.trim());}
    catch(error){el('notice').textContent='대수 확인 실패 · '+error.message;}
    finally{locked=false;host.inert=false;}
  };
  el('orders').onclick=e=>{
    const button=e.target.closest('[data-review]');if(!button||locked)return;
    const r=items[Number(button.dataset.review)];
    const form=document.createElement('form');
    form.innerHTML='<label>확인 공급가 (원)<input class="input" required data-amount type="number" min="0" max="999999999999999" step="1"></label> <label>확인 부가세 (원)<input class="input" required data-vat type="number" min="0" max="999999999999999" step="1"></label> <label>확인 근거<input class="input" required maxlength="500" data-reason></label> <button class="btn" type="submit">검토값 적용</button> <button class="btn" type="button" data-cancel>취소</button>';
    for(const k of ['amount','vat'])if(r[k]!=null)form.querySelector('[data-'+k+']').value=r[k];
    button.replaceWith(form);form.querySelector('[data-cancel]').onclick=draw;
    form.onsubmit=async event=>{
      event.preventDefault();
      const amount=form.querySelector('[data-amount]').valueAsNumber,vat=form.querySelector('[data-vat]').valueAsNumber,reason=form.querySelector('[data-reason]').value.trim();
      if(!reason||![amount,vat].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=999999999999999)){el('notice').textContent='금액과 확인 근거를 입력하세요.';return;}
      if(privateView&&(vat!==Math.round(amount/10)||r.info?.price&&amount!==r.info.price*r.info.qty||amount===0)&&!await confirmBox('공급가 '+nf(amount)+'원 · 부가세 '+nf(vat)+'원입니다. 기존 단가, 0원 또는 세액 차이를 확인했습니까?',{title:'입력 금액 확인',ok:'검토값 적용'}))return;
      Object.assign(r,{status:'ready',source:'review',reason,amount,vat,missingRate:false,info:r.info?{...r.info,draft:false}:undefined});
      if(!purchase)selected.clear();
      else if(stage==='hold'&&selected.has(Number(button.dataset.review))){stage='open';page=0;}
      draw();
      el('notice').textContent=(r.vin||r.id)+' 검토값 적용 · '+(selected.has(Number(button.dataset.review))?'선택한 건의 마감을 확정하면 저장됩니다.':'마감 가능 목록에서 선택한 뒤 확정하세요.');
    };
  };
  if(admin)el('confirm').onclick=async()=>{
    if(locked)return;
    const picks=selectedLines();
    if(picks.some(r=>r.status!=='ready'))return;
    const lines=picks.map(({id,amount,vat,source,reason,rateIds})=>source==='review'?{id,amount,vat,source,reason}:{id,amount,vat,source,rateIds});
    if(!lines.length)return;
    locked=true;host.inert=true;totals();
    try{await save(lines,sum(lines,'amount'),sum(lines,'vat'));}
    catch(e){el('notice').textContent=e.message+' · 기간 오더를 다시 조회해 저장 여부를 확인하세요.';selected.clear();}
    finally{locked=false;host.inert=false;if(el('orders')===queueTable)draw();}
  };
  draw();
}
