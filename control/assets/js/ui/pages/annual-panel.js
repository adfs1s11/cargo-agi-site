import {units,labels} from './profit-form.js';
import {sheet,months,rates} from './profit-model.js';
import {parseAnnual,planData,planTabs,planIds,aggregateGaps,quarters,comparePeriod} from './annual-plan.js';
import {esc,loadWorkbookLibrary} from '../../core/utils.js';

const num=x=>x==null?'—':(Math.round(x)||0).toLocaleString('ko-KR');
const percent=x=>x==null?'—':(x*100).toFixed(1)+'%';
const amount=(r,x)=>rates.includes(r)?percent(x):num(x);
const name=r=>({35:'매출총이익률',65:'영업이익률',69:'세전이익률'})[r]||labels[r].replace(/\s+/g,'').replace(/^[ⅠⅡⅢⅣⅤⅥ]\./,'');
const measures=[5,16,34,35,36,37,64,65,68,69];
const dept=id=>units[id]||planTabs[planIds.indexOf(id)];
const quarter=p=>p.length===12?'연간':Math.ceil(p[0]/3)+'분기';
const table=(heads,body)=>'<table><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table>';
function entry(key,r,c,css=''){
 const diff=c.delta(r),isRate=rates.includes(r);
 return `<tr class="${css}"><th>${key}</th><td>${amount(r,c.full[r])}</td><td>${amount(r,c.included.length?c.plan[r]:null)}</td><td>${amount(r,c.actual[r])}</td><td class="${diff<0?'pf-minus':''}">${diff==null?'—':(diff>0?'+':'')+(isRate?(diff*100).toFixed(1)+'%p':num(diff))}</td><td>${isRate?'—':percent(c.pct(r))}</td></tr>`;
}
export function renderComparison(host,book,year,id,period,projected,source,metric){
 const c=comparePeriod(book,year,id,period),m=Number(metric);
 const estimate=projected.filter(v=>c.included.includes(v));
 const count=c.included.length,what=estimate.length?'실적 + 추정':'실적';
 const heads=['항목','기간 계획','비교 계획',what,'차이','달성률'];
 const groups=period.length===12?quarters:[period];
 const trend=groups.map(p=>p.map(v=>entry(v+'월'+(estimate.includes(v)?' 추정':''),m,comparePeriod(book,year,id,[v]),estimate.includes(v)?'ap-est':'')).join('')+entry(quarter(p)+' 합계',m,comparePeriod(book,year,id,p),'total')).join('')+(period.length===12?entry('연간 합계',m,c,'total'):'');
 const status=count?c.included.join('·')+'월'+(estimate.length?'　/　'+estimate.join('·')+'월은 직전 2개월 평균 추정':''):'실적 미집계 · 기간 계획만 표시';
 host.innerHTML=`<div class="pf-head"><div><b>M&amp;M통운㈜　/　${esc(dept(id))}</b><h3>${year}년 ${quarter(period)} 계획 대비 ${what}</h3></div><div class="pf-meta">${esc(source)}<br>공급가 기준　·　원</div></div>
 <div class="pf-kpis">${[5,34,36,64].map(r=>`<div>${name(r)}<strong class="${c.actual[r]<0?'pf-minus':''}">${num(c.actual[r])}</strong><small>계획 대비　${c.delta(r)>0?'+':''}${num(c.delta(r))}</small></div>`).join('')}</div>
 <p class="ap-basis"><b>비교 기준</b>　${status}　·　비교 계획은 실적·추정이 있는 월만 합산합니다. 차이는 ${what}에서 비교 계획을 뺀 값입니다.</p>
 ${count&&!c.fullPlan?'<p class="pf-warn">비교할 월의 계획이 없거나 일부만 등록되어 차이와 달성률을 표시하지 않습니다.</p>':''}
 <div class="pf-scroll">${table(heads,measures.map(r=>entry(name(r),r,c,[34,64].includes(r)?'total':'')).join(''))}</div>
 <h4>${name(m)}　/　월별·분기별 추이</h4>
 <div class="pf-scroll">${table(['기간',...heads.slice(1)],trend)}</div>
 <p>달성률은 계획이 양수인 금액만 표시합니다. 비용의 양수 차이는 계획 초과입니다. 이익률 차이의 단위는 %p입니다.</p>`;
}
export function annualPanel(host,{rpc,allowed,owner,changed,alive,choice}){
 const el=k=>host.querySelector('[data-'+k+']');
 host.innerHTML=`<div class="pf-tools"><b data-current></b><button data-reload>계획 새로고침</button>
 <label data-select hidden><input type="checkbox" checked data-use> 등록 계획 사용</label>
 ${owner?'<button class="primary" data-open>사업계획 업로드</button>':''}</div>
 <div data-upload hidden><p>연도는 엑셀 A2에서 읽습니다. 25개 시트의 F~Q열(1~12월, 원 단위)을 검증하고 저장 전 원본 합계와 차이를 보여드립니다.</p>
 <input type="file" accept=".xlsx" data-file><div data-preview></div></div>
 <p role="status" data-notice></p><details data-mapping hidden><summary>부서 연결 및 원본 합계 차이</summary><div data-map></div></details>`;
 let stored=null,year=null,generation=0,busy=false,preview=null,pending=false,error='';
 const valid=v=>allowed()&&host.isConnected&&generation===v;
 const note=t=>{el('notice').textContent=t;el('notice').classList.toggle('pf-warn',/실패|중지|확인 필요/.test(t));};
 const previewClear=()=>{preview=null;el('preview').replaceChildren();el('file').value='';};
 const selected=()=>el('use').checked;
 const active=()=>selected()&&stored?.items;
 const kind=entry=>entry?.original?'original':'revised';
 const label=entry=>entry?.original?'최초 계획':'수정 계획';
 const variants=record=>[record,record?.alternative].filter(r=>r?.items);
 let preferred='original';
 const effective=()=>variants(stored).find(p=>kind(p)===preferred)||stored;
 function checkRecord(res,y){
  if(res?.year!==y||!Number.isInteger(res.revision)||!!res.revision!==!!res.items)throw Error('사업계획 응답을 확인하세요.');
  if(res.alternative&&(!res.items||!res.alternative.items||res.original===res.alternative.original))throw Error('최초·수정 계획의 구분을 확인하세요.');
  for(const record of variants(res))planData(record.items);
 }
 function describe(data){
  const gaps=aggregateGaps(data);
  return `<p>계획표의 부서별 원본 합계를 우선합니다. 수입차는 평택·테슬라·화성·김포, 경기지사 계는 경기지사·KG지사·경기지사(지원)·사업지원팀을 합산합니다. 렌터카와 KG는 팀 합계로 비교합니다. 일진은 회의자료 설정에서 실적 부문을 선택해야 합니다. 보세운송(부산)을 선택하면 해당 부문의 비교표에도 일진 계획을 표시합니다.</p>
  <p>판매간접비와 간접·지원·공통비를 일반관리비로 묶습니다. 지입차주 산재·고용보험료는 원가성 복리후생비, 상품매출원가는 상품 원가 등으로 표시합니다. 금액이 없는 세부 칸은 합계 검증 후 0원으로 반영합니다.</p>
  ${gaps.length?'<p class="pf-warn">연간 원본 합계와 세부 부문 합계의 차이　·　임의 배분하지 않습니다.</p>'+table(['부문','항목','원본 − 세부 합산(원)'],gaps.map(g=>'<tr><th>'+esc(dept(g.id))+'</th><td>'+name(g.r)+'</td><td>'+num(g.diff)+'</td></tr>').join('')):'<p>주요 부문 연간 합계 일치</p>'}`;
 }
 function paint(){
  const record=effective(),rev=record?.revision;
  choice.parentElement.hidden=!rev;
  choice.disabled=pending||busy||!rev;
  choice.replaceChildren();
  if(!selected())choice.add(new Option('브라우저 계획','local'));
  for(const key of ['original','revised']){
   const entry=variants(stored).find(p=>kind(p)===key);
   if(entry)choice.add(new Option(label(entry),key));
  }
  if(rev)choice.value=selected()?kind(record):'local';
  el('current').textContent=year+'년 사업계획　'+(pending?'조회 중…':error?'조회 실패':rev?label(record)+' · '+new Date(record.stamp).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'}):'등록본 없음');
  el('select').hidden=!rev&&!error;el('mapping').hidden=!rev;
  if(!rev){el('map').replaceChildren();}
  else {
   const data=planData(record.items);
   el('map').innerHTML=describe(data)+'<h4>'+label(record)+'　·　연간 합계(원)</h4><div class="pf-scroll">'+table(['계획표 시트','실적표 연결','매출액','매출총이익','일반관리비','영업이익'],planIds.map((id,i)=>{
    const a=sheet({0:{plan:data}},0,'plan',id);
    const label=units[id]||(id===40?'일진 연결 설정 참고':'경기지사 계에 합산');
    return '<tr><th>'+esc(planTabs[i])+'</th><td>'+esc(label)+'</td>'+[5,34,36,64].map(r=>'<td>'+num(a[r])+'</td>').join('')+'</tr>';
   }).join(''))+'</div>';
  }
  el('reload').disabled=busy||pending;el('file').disabled=busy||pending||!!error;
  el('use').disabled=busy||pending;if(el('open'))el('open').disabled=busy;
 }
 async function load(y){
  if(!allowed()||busy)return;
  const v=++generation;
  if(year!==y)preferred='original';
  year=y;stored=null;pending=true;error='';previewClear();note('');el('use').checked=true;paint();changed();
  try{
   const res=await rpc('mm_annual_plan',{p_year:y});
   if(!valid(v))return;
   checkRecord(res,y);
   stored=res;
  }catch(e){if(valid(v)){error=e.message;note('계획 조회 실패 · '+error+'　다시 조회하거나 등록 계획 사용을 해제하세요.');}}
  finally{if(valid(v)){pending=false;paint();changed();}}
 }
 el('reload').onclick=()=>load(year);
 el('use').onchange=()=>{paint();changed();};
 choice.onchange=e=>{
  e.stopPropagation();
  if(!allowed()||!alive()||busy||pending||!variants(stored).some(r=>kind(r)===choice.value)){paint();return;}
  preferred=choice.value;el('use').checked=true;
  paint();changed();
 };
 if(owner)el('open').onclick=()=>{el('upload').hidden=!el('upload').hidden;previewClear();note(error);};
 el('file').onchange=async()=>{
  const f=el('file').files[0];previewClear();
  if(!f||!allowed()||!owner||busy||!alive())return;
  const v=++generation;note('엑셀 양식과 합계를 확인하고 있습니다…');
  try{
   if(!/\.xlsx$/i.test(f.name)||f.size>12*1024*1024)throw Error('12MB 이내의 xlsx 파일을 선택하세요.');
   const XLSX=await loadWorkbookLibrary(),bytes=await f.arrayBuffer();
   if(!valid(v))return;
   const item=parseAnnual(XLSX.read(bytes,{type:'array',sheetRows:166,cellHTML:false}));
   const current=item.year===year?stored:await rpc('mm_annual_plan',{p_year:item.year});
   if(!valid(v)||!alive())return;
   if(!current||current.year!==item.year||!Number.isInteger(current.revision))throw Error('해당 연도의 등록본을 확인하세요.');
   checkRecord(current,item.year);
   const same=variants(current).find(p=>JSON.stringify(p.items)===JSON.stringify(item.items));
   if(same){note(item.year+'년 '+label(same)+'과 동일합니다. 다시 등록할 필요가 없습니다.');return;}
   const previous=variants(current).find(r=>!r.original)||current;
   const data=planData(item.items),old=previous.items?planData(previous.items):null;
   preview={...item,rev:current.revision};
   const read=(id,obj)=>sheet({0:{plan:obj}},0,'plan',id);
   el('preview').innerHTML=`<h4>${item.year}년 사업계획 미리보기　·　25개 시트　/　12개월</h4>
    <p>${current.revision?'수정 계획으로 등록합니다. 최초 계획은 보존합니다.':'최초 계획으로 등록합니다.'} 실적과 마감 자료는 변경하지 않습니다.</p>
    <div class="pf-scroll">${table(['원본 부서','매출액','매출총이익','일반관리비','영업이익',previous.items?label(previous)+' 대비 영업이익':'기존 대비 영업이익'],planIds.map((id,i)=>{
     const a=read(id,data);
     return '<tr><th>'+esc(planTabs[i])+'</th>'+[5,34,36,64].map(r=>'<td>'+num(a[r])+'</td>').join('')+'<td>'+num(old?a[64]-read(id,old)[64]:null)+'</td></tr>';
    }).join(''))}</div>${describe(data)}<div class="pf-tools"><button data-save class="primary">${item.year}년 ${item.rev?'수정':'최초'} 계획으로 반영</button><button data-cancel>취소</button></div>`;
   note('검증 완료 · 아직 저장하지 않았습니다.');
   el('cancel').onclick=()=>{previewClear();note('');};
   el('save').onclick=save;
  }catch(e){if(valid(v))note('업로드 중지 · '+e.message);}
 };
 async function save(){
  if(!preview||busy||!owner||!alive()||!allowed())return;
  const item=preview;
  if(!confirm(item.year+'년 '+(item.rev?'수정':'최초')+' 계획으로 등록할까요? 기존 계획 이력과 실적·마감은 유지됩니다.'))return;
  busy=true;const v=++generation;paint();changed();el('save').disabled=el('cancel').disabled=true;note('계획 저장 중…');
  try{
   const res=await rpc('mm_annual_plan',{p_year:item.year,p_revision:item.rev,p_items:item.items});
   if(!valid(v))return;
   if(res.year!==item.year||!res.revision||JSON.stringify(res.items)!==JSON.stringify(item.items))throw Error('저장된 금액과 입력액을 다시 확인하세요.');
   checkRecord(res,item.year);
   preferred=kind(res);year=item.year;stored=res;error='';el('use').checked=true;el('upload').hidden=true;previewClear();
   note(year+'년 '+label(res)+' 반영 완료 · 25개 부서 시트');
  }catch(e){if(valid(v)){note('저장 확인 필요 · '+e.message+'　새로고침 후 등록본을 확인하세요.');previewClear();}}
  finally{busy=false;if(valid(v)){paint();changed(year);}}
 }
 return {load,busy:()=>busy,blocked:()=>pending||busy||!!error&&selected(),active:()=>!!active(),
  data:iljin=>active()?planData(effective().items,iljin):null,
  label:()=>pending?'계획 조회 중':error&&selected()?'등록 계획 조회 실패':active()?label(effective()):'브라우저 계획'};
}
