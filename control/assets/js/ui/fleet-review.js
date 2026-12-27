import {qualificationValues,QUALIFICATION_OPTIONS} from '../core/driver-qualification.js';
import {registrationValues} from '../core/vehicle-registration.js';
import {esc,todayStr} from '../core/utils.js';

const preferences=new WeakMap();
const labels={attention:'확인 대상',expired:'기한 경과',soon:'30일 이내',missing:'미입력',review:'재확인',all:'전체'};
const valid=s=>/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const normalize=value=>String(value??'').replace(/[\s-]/g,'').toLowerCase();

export function reviewRow(record,driver,today){
  const flags=new Set(), notes=[], dates=[];
  let nearest=Infinity;
  function issue(type,msg){flags.add(type);notes.push(msg);}
  function deadline(label,date,optional=false){
    if(!date){if(!optional)issue('missing',label+' 만료일 미입력');return;}
    if(!valid(date)){issue('review',label+' 날짜 확인');return;}
    const days=(Date.parse(date)-Date.parse(today))/86400000;
    nearest=Math.min(nearest,days);
    dates.push(label+' '+date);
    if(days<0)issue('expired',label+' '+(-days)+'일 경과');
    else if(days<=30)issue('soon',label+(days?' '+days+'일 남음':' 오늘 만료'));
  }
  let name,sub,stamp;
  if(driver){
    const q=qualificationValues(record);
    name=record.name;sub=record.vehicleNo;
    deadline('면허',q.licenseExpiry,true);
    if(!q.licenseType)issue('missing','면허 종류 미입력');
    for(const [key,label,ok] of [['cargoStatus','운송자격','held'],['reviewStatus','담당자 확인','confirmed'],['trainingStatus','안전교육','completed'],['ppeStatus','보호구','provided']]){
      if(!q[key])issue('missing',label+' 미등록');
      else if(q[key]!==ok)issue('review',label+' '+(QUALIFICATION_OPTIONS[key][q[key]]||'확인 필요'));
    }
    stamp=q.verifiedAt;
    if(stamp&&(!valid(stamp)||stamp>today))issue('review','자격 확인일 점검');
  }else{
    const v=registrationValues(record);
    name=v.plateNo;sub=record.driverName;
    deadline('검사',v.inspectionExpiry);
    deadline('보험',record.insuranceExpiry);
    for(const [key,label] of [['model','차명'],['manufacturedAt','제작연월'],['year','연식']]){
      if(!String(v[key]??'').trim())issue('missing',label+' 미입력');
    }
    const confirmed=record.registration?.confirmedAt;
    stamp=confirmed&&Number.isFinite(Date.parse(confirmed))?new Date(Date.parse(confirmed)+32400000).toISOString().slice(0,10):'';
    if(stamp>today)issue('review','등록증 확인일 점검');
  }
  if(!stamp)issue('missing',driver?'자격 확인일 미입력':'등록증 확인 기록 없음');
  if(flags.size)flags.add('attention');
  flags.add('all');
  return {record,name,sub,flags,notes,dates,nearest,stamp,search:normalize([name,sub,...notes].join(' '))};
}

export function mountFleetReview(view,records,driver,edit,upload){
  const today=todayStr(),rows=records.map(r=>reviewRow(r,driver,today));
  const rank=r=>r.flags.has('expired')?0:r.flags.has('soon')?1:r.flags.has('review')?2:r.flags.has('missing')?3:4;
  rows.sort((a,b)=>rank(a)-rank(b)||a.nearest-b.nearest||String(a.name).localeCompare(String(b.name),'ko'));
  const key=driver?'기사 자격':'차량 등록·검사·보험';
  const saved=preferences.get(view);
  const pref=saved?.key===key?saved:{key,mode:'attention',query:'',cutoff:'',open:false,page:0};
  preferences.set(view,pref);
  const box=document.createElement('details');
  box.className='card card-pad';
  box.open=pref.open;
  const count=k=>rows.filter(r=>r.flags.has(k)).length;
  box.innerHTML=`<summary><strong>${key} 점검</strong> · 확인 대상 ${count('attention')} / ${rows.length} · 기한 경과 ${count('expired')} · 30일 이내 ${count('soon')}</summary>
    <p class="small muted">${today} 기준 · 중복 항목은 대상별로 한 번씩 집계합니다. ${driver?'면허 기한은 해당하는 경우만 입력합니다. 담당자가 증빙을 확인한 뒤 자격 상태를 변경하세요.':'등록증 확인일은 등록증 반영 기록 기준입니다. 일반 수정일과 다를 수 있습니다.'}</p>
    <div class="toolbar"><select class="select" aria-label="점검 구분">${Object.entries(labels).map(([k,v])=>`<option value="${k}">${v} (${count(k)})</option>`).join('')}</select>
    <input class="input" type="search" aria-label="점검 대상 검색" placeholder="기사명, 차량번호, 확인 항목">
    <label class="field">확인일이 다음 날짜 이전이거나 기록 없음<input class="input" type="date" max="${today}" data-cutoff></label>
    <button class="btn" data-clear>조건 초기화</button>
    ${upload?'<button class="btn" data-upload>등록증 대조·반영</button>':''}</div>
    <p role="status"></p><div data-results></div>
    <button class="btn" data-prev>이전</button> <button class="btn" data-next>다음</button>`;
  const get=s=>box.querySelector(s),select=get('select'),input=get('input'),cutoff=get('[data-cutoff]');
  cutoff.value=pref.cutoff;
  select.value=pref.mode;input.value=pref.query;
  function draw(){
    const query=normalize(pref.query);
    const list=rows.filter(r=>r.flags.has(pref.mode)&&r.search.includes(query)&&(!pref.cutoff||!valid(r.stamp)||r.stamp<pref.cutoff));
    pref.page=Math.max(0,Math.min(pref.page,Math.ceil(list.length/15)-1));
    const start=pref.page*15,part=list.slice(start,start+15);
    get('[role=status]').textContent=list.length?`${list.length}건 중 ${start+1}–${start+part.length} · 기한 경과와 임박 순`:'해당 조건에 맞는 대상이 없습니다.';
    get('[data-results]').innerHTML=part.map((r,i)=>`<div class="section"><div class="section-head"><strong>${esc(r.name||'미입력')} · ${esc(r.sub||'연결 정보 없음')}</strong>
      <button class="btn btn-sm" data-update="${i}">${driver?'자격 수정':'차량 수정'}</button></div>
      <div>${esc(r.notes.join(' · ')||'점검 항목 이상 없음')}</div>
      <p class="small muted">${esc([...r.dates,(driver?'자격':'등록증')+' 확인일 '+(r.stamp||'기록 없음')].join(' · '))}</p></div>`).join('');
    get('[data-results]').querySelectorAll('[data-update]').forEach((button,i)=>button.onclick=()=>edit(part[i].record));
    get('[data-prev]').disabled=!start;get('[data-next]').disabled=start+15>=list.length;
    for(const id of ['prev','next'])get('[data-'+id+']').hidden=list.length<=15;
  }
  box.ontoggle=()=>{pref.open=box.open;if(box.open)draw();};
  select.onchange=input.oninput=()=>{pref.mode=select.value;pref.query=input.value;pref.page=0;draw();};
  cutoff.onchange=()=>{
    if(!cutoff.reportValidity()){cutoff.value=pref.cutoff;return;}
    pref.cutoff=cutoff.value;
    if(pref.cutoff)select.value='all';
    select.onchange();
  };
  get('[data-clear]').onclick=()=>{input.value=cutoff.value=pref.cutoff='';select.value='attention';select.onchange();};
  if(upload)get('[data-upload]').onclick=upload;
  for(const id of ['prev','next'])get('[data-'+id+']').onclick=()=>{pref.page+=id==='next'?1:-1;draw();box.scrollIntoView({block:'start'});};
  view.querySelector('.toolbar').before(box);
  if(box.open)draw();
}
