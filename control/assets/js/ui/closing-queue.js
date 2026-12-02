import {esc,nf,exportXlsx} from '../core/utils.js';

const states={all:'기간 전체',open:'미마감 전체',ready:'마감 가능',hold:'별도 확인',closed:'마감 완료'};
const filters={customer:'오더 거래처',model:'차종',driver:'기사'};
const limit=80;
function classify(row,entry,original,side){
  if(row.closed)return {status:'closed',amount:row.closed_amount,vat:row.closed_vat,reason:'기마감'};
  const quote=entry?.[side];
  if(!quote||entry.issues.includes('기사 미배정'))return {status:'hold',blocked:true,reason:quote?'기사 미배정 · 배차 확인 필요':'운송 원장 다시 조회 필요'};
  const reasons=[...quote.issues];
  const notes=[original?.otherCondition,original?.note,entry.otherCondition,entry.note].map(v=>String(v||'').trim()).filter(Boolean);
  reasons.push(...new Set(notes));
  const rateIds=quote.lines.map(l=>l.rateId).filter(Boolean);
  if(quote.manual||entry.source==='import'||quote.lines.some(l=>!l.rateId))reasons.push('수기·가져온 금액 확인');
  if(!reasons.length&&(!rateIds.length||!Number.isSafeInteger(quote.amount)||quote.amount<=0||!Number.isSafeInteger(quote.vat)||quote.vat<0))reasons.push('금액 확인 필요');
  return {status:reasons.length?'hold':'ready',amount:quote.issues.length?null:quote.amount,vat:quote.issues.length?null:quote.vat,
    reason:reasons.join(' · ')||'단가표 적용',source:'rate',rateIds};
}
export function renderClosingQueue(host,{rows,calculated,dispatchById,side,admin,save,subject,from,to}){
  const items=rows.map(row=>({...row,...classify(row,calculated.get(row.id),dispatchById.get(row.id),side)}));
  const selected=new Set();
  let stage=side==='purchase'?'all':'open',page=0,locked=false,visible=[],filtered=[];
  const label=side==='sale'?'매출':'매입';
  const option=v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>';
  host.innerHTML='<div class="form-grid">'+Object.entries(filters).map(([key,title])=>{
    const values=[...new Set(items.map(r=>r[key]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko'));
    return '<label>'+title+'<select class="select" data-filter="'+key+'"><option value="">전체</option>'+values.map(option).join('')+'</select></label>';
  }).join('')+'</div><div class="tabs" data-stages></div><p><button type="button" class="btn" data-list-export>조회 목록 엑셀</button></p><div data-orders></div><p><button class="btn" data-prev>이전</button> <span data-page></span> <button class="btn" data-next>다음</button></p>'+
    (admin?'<p data-total aria-live="polite"></p><button class="btn btn-primary" data-confirm>선택한 '+label+' 마감 확정</button>':'<p>관리자가 선택한 건의 마감을 확정합니다.</p>')+'<p role="status" data-notice></p>';
  const el=k=>host.querySelector('[data-'+k+']');
  const queueTable=el('orders');
  const selectors=Array.from(host.querySelectorAll('[data-filter]'));
  const selectedLines=()=>visible.filter(i=>selected.has(i)&&items[i].status==='ready').map(i=>items[i]);
  const sum=(lines,key)=>lines.reduce((n,l)=>n+l[key],0);
  function totals(){
    if(!admin)return;
    const lines=selectedLines();
    el('total').textContent='선택 '+nf(lines.length)+'건 · 공급가 '+nf(sum(lines,'amount'))+'원 · 부가세 '+nf(sum(lines,'vat'))+'원';
    el('confirm').disabled=locked||!lines.length;
    const all=el('all'),eligible=visible.filter(i=>items[i].status==='ready');
    all.disabled=!eligible.length;all.checked=eligible.length>0&&eligible.every(i=>selected.has(i));all.indeterminate=!!lines.length&&!all.checked;
  }
  function draw(){
    const matches=items.map((_,i)=>i).filter(i=>selectors.every(s=>!s.value||items[i][s.dataset.filter]===s.value));
    const inStage=(i,k)=>k==='all'||(k==='open'?items[i].status!=='closed':items[i].status===k);
    filtered=matches.filter(i=>inStage(i,stage));
    el('list-export').disabled=!filtered.length;
    el('list-export').textContent='조회 목록 엑셀 · '+nf(filtered.length)+'건';
    page=Math.min(page,Math.max(0,Math.ceil(filtered.length/limit)-1));
    visible=filtered.slice(page*limit,(page+1)*limit);
    el('stages').innerHTML=Object.entries(states).map(([k,title])=>'<button type="button" aria-pressed="'+(stage===k)+'" class="'+(stage===k?'active':'')+'" data-stage="'+k+'">'+title+' '+nf(matches.filter(i=>inStage(i,k)).length)+'</button>').join('');
    el('orders').innerHTML='<div class="scroll-x"><table class="data"><thead><tr><th>'+(admin?'<input type="checkbox" data-all aria-label="이 페이지 마감 가능 건 전체 선택">':'')+'</th><th>운송일 / VIN</th><th>거래처 / 기사</th><th>차종 / 도착지</th><th>공급가 / 부가세</th><th>상태 · 근거</th></tr></thead><tbody>'+visible.map(i=>{
      const r=items[i],ready=r.status==='ready';
      const pair=(a,b)=>esc(a||'—')+'<div class="small muted">'+esc(b||'—')+'</div>';
      return '<tr><td>'+(admin&&ready?'<input type="checkbox" aria-label="'+esc((r.vin||r.id)+' 선택')+'" data-pick="'+i+'" '+(selected.has(i)?'checked':'')+'>':'')+'</td><td>'+pair(r.day,r.vin)+'</td><td>'+pair(r.customer,r.driver)+'</td><td>'+pair(r.model,r.destination)+'</td><td>'+pair(r.amount==null?'—':nf(r.amount),r.vat==null?'—':nf(r.vat))+'</td><td><span class="badge '+(r.status==='closed'?'green':r.status==='hold'?'amber':'blue')+'">'+states[r.status]+'</span> '+esc(r.reason)+(admin&&r.status==='hold'&&!r.blocked?' <button class="btn btn-sm" data-review="'+i+'">금액·사유 검토</button>':'')+'</td></tr>';
    }).join('')+(visible.length?'':'<tr><td colspan="6">해당 조건의 운송 건이 없습니다.</td></tr>')+'</tbody></table></div>';
    el('page').textContent=(filtered.length?page+1:0)+' / '+Math.ceil(filtered.length/limit)+'쪽';
    el('prev').disabled=!page;el('next').disabled=(page+1)*limit>=filtered.length;totals();
  }
  function reset(){page=0;selected.clear();el('notice').textContent='';draw();}
  el('list-export').onclick=()=>{
    const lines=filtered.map(i=>{
      const r=items[i],d=dispatchById.get(r.id)||{};
      return [r.day,r.customer,r.driver,r.vin,r.model,d.origin||'',r.destination,d.count??'',states[r.status],r.amount??'',r.vat??'',r.amount!=null&&r.vat!=null?r.amount+r.vat:'',r.reason,r.id];
    });
    const file=[label,subject,from,to].join('_').replace(/[\\/:*?"<>|]/g,'_')+'.xlsx';
    exportXlsx({'조회 조건':[['구분','대상','시작일','종료일','상태','건수'],[label,subject,from,to,states[stage],lines.length]],'운송 내역':[['운송일','오더 거래처','기사','차대번호','차종','출발지','도착지','운송 대수','마감 상태','공급가','부가세','합계','금액 근거','운송 ID'],...lines]},file);
  };
  selectors.forEach(s=>s.onchange=reset);
  el('stages').onclick=e=>{const b=e.target.closest('[data-stage]');if(b){stage=b.dataset.stage;reset();}};
  for(const [key,step] of [['prev',-1],['next',1]])el(key).onclick=()=>{page+=step;selected.clear();draw();};
  el('orders').onchange=e=>{
    if(e.target.hasAttribute('data-all')){
      for(const i of visible)if(items[i].status==='ready'){if(e.target.checked)selected.add(i);else selected.delete(i);} draw();
    }else if(e.target.hasAttribute('data-pick')){
      const i=Number(e.target.dataset.pick);if(e.target.checked)selected.add(i);else selected.delete(i);totals();
    }
  };
  el('orders').onclick=e=>{
    const button=e.target.closest('[data-review]');if(!button||locked)return;
    const r=items[Number(button.dataset.review)];
    const form=document.createElement('form');
    form.innerHTML='<label>확인 공급가 (원)<input class="input" required data-amount type="number" min="0" max="999999999999999" step="1"></label> <label>확인 부가세 (원)<input class="input" required data-vat type="number" min="0" max="999999999999999" step="1"></label> <label>확인 근거<input class="input" required maxlength="500" data-reason></label> <button class="btn" type="submit">검토값 적용</button> <button class="btn" type="button" data-cancel>취소</button>';
    for(const k of ['amount','vat'])if(r[k]!=null)form.querySelector('[data-'+k+']').value=r[k];
    button.replaceWith(form);form.querySelector('[data-cancel]').onclick=draw;
    form.onsubmit=event=>{
      event.preventDefault();
      const amount=form.querySelector('[data-amount]').valueAsNumber,vat=form.querySelector('[data-vat]').valueAsNumber,reason=form.querySelector('[data-reason]').value.trim();
      if(!reason||![amount,vat].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=999999999999999)){el('notice').textContent='금액과 확인 근거를 입력하세요.';return;}
      Object.assign(r,{status:'ready',source:'review',reason,amount,vat});selected.clear();draw();
      el('notice').textContent=(r.vin||r.id)+' 검토값 적용 · 마감 가능 목록에서 선택해 확정해야 저장됩니다.';
    };
  };
  if(admin)el('confirm').onclick=async()=>{
    if(locked)return;
    const lines=selectedLines().map(({id,amount,vat,source,reason,rateIds})=>source==='review'?{id,amount,vat,source,reason}:{id,amount,vat,source,rateIds});
    if(!lines.length)return;
    locked=true;host.inert=true;totals();
    try{await save(lines,sum(lines,'amount'),sum(lines,'vat'));}
    catch(e){el('notice').textContent=e.message+' · 기간 오더를 다시 조회해 저장 여부를 확인하세요.';selected.clear();}
    finally{locked=false;host.inert=false;if(el('orders')===queueTable)draw();}
  };
  draw();
}
