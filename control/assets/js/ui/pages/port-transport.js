import {esc,exportXlsx,nf,todayStr} from '../../core/utils.js';
import {workspaceProfile,workspaceRpc} from '../../core/supabase-session.js';
import {services,brands,stages,sides,monday,weekly} from '../../core/port-transport.js';

import {mountManifest} from '../port-manifest.js';
const options=(map,selected)=>Object.entries(map).map(([k,label])=>`<option value="${esc(k)}" ${k===selected?'selected':''}>${esc(label)}</option>`).join('');
const field=(name,label,value='',type='text',attrs='')=>`<label class="field">${label}<input class="input" name="${name}" type="${type}" value="${esc(value??'')}" ${attrs}></label>`;
const table=(labels,body)=>`<div class="table-scroll"><table class="data"><thead><tr>${labels.map(x=>'<th scope="col">'+esc(x)+'</th>').join('')}</tr></thead><tbody>${body||'<tr><td colspan="'+labels.length+'">조회된 운송이 없습니다.</td></tr>'}</tbody></table></div>`;
const fmt=n=>nf(n)+'원';
const weekHeaders=['주 시작일','업무','브랜드','예정 대수','완료 대수'];
export default async function renderPort(view,{section='port-import'}={}){
 const role=workspaceProfile()?.role,finance=['admin','settlement'].includes(role),edit=['admin','dispatch','safety'].includes(role);
 const today=todayStr(),end=new Date(monday(today)+'T00:00:00Z');end.setUTCDate(end.getUTCDate()+6);
 let from=monday(today),to=end.toISOString().slice(0,10),mode=section==='port-closing'?'sale':'schedule',scope=section==='port-export'?'kgm':section==='port-closing'?'':'imports';
 let manifestPeriod='',stopCounts,vehicles=new Map();
 let rows=[],loaded=false,request=0,closingFilter='',stageFilter='',partyLookup;
 view.innerHTML=`<section class="card card-pad"><div class="toolbar"><label>시작일 <input class="input" type="date" data-from value="${from}"></label><label>종료일 <input class="input" type="date" data-to value="${to}"></label><button class="btn btn-primary" data-load>기간 조회</button><span role="status" data-msg></span></div>
 ${section==='port-import'?'<div data-manifest></div><details class="card-pad" data-legacy><summary>운송 일정 · 마감 · 주간 실적</summary>':''}
 <div class="toolbar"><label>업무 <select class="select" data-scope>${options({'':'전체','imports':'수입 보세 전체',...services},scope)}</select></label><button class="btn" data-export disabled>엑셀 다운로드</button>${edit?'<button class="btn btn-primary" data-add>운송 일정 등록</button>':''}</div>
 <nav class="toolbar" aria-label="업무 보기" data-tabs></nav><div data-result></div>${section==='port-import'?'</details>':''}</section>`;
 const el=k=>view.querySelector('[data-'+k+']'),msg=t=>{el('msg').textContent=t;};
 const within=d=>d&&d>=from&&d<=to;
 const scoped=()=>rows.filter(r=>!scope||(scope==='imports'?r.service!=='kgm':r.service===scope));
 const matches=r=>mode==='schedule'?within(r.planned)&&(!stageFilter||stageFilter===r.stage):
  (within(r.planned)||within(r.completed)||within(r.charges?.[mode]?.closed_on))&&(!closingFilter||(closingFilter==='closed')===!!r.charges?.[mode]?.closed_on);
 const tabs={schedule:'운송 일정',...(finance?sides:{}),weekly:'주간 실적'};
 const moneyHeaders=finance?['매출 마감액','매입 마감액']:[];
 function totals(g){return [g.week,services[g.service],g.brand,g.planned,g.done,...(finance?[g.sale,g.purchase]:[])];}
 function listHeaders(){return ['운송 예정일','업무 / 브랜드','출발지 → 도착지','선박 / 참조 · 차종 · 기사','대수','운송 상태',...(sides[mode]?['거래처','공급가액','마감 상태']:[])];}
 function values(r){
  const c=r.charges?.[mode];
  return [r.planned,services[r.service]+' / '+r.brand,r.origin+' → '+r.destination,[r.vessel,r.reference,vehicles.get(r.id)?.model,vehicles.get(r.id)?.driver_name].filter(Boolean).join(' / '),r.units,stages[r.stage]+(r.completed?' · '+r.completed:''),
  ...(sides[mode]?[c?.party||'',c?.amount??'',c?.closed_on?'마감 · '+c.closed_on:'미마감']:[])];
 }
 function draw(){
  el('tabs').innerHTML=Object.entries(tabs).map(([k,v])=>`<button class="btn ${k===mode?'btn-primary':'btn-ghost'}" aria-pressed="${k===mode}" data-mode="${k}">${sides[k]?v+' 마감':v}</button>`).join('');
  el('export').disabled=!loaded;
  if(!loaded){el('result').innerHTML='';return;}
  if(mode==='weekly'){
   const g=weekly(scoped(),from,to,finance);
   el('result').innerHTML=table([...weekHeaders,...moneyHeaders],g.map(x=>'<tr>'+totals(x).map((v,i)=>'<td>'+esc(i>=3?nf(v):v)+'</td>').join('')+'</tr>').join(''))+
   '<p class="small muted">월요일 시작 주간 기준입니다. 예정 대수는 운송 예정일, 완료 대수는 실제 완료일로 집계합니다. 취소 건은 제외합니다.'+(finance?' 매출·매입은 각 마감일 기준의 확정 공급가액입니다.':'')+'</p>';return;
  }
  const list=scoped().filter(matches),isClosing=!!sides[mode];
  const filter=isClosing?'<label>마감 상태 <select class="select" data-closefilter>'+options({'':'전체',open:'미마감',closed:'마감'},closingFilter)+'</select></label>':'<label>운송 상태 <select class="select" data-stagefilter>'+options({'':'전체',...stages},stageFilter)+'</select></label>';
  el('result').innerHTML='<div class="toolbar">'+filter+'<strong>'+nf(list.length)+'건 · '+nf(list.filter(r=>r.stage!=='cancelled').reduce((n,r)=>n+r.units,0))+'대</strong></div>'+table([...listHeaders(),'처리'],list.map(r=>{
   const c=r.charges?.[mode],closed=!!c?.closed_on;
   return '<tr>'+values(r).map((v,i)=>'<td>'+((isClosing&&i===8)?'<strong class="'+(closed?'badge ok':'badge warn')+'">'+esc(v)+'</strong>':esc(isClosing&&i===7&&v!==''?fmt(v):v))+'</td>').join('')+
   '<td><button class="btn btn-ghost btn-sm" data-row="'+esc(r.id)+'">'+(isClosing?(closed?'마감 내역':'금액·마감'):(edit?'상세·수정':'상세'))+'</button></td></tr>';
  }).join(''))+(isClosing?'<p class="small muted">기간에 예정일·완료일·해당 마감일이 포함된 운송입니다. 금액은 해당 운송 건 전체의 부가세 별도 공급가액입니다.</p>':'');
 }
 async function load(){
  const a=el('from').value,b=el('to').value,days=(Date.parse(b)-Date.parse(a))/86400000;
  if(!Number.isInteger(days)||days<0||days>92){msg('조회 기간을 1~93일로 지정하세요.');return;}
  const seq=++request;
  if(section==='port-import'){
   from=a;to=b;
   if(manifestPeriod!==a+b){
    stopCounts?.();manifestPeriod=a+b;
    const panel=document.createElement('section');el('manifest').replaceChildren(panel);
    stopCounts=mountManifest(panel,{edit,from:a,to:b,onPlannedOnly:()=>{if(panel.isConnected&&!el('legacy').open){mode='schedule';stageFilter='planned';el('legacy').open=true;}},onSchedule:()=>{const details=el('legacy');details.open=true;mode='schedule';stageFilter='planned';draw();details.scrollIntoView({block:'start'});},onSaved:async day=>{
     if(!panel.isConnected)return;
     if(day<a||day>b){el('from').value=day;el('to').value=day;}
     await load();
    }});
   }
   if(!el('legacy').open){msg('');return;}
  }
  msg('운송 일정을 조회하고 있습니다…');
  try{const next=await workspaceRpc('mm_port_transport_read',{p_from:a,p_to:b});
   if(seq!==request||!view.isConnected)return;
   rows=next;from=a;to=b;loaded=true;draw();msg(a+' ~ '+b+' 조회 완료');
   if(section!=='port-export'){
    try{const items=await workspaceRpc('mm_port_vin_read',{p_from:a,p_to:b});if(seq!==request||!view.isConnected)return;vehicles=new Map(items.map(r=>[r.job,r]));draw();}
    catch(err){if(seq===request)msg('일정 조회 완료 · 차량별 기사 조회 지연 · '+err.message);}
   }
  }catch(e){if(seq===request&&view.isConnected)msg('조회 실패 · '+e.message+(loaded?' · 직전 조회 결과를 표시합니다.':''));}
 }
 function dialog(r,account=false){
  const fresh=!r,id=r?.id||crypto.randomUUID(),ver=r?.revision||0,side=mode,c=r?.charges?.[side],closed=!!c?.closed_on;
  const d=document.createElement('dialog');d.className='kgm-dialog card card-pad';
  const s=r?.service||(scope==='kgm'?'kgm':scope==='ph'?'ph':'pls');
  const locked=!fresh&&(!edit||r.schedule_locked);
  d.innerHTML='<form><h3>'+esc(account?sides[side]+' 마감':fresh?'운송 일정 등록':'운송 일정 상세')+'</h3><div class="form-grid">'+(account?
    '<p>'+esc(r.planned+' · '+r.brand+' · '+r.origin+' → '+r.destination+' · '+r.units+'대')+'</p>'+
    field('party',side==='sale'?'매출처':'매입처 / 운송업체',c?.party,'text','required maxlength="160" list="port-party-options"')+
    '<datalist id="port-party-options">'+[...new Set(rows.map(x=>x.charges?.[side]?.party).filter(Boolean))].map(x=>'<option value="'+esc(x)+'">').join('')+'</datalist>'+
    field('amount','건별 공급가액 (부가세 별도, 원)',c?.amount,'number','required min="0" max="999999999999" step="1"')+
    (closed?'<strong>마감일 '+esc(c.closed_on)+'</strong>':''):
    '<label class="field">업무<select class="select" name="service">'+options(services,s)+'</select></label>'+
    field('brand','브랜드',r?.brand||(s==='kgm'?'KGM':''),'text','required maxlength="60" list="port-brands"')+'<datalist id="port-brands"></datalist>'+
    field('planned','운송 예정일',r?.planned||(within(today)?today:from),'date','required')+field('units','상품차 대수',r?.units,'number','required min="1" max="100000" step="1"')+
    field('origin','출발지',r?.origin,'text','required maxlength="160"')+field('destination','도착지',r?.destination,'text','required maxlength="160"')+
    field('vessel','선박명',r?.vessel,'text','maxlength="120"')+field('reference','항차 / 운송 참조번호',r?.reference,'text','maxlength="120"')+
    '<label class="field">운송 상태<select class="select" name="stage">'+options(stages,r?.stage||'planned')+'</select></label>'+
    field('completed','실제 완료일',r?.completed,'date','max="'+today+'"')+field('memo','업무 메모',r?.memo,'text','maxlength="600"'))+
    '</div><p data-error role="alert"></p><div class="toolbar"><button type="button" class="btn" data-dismiss>닫기</button>'+
    (account?(closed?(role==='admin'?'<button class="btn" value="reopen">이 항목 마감 해제</button>':''):'<button class="btn" value="draft">금액 저장</button>'+(role==='admin'&&r.stage==='done'?'<button class="btn btn-primary" value="close">마감 확정</button>':'')):locked?'':'<button class="btn btn-primary" value="schedule">일정 저장</button>')+'</div></form>';
  view.append(d);const f=d.querySelector('form');let saving=false;
  if(account&&!closed){
   partyLookup??=workspaceRpc('tms_billing_parties').catch(()=>{partyLookup=null;return [];});
   partyLookup.then(parties=>{
    if(!d.isConnected)return;
    const names=new Set(rows.map(x=>x.charges?.[side]?.party).filter(Boolean));
    parties.filter(p=>p.kind===(side==='sale'?'sale':'company')).forEach(p=>names.add(p.name));
    d.querySelector('datalist').innerHTML=[...names].sort((a,b)=>a.localeCompare(b,'ko')).map(x=>'<option value="'+esc(x)+'">').join('');
   });
  }
  if(!account&&r?.schedule_locked)d.querySelector('[data-error]').textContent='마감이 확정된 운송입니다. 운송 정보 수정은 마감 해제 후 가능합니다.';
  const close=()=>{if(!saving){d.close();d.remove();}};d.querySelector('[data-dismiss]').onclick=close;
  d.oncancel=e=>{e.preventDefault();close();};
  if(!account){
   const refreshBrands=()=>{const k=f.elements.service.value;d.querySelector('datalist').innerHTML=brands[k].map(b=>'<option value="'+b+'">').join('');f.elements.brand.readOnly=k==='kgm';if(k==='kgm')f.elements.brand.value='KGM';};
   refreshBrands();f.elements.service.onchange=()=>{f.elements.brand.value='';refreshBrands();};
   const completion=()=>{const done=f.elements.stage.value==='done';f.elements.completed.disabled=!done;f.elements.completed.required=done;if(!done)f.elements.completed.value='';else if(!f.elements.completed.value)f.elements.completed.value=today;};completion();f.elements.stage.onchange=completion;
  }
  if(account?closed:locked)f.querySelectorAll('input,select').forEach(x=>x.disabled=true);
  f.onsubmit=async e=>{
   e.preventDefault();if(saving)return;const action=e.submitter?.value;if(!action)return;
   if(['close','reopen'].includes(action)&&!confirm(sides[side]+' 마감을 '+(action==='close'?'확정':'해제')+'할까요?'))return;
   const data=Object.fromEntries(new FormData(f));if(account)data.side=side;
   saving=true;const buttons=[...f.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);
   try{await workspaceRpc('mm_port_transport_save',{p_id:id,p_version:ver,p_action:action,p_data:data});saving=false;close();
    if(action==='schedule'){
     if(scope&&scope!==data.service&&!(scope==='imports'&&data.service!=='kgm')){scope=data.service;el('scope').value=scope;}
     if(data.planned<from||data.planned>to){el('from').value=data.planned;el('to').value=data.planned;}
     if(stageFilter&&stageFilter!==data.stage)stageFilter='';
    }
    await load();
   }catch(err){saving=false;buttons.forEach(b=>b.disabled=false);d.querySelector('[data-error]').textContent=err.message;}
  };d.showModal();
 }
 if(el('legacy'))el('legacy').ontoggle=()=>{if(el('legacy').open)load();};
 el('load').onclick=()=>{manifestPeriod='';return load();};el('scope').onchange=e=>{scope=e.target.value;draw();};if(edit)el('add').onclick=()=>dialog(null);
 el('tabs').onclick=e=>{if(e.target.dataset.mode){mode=e.target.dataset.mode;draw();}};
 el('result').onchange=e=>{if(e.target.hasAttribute('data-closefilter'))closingFilter=e.target.value;else if(e.target.hasAttribute('data-stagefilter'))stageFilter=e.target.value;else return;draw();};
 el('result').onclick=e=>{const id=e.target.closest('[data-row]')?.dataset.row,r=rows.find(x=>x.id===id);if(r)dialog(r,!!sides[mode]);};
 el('export').onclick=()=>{const result=mode==='weekly'?[[...weekHeaders,...moneyHeaders],...weekly(scoped(),from,to,finance).map(totals)]:[listHeaders(),...scoped().filter(matches).map(values)];exportXlsx({[tabs[mode]]:result},'항만운송_'+from+'_'+to+'_'+tabs[mode]+'.xlsx');};
 draw();await load();
}
