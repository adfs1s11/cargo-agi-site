import {matchMany} from '../assets/js/core/multi-search.js';
// Shared presentation only. Authorization and vehicle scope remain server-enforced.
export const STAGES = ['입항·하역','검수','운송','도착'];
export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function rawStageOf(row, name) {
  const value = Array.isArray(row.stages) ? row.stages.find(s => s.name === name) : row.stages?.[name];
  const status = !value ? '대기' : Array.isArray(row.stages) ? value.status : value.skipped ? '생략' : '완료';
  return {name, date: value?.date || '', status: ['완료','생략','대기'].includes(status) ? status : '대기'};
}
export function stageOf(row,name){
 if(name!=='입항·하역')return rawStageOf(row,name);
 const a=rawStageOf(row,'입항'),b=rawStageOf(row,'하역');
 if(a.status==='대기'||b.status==='대기')return {name,date:'',status:'대기',partial:a.status!=='대기'?'입항 확인·하역 대기':''};
 return {name,date:b.date,status:a.status==='생략'||b.status==='생략'?'생략':'완료'};
}
export function currentStage(row) {
  const last = STAGES.filter(s => stageOf(row,s).status !== '대기').at(-1);
  if(last==='운송'&&stageOf(row,last).status==='완료')return '운송 중';
  return last ? `${last}${stageOf(row,last).status === '생략' ? ' 생략' : ' 완료'}` : '입항·하역 대기';
}

export const brands=['Mercedes-Benz','Volvo'];
export function brandLabel(brand){
  return brand==='Mercedes-Benz'?'벤츠':brand==='Volvo'?'볼보':'상용';
}
export function customerBrand(rows,customer){
  if(!rows.length)return '';
  const brand=rows[0].brand;
  if(!brands.includes(brand)||!customer?.trim()||rows.some(r=>r.brand!==brand||r.customer!==customer))
    throw Error('고객과 브랜드가 일치하지 않아 조회할 수 없습니다. 담당자에게 문의하세요.');
  return brand;
}
const arrivalFields=[['vessel','선명','선명 미입력'],['voyage','항차','항차 미정'],['eta','입항예정일','예정일 미입력']];
const arrivalKey=v=>String(v??'').trim().replace(/\s+/g,' ').toUpperCase()||'__missing__';
export function arrivalControls(prefix=''){
  return arrivalFields.map(([key,label])=>`<label>${label} <select class="select" id="${prefix}${key}"><option value="">전체 ${label}</option></select></label>`).join('');
}
export function matchesArrival(row,criteria){
  return arrivalFields.every(([key])=>!criteria[key]||arrivalKey(row[key])===criteria[key]);
}
// Feed only the current brand and customer. Changing an upstream choice clears dependent options.
export function arrivalFilter(root,prefix,changed){
  const fields=arrivalFields.map(([key])=>root.querySelector('#'+prefix+key));
  const read=()=>Object.fromEntries(arrivalFields.map(([key],i)=>[key,fields[i].value]));
  const describe=()=>fields.filter(s=>s.value).map(s=>s.selectedOptions[0].textContent).join(' · ')||'전체 선명·항차';
  let source=[];
  function update(rows,resetFrom=fields.length){
    source=rows;
    arrivalFields.forEach(([key,label,missing],i)=>{
      const field=fields[i],current=i<resetFrom?field.value:'';
      const choices=new Map();
      for(const row of rows){
        const value=arrivalKey(row[key]);
        if(!choices.has(value))choices.set(value,String(row[key]??'').trim()||missing);
      }
      const keys=[...choices.keys()].sort((a,b)=>a.localeCompare(b,'ko',{numeric:true})*(key==='eta'?-1:1));
      field.replaceChildren(new Option('전체 '+label,''),...keys.map(k=>new Option(choices.get(k),k)));
      field.value=choices.has(current)?current:'';
      if(field.value)rows=rows.filter(row=>arrivalKey(row[key])===field.value);
    });
  }
  fields.forEach((field,i)=>field.onchange=()=>{update(source,i+1);changed();});
  return {read,describe,update,reset:()=>update(source,0)};
}
export function filterRows(rows, {q='',brand='',customer='',stage='',from='',to='',...arrival} = {}) {
  if(!brands.includes(brand))return [];
  q=q.trim().toLowerCase();
  return rows.filter(r => r.brand===brand && (!customer || r.customer===customer) && matchesArrival(r,arrival) && (!stage || currentStage(r)===stage)
    && (!from || String(r.eta||'')>=from) && (!to || (!!r.eta && String(r.eta)<=to))
    && (!q || matchMany(['vin','bl','contract','model','vessel','voyage','origin','destination','customer'].map(k=>r[k]).join(' '),q)));
}
export function stageCounts(rows){return STAGES.map(name=>{const counts={name,완료:0,생략:0,대기:0};rows.forEach(r=>counts[stageOf(r,name).status]++);return counts;});}
const stageLabel=name=>name==='운송'?'출발':name;
const progressLabel=name=>name==='운송'?'출발':'완료';
export function dashboard(rows) {
 const counts=stageCounts(rows),cards=[['조회 차량',rows.length],['입항·하역 대기',counts[0].대기],...counts.map(c=>[c.name==='운송'?'누적 출발':c.name+' 누적 완료',c.완료])];
 return `<div class="truck-kpis">${cards.map(([label,n])=>`<article><span>${esc(label)}</span><strong>${n.toLocaleString('ko-KR')}<small>대</small></strong></article>`).join('')}</div><p class="truck-muted">조회 차량 ${rows.length}대 기준 · 출발한 차량은 운송 중이며 실제 도착 확인 후 도착 완료로 표시됩니다. 다음 단계로 진행해도 이전 단계 완료에 포함하며, 단계별 숫자를 합산하지 않습니다. 입항·하역은 사전 확인, 검수부터 운송사 관리 단계입니다. 생략은 완료에서 제외합니다.</p><div class="truck-progress">${counts.map(c=>{const percent=rows.length?Math.round(c.완료/rows.length*100):0;return `<article><b>${stageLabel(c.name)}</b><div>${progressLabel(c.name)} <strong>${c.완료}</strong> · 생략 ${c.생략} · 대기 ${c.대기}</div><div>전체 ${rows.length}대 중 ${c.완료}대 ${progressLabel(c.name)} · ${percent}%</div><progress max="${rows.length||1}" value="${c.완료}" aria-label="${stageLabel(c.name)} 누적 ${c.완료}대 / 전체 ${rows.length}대, ${percent}%"></progress></article>`;}).join('')}</div>`;
}
export function table(rows, {selectable=false,selected=new Set(),showCustomer=true,brand=rows[0]?.brand}={}) {
  return `<div class="truck-scroll"><table class="truck-data"><thead><tr>${selectable?'<th class="truck-no-print">선택</th>':''}<th>브랜드 / VIN / 차종</th><th>${showCustomer?'거래처 / ':''}B/L / ${brand==='Volvo'?'차대번호':'계약'}</th><th>선명 / 항차 / 입항예정</th><th>출발 → 도착</th><th>현재 단계</th>${STAGES.map(s=>`<th>${stageLabel(s)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${selectable?`<td class="truck-no-print"><input type="checkbox" data-truck-select="${esc(r.id)}" aria-label="${esc(r.vin)} 선택" ${selected.has(r.id)?'checked':''}></td>`:''}<td><b>${esc(r.brand)}</b><br>${esc(r.vin)}<br>${esc(r.model)}</td><td>${showCustomer?esc(r.customer)+'<br>':''}${esc(r.bl)}<br>${esc(r.contract)}</td><td>${esc(r.vessel||'선명 미입력')}<br>${esc(r.voyage||'항차 미정')}<br>${esc(r.eta||'미입력')}</td><td>${esc(r.origin)} → ${esc(r.destination)}</td><td>${esc(currentStage(r))}</td>${STAGES.map(s=>{const v=stageOf(r,s);return `<td><span class="truck-badge ${v.status==='완료'?'done':v.status==='생략'?'skip':''}">${v.status==='완료'?progressLabel(s):v.status}</span><br>${esc(v.date)}</td>`;}).join('')}</tr>`).join('')||`<tr><td colspan="${selectable?10:9}">조회 조건에 해당하는 차량이 없습니다.</td></tr>`}</tbody></table></div>`;
}
export function stageOptions(){return ['입항·하역 대기',...STAGES.flatMap(s=>[s==='운송'?'운송 중':s+' 완료',s+' 생략'])].map(s=>`<option>${s}</option>`).join('');}
export function printReport(rows, title, subtitle='', options={}) {
  const frame=document.createElement('iframe');frame.title='상용트럭 인쇄 문서';frame.style.cssText='position:fixed;width:1px;height:1px;bottom:0;left:0;border:0';
  const css=new URL('view.css',import.meta.url).href;
  frame.onload=()=>{const win=frame.contentWindow;win.addEventListener('afterprint',()=>frame.remove(),{once:true});win.focus();win.print();setTimeout(()=>frame.remove(),120000);};
  frame.srcdoc=`<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(title)}</title><link rel="stylesheet" href="${esc(css)}"></head><body class="truck-report"><h1>${esc(title)}</h1><p>${esc(subtitle)}</p>${dashboard(rows)}${table(rows,options)}</body></html>`;
  document.body.append(frame);
}
