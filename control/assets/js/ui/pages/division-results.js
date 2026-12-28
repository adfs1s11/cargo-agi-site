import {workspaceProfile,workspaceRpc,supabaseMode,readFinanceSheet} from '../../core/supabase-session.js';
import {canOpenPage} from '../../core/workspace-access.js';
import {esc} from '../../core/utils.js';
import {units,labels} from './profit-form.js';
import {groups,months,sum,sheet} from './profit-model.js';
import {ids,leaves,heads,annual,period,fromBook} from './division-model.js';

import {journalLabel,actualOptions,selectedYear,journalLine} from './actual-journal.js';
import {attachJournal} from './actual-upload.js';

const order=[37,8,...ids.filter(i=>i!==37&&i!==8)];
const fmt=v=>v==null?'—':Math.round(v).toLocaleString('ko-KR');
const pct=v=>v==null?'—':(v*100).toFixed(2)+'%';
const diff=(a,b)=>a==null||b==null?null:a-b;
const progress=(a,b)=>a==null||!b?null:a/b;
const zeros=()=>[0,0,0,0];
const targets=['매출 증감률','매출총이익률 증감(%p)','인건비 증감률','기타 판관비 증감률'];
const nav=['손익 현황','수입차 대조','거래처별 전표','2027 사업계획','업로드 검증','손익표·전표 차이'];
const planTitle=['부서','연 매출','매출총이익','매총이익률','판관비 인건비','판관비','영업이익','영업이익률'];
const pnlTitle=['구분','손익 매출','직접운송비','매출원가','매출총이익','판관비 인건비','판관비','영업이익','전표 매출','전표 직접운송비'];
const importTitle=['승인월','손익 매출','전표 매출','매출 차이','손익 직접운송비','부서 운송비','지사 미배부액','참고 매입','매입 차이'];
const bodyRow=(cells,accent=false)=>'<tr'+(accent?' class="dv-sum"':'')+'>'+cells.map((x,i)=>i?'<td>'+x+'</td>':'<th>'+x+'</th>').join('')+'</tr>';
const table=(labels,body)=>'<div class="dv-scroll"><table><thead>'+bodyRow(labels)+'</thead><tbody>'+body.join('')+'</tbody></table></div>';
const card=(name,value)=>'<div><span>'+name+'</span><strong>'+value+'</strong></div>';
const moneyRow=([label,...values],accent)=>bodyRow([esc(label),...values.map(fmt)],accent);
const planRow=(name,[sales,gp,pay,cost])=>[name,sales,gp,progress(gp,sales),pay,cost,diff(gp,cost),progress(diff(gp,cost),sales)];
const pnlRow=(name,[rev,freight,cost,labor,admin,sales,buy])=>[name,rev,freight,cost,diff(rev,cost),labor,admin,diff(diff(rev,cost),admin),sales,buy];
const metrics=[5,10,16,22,34,36,37,59,64,66,67,68];
const metricName=r=>labels[r].replace(/^[ⅠⅡⅢⅣⅤⅥ.\s]+/,'').replaceAll(' ','');
const compareHeader=['구분','집계표','전표(배부 전)','차이(집계표−전표)'];
function comparison(data,id,ms){
 const a=sheet({0:{v:data.ledger}},0,'v',id,ms),b=sheet({0:{v:data.journalLedger}},0,'v',id,ms);
 return (name,r)=>[name,a[r],b[r],a[r]==null&&b[r]==null?null:(a[r]??0)-(b[r]??0)];
}
function download(tabs,year,reported){
 const X=globalThis.XLSX,wb=X.utils.book_new();
 for(const [name,rows] of tabs){
  const s=X.utils.aoa_to_sheet(rows);
  s['!cols']=rows[0].map((v,i)=>({wch:i?Math.max(19,v.length*2+4):30}));
  for(const key of Object.keys(s)){
   if(s[key].t!=='n')continue;
   const c=X.utils.decode_cell(key).c;
   s[key].z=(name==='사업계획27'&&[1,2,3,4,7,11].includes(c))?'0.00%':'#,##0;[Red](#,##0);0';
  }
  X.utils.book_append_sheet(wb,s,name);
 }
 X.writeFile(wb,year?year+(reported?'년_부서실적_'+reported+'_전표대조.xlsx':'년_부서실적_전표기준_배부전.xlsx'):'부서실적2026_사업계획2027.xlsx',{compression:true});
}
export default function render(view,{params}={}){
 let year=selectedYear(params);
 const owner=workspaceProfile()?.financeOwner===true;
 const online=supabaseMode(),uid=workspaceProfile()?.id;
 const allowed=()=>online&&uid&&workspaceProfile()?.id===uid&&canOpenPage(workspaceProfile()?.role,'division-results');
 if(!allowed())throw Error('손익 메뉴 권한을 확인하세요.');
 const key='mm.division.26.v1.'+(uid||'offline');
 let raw=localStorage.getItem(key),data=JSON.parse(raw||'null'),parties=[],pending=null,worker=null;
 let remote=false,revision=0,sourceRates=null;
 const planKey=key+'.scenario';
 let planRaw=localStorage.getItem(planKey);
 let unit=37,quarter=0,tab=0,metric=64;
 view.innerHTML=`<section id="division-results">
 <div class="dv-bar"><h2>부서별 실적·계획</h2><select data-year aria-label="실적 연도">${Array.from({length:31},(_,i)=>'<option>'+(2020+i)+'</option>').join('')}</select>
 <select data-actual-source aria-label="실적 기준" hidden></select>
 <button data-upload class="dv-primary" ${owner?'':'hidden'}>실적 전표 업로드</button><input data-journal-file type="file" accept=".xls,.xlsx" multiple hidden>
 <button data-reload hidden>실적 새로고침</button><a data-monthly href="#/profit">월별 손익표 열기</a> <a href="#/profit?tab=brand">브랜드 시뮬레이션</a>
 <a data-template href="templates/division-input.xlsx" download="실적26_업로드서식.xlsx">2026 서식</a>
 <button data-google class="dv-primary" ${online?'':'hidden'}>구글시트 새로고침</button>
 <button data-browser ${online?'':'hidden'}>브라우저 자료</button>
 <button data-file>2026 파일 불러오기(브라우저)</button><input data-open type="file" accept=".xlsx,.xls" multiple hidden>
 <button data-export>엑셀 저장</button></div>
 <p data-basis></p>
 <div data-journal-box aria-live="polite"></div>
 <details><summary>실적 전표 업로드 안내</summary><p>관리자가 회계 시스템의 전사 전표 원본(.xls·.xlsx)을 선택합니다. 승인년월을 기준으로 읽습니다. 상·하반기 파일은 함께 선택할 수 있습니다. 한 달을 추가하거나 수정할 때는 그달 전체 전표를 선택하세요. 분개번호 중복과 차대를 확인한 후 월별 검증표에서 서버 반영을 선택합니다.</p>
 <p>운송사업부 소속 전표만 손익에 포함합니다. 지사 공통 전표는 지사 합계로만 반영하며 본사 인건비와 공통비는 배부 전입니다. 2026년은 기존 구글시트에서 관리합니다.</p></details>
 <p data-reading></p>
 <details data-help><summary>2026년 전표와 손익표 불러오는 방법</summary>
 <p>메뉴를 열면 손익원장26, 1~11월 전표 집계표와 사업계획27을 조회합니다. 전사12월의 A2부터 12월 분개만 붙여 넣고 새로고침하세요. 손익원장26의 12월 세부 금액이 모두 입력되기 전에는 12월 전표만 대조하고 계획은 기존 손익 기준을 유지합니다.</p>
 <p>수동 파일은 구글시트에서 파일 → 다운로드 → Microsoft Excel을 선택한 다음 내려받은 파일을 올리세요. 분할한 전표는 상반기와 하반기를 함께 선택하세요. 원본 전표가 있으면 요약표의 전표 금액을 다시 계산합니다.</p>
 <p>월별실적26 탭, 38개 시트의 손익표 또는 업로드 서식을 지원합니다. 전표만 올리면 기존 손익과 대조하고 이전 전표 집계는 교체됩니다. 승인년월의 숫자 2026.1은 10월로 읽습니다.</p>
 <p>부서별 집계와 계획만 이 브라우저에 저장합니다. 거래처별 내역은 현재 화면에서만 볼 수 있습니다. 원본과 확정 마감은 변경하지 않습니다.</p></details>
 <p role="status"></p><div data-preview></div>
 <div data-panel hidden><div class="dv-bar"><select aria-label="부서" data-unit>${order.map(i=>'<option value="'+i+'">'+esc(units[i])+'</option>').join('')}</select>
 <select aria-label="기간" data-quarter>${['연간','1분기','2분기','3분기','4분기'].map((q,i)=>'<option value="'+i+'">'+q+'</option>').join('')}</select>
 <span data-scope></span></div>
 <div class="dv-tabs">${nav.map((s,i)=>'<button data-tab="'+i+'">'+s+'</button>').join('')}</div>
 <div data-body></div></div>
 <div data-empty><h3>2026년 손익과 2027년 사업계획</h3><p>구글시트를 조회하거나 정리된 엑셀 파일을 불러오세요. 전표 원본과 손익표는 함께 선택할 수 있습니다.</p>
 <button data-local>이 브라우저의 월별 손익 불러오기</button></div></section>`;
 const root=view.querySelector('#division-results'),get=s=>root.querySelector(s);
 const ok=()=>root.isConnected&&allowed();
 const msg=t=>get('[role=status]').textContent=t;
 const panel=get('[data-body]');
 const reading=s=>get('[data-reading]').textContent=s;
 function stopRead(){
  revision++;get('[data-google]').disabled=false;
 }
 const stamp=()=>remote?'구글시트 · '+data.notice+' · '+new Date(data.readAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'브라우저 자료';
 function showLocal(){
  stopRead();pending=null;worker?.terminate();worker=null;parties=[];remote=false;
  raw=localStorage.getItem(key);data=JSON.parse(raw||'null');
  get('[data-preview]').replaceChildren();reading(stamp());msg('');draw();
 }
 async function refresh(){
  if(!online||!ok())return;
  const current=++revision;
  worker?.terminate();worker=null;pending=null;get('[data-preview]').replaceChildren();
  get('[data-google]').disabled=true;reading('구글시트 조회 중…');msg('');
  try{
   const r=await readFinanceSheet('division');
   if(!ok()||current!==revision)return;
   if(!r.data?.actual||!r.data?.unique)throw Error('실적 집계표를 확인하세요.');
   const {parties:detail,...summary}=r.data;
   planRaw=localStorage.getItem(planKey);
   sourceRates=summary.rates;
   data={...summary,rates:planRaw?JSON.parse(planRaw):sourceRates,notice:r.notice,readAt:r.readAt};
   parties=detail;remote=true;reading(stamp());draw();
  }catch(e){
   if(ok()&&current===revision)reading('구글시트 조회 실패 · '+e.message+' · '+(data?stamp()+' 유지':'이전 자료 없음'));
  }finally{if(current===revision)get('[data-google]').disabled=false;}
 }
 const getActual=()=>fromBook(JSON.parse(localStorage.getItem('mm.profit.v1.'+(uid||'offline'))||'{}'));
 function save(next){
  stopRead();
  if(!ok())return false;
  try{
   if(localStorage.getItem(key)!==raw)throw Error('다른 탭에서 변경되었습니다. 새로고침하세요.');
   const json=JSON.stringify(next);
   localStorage.setItem(key,json);raw=json;data=next;return true;
  }catch(e){msg('저장 실패 · '+e.message);return false;}
 }
 function preview(result){
  pending=result;
  const n=Object.values(result.actual).filter(row=>row[0]!=null).length;
  const box=get('[data-preview]');
  box.innerHTML='<h3>반영 전 확인</h3><p>손익 '+fmt(n)+'개 부서·월 · '+(result.cached?'검증표 기준 분개 ':'고유 분개 ')+fmt(result.unique)+'건 · 중복 제외 '+fmt(result.dup)+'건</p>'+
   '<p>'+[result.hasActual?'손익 교체':'기존 손익 유지',result.unique||Object.values(result.actual).some(r=>r[5]!=null||r[6]!=null)?'전표 대조액 교체':'기존 전표 유지',result.hasPlan?'계획 증감률 교체':'기존 증감률 유지'].join(' · ')+'</p>'+
   result.warnings.map(w=>'<p class="dv-warn">'+esc(w)+'</p>').join('')+
   '<button data-confirm class="dv-primary">현재 브라우저에 반영</button> <button data-cancel>취소</button>';
  get('[data-cancel]').onclick=()=>{pending=null;box.replaceChildren();msg('불러오기를 취소했습니다.');};
  get('[data-confirm]').onclick=()=>{
   const r=pending;if(!r||!ok())return;
   const hasV=r.unique||Object.values(r.actual).some(row=>row[5]!=null||row[6]!=null);
   const old=JSON.parse(raw||'null')?.actual||{},actual={};
   for(const k of new Set([...Object.keys(old),...Object.keys(r.actual)])){
    const base=(r.hasActual?r.actual:old)[k]||Array(7).fill(null);
    const comp=(hasV?r.actual:old)[k]||Array(7).fill(null);
    actual[k]=[...base.slice(0,5),...comp.slice(5,7)];
   }
   const prev=JSON.parse(raw||'null');
   const info=hasV?r:prev;
   const next={actual,rates:r.hasPlan?r.rates:(prev?.rates||{}),extra:info?.extra||{},audit:info?.audit||{},cached:!!info?.cached,unique:info?.unique||0,dup:info?.dup||0,warnings:[...new Set([...r.warnings,...(!hasV&&prev?prev.warnings:[])])]};
   if(!save(next))return;
   parties=hasV?r.parties:[];remote=false;reading(stamp());
   pending=null;box.replaceChildren();msg('저장했습니다. 원본과 확정 마감에는 영향을 주지 않습니다.');quarter=0;get('[data-quarter]').value='0';tab=0;draw();
  };
 }
 get('[data-file]').onclick=()=>{if(discard())get('[data-open]').click();};
 get('[data-local]').onclick=()=>{
  stopRead();reading(stamp());const actual=getActual();
  if(!Object.keys(actual).length){msg('저장된 2026년 실적이 없습니다. 실적 엑셀을 불러오세요.');return;}
  preview({actual,hasActual:true,unique:0,dup:0,warnings:['월별 손익의 세부 부문만 불러옵니다. 운송사업부 총계에 별도 반영한 마감액은 제외됩니다.']});
 };
 get('[data-open]').onchange=e=>{
  stopRead();reading(stamp());const files=[...e.target.files];e.target.value='';if(!files.length||!ok())return;
  worker?.terminate();pending=null;get('[data-preview]').replaceChildren();msg('분개번호를 대조하고 있습니다…');
  worker=new Worker(new URL('./division-worker.js',import.meta.url));
  const task=worker;
  task.onmessage=({data:r})=>{
   if(!ok()||worker!==task){task.terminate();return;}
   if(r.status){msg(r.status);return;}
   task.terminate();worker=null;msg(r.error||'검증 완료');if(r.result)preview(r.result);
  };
  task.onerror=()=>{task.terminate();if(ok())msg('파일을 분석하지 못했습니다. 파일 형식과 메모리 사용량을 확인하세요.');};
  task.postMessage(files);
 };
 const scope=()=>months.filter(m=>!quarter||Math.ceil(m/3)===quarter);
 const actualMonths=()=>months.filter(m=>leaves.some(i=>data.actual[[i,m]]?.slice(0,5).some(v=>v!=null)));
 const line=(id,ms)=>data.journal?journalLine(data,id,ms):period(data.actual,id,ms);
 function imports(ms,name){
  const [rev,freight,,,,sales,buy]=line(8,ms);
  const extra=sum(ms.map(m=>data.extra[m]?.[1])),compare=sum([buy,extra]);
  return [name,rev,sales,diff(sales,rev),freight,buy,extra,compare,diff(compare,freight)];
 }
 function renderPnl(ms){
  const notes=data.warnings.filter(w=>w.includes('반영 범위')||w.includes('불일치'));
  const totals=pnlRow('누계',line(unit,ms));
  panel.innerHTML=notes.map(w=>'<p class="dv-warn">'+esc(w)+'</p>').join('')+'<div class="dv-cards">'+card('매출',fmt(totals[1]))+card('매출총이익',fmt(totals[4]))+card('영업이익',fmt(totals[7]))+card('영업이익률',pct(progress(totals[7],totals[1])))+'</div>'+
   '<h3>'+esc(units[unit])+' · 월별 손익</h3>'+table(pnlTitle,[moneyRow(totals,true),...ms.map(m=>moneyRow(pnlRow(m+'월',line(unit,[m]))))])+
   '<h3>부서별 비교 · 선택 기간</h3>'+table(pnlTitle,order.map(i=>moneyRow(pnlRow(units[i],line(i,ms)),!!groups[i])))+
   '<p>전표 매출·직접운송비는 해당 부서로 연결된 전표만 합산합니다. 경기지사 미배부액은 수입차 대조에서 확인하세요. 직접운송비는 매출원가에, 인건비는 판관비에 포함됩니다. 전표 대조액은 손익에 더하지 않습니다. 합계 행과 세부 행은 중복 합산하지 마세요.</p>';
 }
 function renderDifference(ms){
  const values=comparison(data,unit,ms);
  const row=(label,id,p)=>comparison(data,id,p)(label,metric);
  const summary=values('선택 기간',metric);
  panel.innerHTML='<h3>'+esc(units[unit])+' · 손익실적 집계표와 전표 대조</h3>'+
   '<p>차이는 집계표에서 배부 전 전표를 뺀 금액입니다. 한쪽만 금액이 있으면 미입력 쪽은 차이 계산에서 0원으로 봅니다. 부서 이동, 계정 분류와 배부 차이가 포함될 수 있습니다.</p>'+
   table(compareHeader,metrics.map(r=>moneyRow(values(metricName(r),r),r===metric)))+
   '<div class="dv-bar"><h3>월별·부서별 차이</h3><select data-metric aria-label="대조 항목">'+metrics.map(r=>'<option value="'+r+'"'+(r===metric?' selected':'')+'>'+esc(metricName(r))+'</option>').join('')+'</select></div>'+
   table(compareHeader,[moneyRow(summary,true),...ms.map(m=>moneyRow(row(m+'월',unit,[m])))])+
   '<h3>부서별 '+esc(metricName(metric))+' · 선택 기간</h3>'+
   table(compareHeader,order.map(i=>moneyRow(row(units[i],i,ms),!!groups[i])));
  get('[data-metric]').onchange=e=>{metric=+e.target.value;renderDifference(ms);};
 }
 function renderParties(ms){
  panel.innerHTML='<h3>수입차 거래처 · 승인월별 분개</h3><input type="search" aria-label="거래처 또는 부서" placeholder="거래처 또는 부서 검색"><div data-list></div>';
  const input=get('[type=search]');
  function filter(){
   const rows=parties.filter(r=>ms.includes(+r[1])&&(r[0]+' '+r[2]).toLowerCase().includes(input.value.trim().toLowerCase()));
   get('[data-list]').innerHTML=parties.length?table(['부서','승인월','거래처','분개 수','매출','직접운송비'],[bodyRow(['선택 합계','','',...[3,4,5].map(i=>fmt(sum(rows.map(r=>+r[i]))))],true),...rows.map(r=>bodyRow([esc(r[0]),esc(r[1])+'월',esc(r[2]),...r.slice(3,6).map(fmt)]))]):'<p>거래처 정보는 저장하지 않습니다. 전표나 수입차거래처26 탭이 있는 파일을 다시 선택하세요.</p>';
  }
  input.oninput=filter;filter();
 }
 function renderPlan(ms){
  if(!ms.length){panel.innerHTML='<p>손익표를 등록하면 전년 실적을 바탕으로 계획을 계산합니다.</p>';return;}
  const base=annual(data.actual,data.rates,unit,ms);
  const inputRows=leaves.map(i=>bodyRow([esc(units[i]),...(data.rates[i]||zeros()).map((v,j)=>'<input type="number" step="any" data-id="'+i+'" data-index="'+j+'" aria-label="'+esc(units[i])+' '+targets[j]+'" value="'+Number((v*100).toFixed(6))+'">')]));
  const calc=(i,r)=>bodyRow(planRow(units[i],r).map((x,j)=>j===0?esc(x):[3,7].includes(j)?pct(x):fmt(x)),!!groups[i]);
  panel.innerHTML='<h3>'+esc(units[unit])+' · 2027년 연간 기준안</h3><div class="dv-cards">'+card('계획 매출',fmt(base[0]))+card('매출총이익',fmt(base[1]))+card('판관비',fmt(base[3]))+card('영업이익',fmt(diff(base[1],base[3])))+'</div>'+
   '<p>2026년 '+ms.join(', ')+'월 입력분을 '+ms.length+'개월로 나눈 뒤 12개월로 환산합니다. 초기 증감률은 0%입니다. 일부 부서의 미입력 월은 연간 환산 시 합계에서 빠집니다.</p>'+
   '<p>매출·인건비·기타 판관비는 증감률(%)을 적용합니다. 매출총이익률은 전년 대비 변동 폭(%p)을 입력합니다. 예를 들어 11%에서 12%로 올리려면 1을 입력하세요.</p>'+
   (remote?'<p>'+(planRaw?'브라우저에 저장한 증감률을 적용 중입니다.':'사업계획27의 증감률을 적용 중입니다.')+' 수정값은 이 브라우저에만 저장됩니다. <button data-original>시트 증감률로 복원</button></p>':'')+
   '<form><button class="dv-primary" type="submit">증감률 적용 및 저장</button> <span data-dirty></span>'+table(['세부 부서',...targets],inputRows)+'</form>'+
   '<h3>부서별 사업계획</h3>'+table(planTitle,order.map(i=>calc(i,annual(data.actual,data.rates,i,ms))));
  if(remote)get('[data-original]').onclick=()=>{
   if(!ok()||!confirm('브라우저에 저장한 증감률을 지우고 시트 기준으로 복원할까요?'))return;
   if(localStorage.getItem(planKey)!==planRaw){msg('다른 탭에서 변경되었습니다. 새로고침하세요.');return;}
   stopRead();localStorage.removeItem(planKey);planRaw=null;data.rates=sourceRates;draw();msg('구글시트 증감률을 복원했습니다.');
  };
  const form=get('form');
  form.oninput=()=>{stopRead();reading(stamp());get('[data-dirty]').textContent='아직 적용하지 않은 값이 있습니다.';};
  form.onsubmit=e=>{
   e.preventDefault();const rates={};
   for(const el of form.querySelectorAll('input')){
    const i=+el.dataset.id,j=+el.dataset.index,v=el.valueAsNumber/100;
    if(!Number.isFinite(v)||j!==1&&v< -1){msg('증감률을 확인하세요. 금액의 감소율은 -100%까지입니다.');el.focus();return;}
    (rates[i]??=zeros())[j]=v;
   }
   if(!ok())return;
   if(remote){
    if(localStorage.getItem(planKey)!==planRaw){msg('다른 탭에서 변경되었습니다. 새로고침하세요.');return;}
    const json=JSON.stringify(rates);localStorage.setItem(planKey,json);planRaw=json;data.rates=rates;
    draw();msg('계획 증감률을 이 브라우저에 저장했습니다. 구글시트는 변경되지 않았습니다.');return;
   }
   if(save({...data,rates})){draw();msg('2027년 계획을 다시 계산해 이 브라우저에 저장했습니다.');}
  };
 }
 function draw(){
  if(!ok())return;
  get('[data-panel]').hidden=!data;get('[data-export]').disabled=!data;get('[data-empty]').hidden=!!data||year!==2026;if(!data)return;
  const ms=scope(),basis=actualMonths();
  get('[data-tab="5"]').hidden=!data.statement;
  get('[data-unit]').disabled=![0,3,5].includes(tab);get('[data-quarter]').disabled=tab===3;
  get('[data-scope]').textContent='손익 '+basis.length+'개월 · '+(data.unique?'고유 분개 '+fmt(data.unique)+'건':'요약 자료')+(data.warnings.length?' · 검토 '+data.warnings.length+'건':'');
  for(const el of root.querySelectorAll('[data-tab]'))el.setAttribute('aria-pressed',String(+el.dataset.tab===tab));
  if(tab===0)renderPnl(ms);
  if(tab===5&&data.statement)renderDifference(ms);
  if(tab===1)panel.innerHTML=(data.journal&&!data.statement?'<h3>수입차 · 동일 전표 기준 · 지사 미배부액 별도 표시</h3>':'<h3>수입차 · 손익표와 전표 비교</h3>')+
   table(importTitle,[moneyRow(imports(ms,'누계'),true),...ms.map(m=>moneyRow(imports([m],m+'월')))])+
   '<p>참고 매입은 화성·평택·테슬라·김포의 직접운송비와 경기지사에 기록된 수입차 미배부액의 합입니다. 지사 금액은 적요에 수입차가 명시된 F08530만 포함하며 원장이나 부서 손익을 변경하지 않습니다. 차이는 전표에서 손익을 뺀 값입니다.</p>';
  if(tab===2)renderParties(ms);
  if(tab===3)renderPlan(basis);
  if(tab===4)panel.innerHTML='<h3>'+(data.journal?'전사 검증 · ':'')+(data.cached?'검증표 기준 분개 ':'고유 분개 ')+fmt(data.unique)+'건 · 중복 제외 '+fmt(data.dup)+'건</h3>'+
   data.warnings.map(w=>'<p class="dv-warn">'+esc(w)+'</p>').join('')+
   (data.unique?table(['승인월','분개 수','차변','대변','차대 차이','매출 건수','운송비 건수'],ms.map(m=>{
    const [n,d,c,s,b]=data.audit[m]||[];return moneyRow([m+'월',n,d,c,diff(d,c),s,b]);
   })):'<p>원본 전표를 함께 올리면 월별 차대 검증을 볼 수 있습니다.</p>')+
   '<p>매출은 D 계정의 대변−차변, 매입 대조는 판매직접운송비 F08530의 차변−대변입니다. 부가세는 합산하지 않습니다. 보세운송(상용)은 상용트럭, 렌터카(울산)은 렌터카울산, GM평택쎈터는 GM평택으로 연결합니다.</p>';
 }
 const discard=()=>!get('[data-dirty]')?.textContent||confirm('아직 적용하지 않은 증감률을 취소할까요?');
 get('[data-google]').onclick=()=>{if(discard())refresh();};
 get('[data-browser]').onclick=()=>{if(discard())showLocal();};
 get('[data-unit]').onchange=e=>{if(!discard()){e.target.value=unit;return;}unit=+e.target.value;draw();};
 get('[data-quarter]').onchange=e=>{quarter=+e.target.value;draw();};
 for(const el of root.querySelectorAll('[data-tab]'))el.onclick=()=>{if(discard()){tab=+el.dataset.tab;draw();}};
 get('[data-export]').onclick=()=>{
  if(!ok()||!data)return;
  if(get('[data-dirty]')?.textContent){msg('증감률을 먼저 적용하세요.');return;}
  const ms=actualMonths();
  if(data.journal){
   const label=data.sourceLabel;
   const compareRows=(i,p,period)=>{
    const result=comparison(data,i,p);
    return metrics.map(r=>[units[i],period,...result(metricName(r),r)]);
   };
   download([
    ['월별실적'+year,[[label,...pnlTitle],...order.flatMap(i=>ms.map(m=>[units[i],...pnlRow(m+'월',line(i,[m]))]))]],
    ['부서별누계',[[label,...pnlTitle.slice(1)],...order.map(i=>pnlRow(units[i],line(i,ms)))]],
    ...(data.statement?[['손익표_전표대조',[['부서','기간',compareHeader[0],label,...compareHeader.slice(2)],...order.flatMap(i=>[...compareRows(i,ms,'연간'),...ms.flatMap(m=>compareRows(i,[m],m+'월'))])]]]:[]),
    ['전사검증',[['승인월','분개 수','차변','대변','매출 건수','운송비 건수','열 보정','운송 손익 분개'],...ms.map(m=>[m+'월',...data.audit[m]])]]
   ],year,data.statement?label:null);return;
  }
  download([
   ['월별실적26',[heads,...leaves.flatMap(i=>months.filter(m=>data.actual[[i,m]]?.some(v=>v!=null)).map(m=>[units[i],m,...line(i,[m])]))]],
   ['부서별누계',[pnlTitle,...order.map(i=>pnlRow(units[i],line(i,months)))]],
   ['사업계획27',[['부서',...targets,...planTitle.slice(1)],...order.map(i=>[units[i],...(groups[i]?[null,null,null,null]:data.rates[i]||zeros()),...planRow(units[i],annual(data.actual,data.rates,i,ms)).slice(1)])]],
   ['수입차대조26',[[...importTitle.slice(0,6),'지사 건수',...importTitle.slice(6)],...months.map(m=>{const row=imports([m],m+'월');row.splice(6,0,data.extra[m]?.[0]??null);return row;})]]
  ]);
 };
 const cancelUpload=attachJournal(root,{rpc:workspaceRpc,ok:()=>ok()&&owner,discard,
  ready(){stopRead();worker?.terminate();worker=null;pending=null;get('[data-preview]').replaceChildren();},
  complete(y,count){select(y);msg(count+'개월 서버 등록 및 재조회 일치');}
 });
 const actualSelect=get('[data-actual-source]');
 const preferences={[year]:params?.get('basis')};
 async function select(next){
  actualSelect.hidden=true;actualSelect.onchange=null;
  stopRead();worker?.terminate();worker=null;pending=null;
  const current=revision;
  year=next;tab=0;quarter=0;get('[data-quarter]').value='0';
  remote=false;parties=[];data=null;panel.replaceChildren();msg('');get('[data-preview]').replaceChildren();
  get('[data-year]').value=year;get('[data-monthly]').href='#/profit?year='+year;
  const google=year===2026;
  for(const sel of ['google','browser','template','file','help','tab="3"'])get('[data-'+sel+']').hidden=!google;
  get('[data-reload]').hidden=google;
  get('[data-basis]').textContent=year+'년 승인월 기준 · 공급가(원) · '+(google?'미입력은 — 로 표시합니다.':journalLabel+' · 지사 공통분은 해당 지사 합계에 포함');
  if(google){data=JSON.parse(localStorage.getItem(key)||'null');draw();refresh();return;}
  draw();reading(year+'년 실적 조회 중…');
  try{
   const result=await workspaceRpc('mm_journal_actuals',{p_years:[year]});
   if(!ok()||revision!==current)return;
   const options=actualOptions(result,year);
   options.select(actualSelect,preferences[year]);
   function applySource(){
    if(!ok()||year!==next)return;
    data=options.read(actualSelect.value);parties=data?.parties||[];
    if(!data?.statement&&tab===5)tab=0;
    if(!data)return;
    preferences[year]=data.basis;
    get('[data-monthly]').href='#/profit?year='+year+'&basis='+data.basis;
    get('[data-basis]').textContent=year+'년 '+data.sourceLabel+' · 승인년월 기준 · 단위 원'+(data.statement?' · 손익표·전표 차이 탭에서 영업외수익과 비용까지 비교할 수 있습니다.':' · 지사 공통분은 해당 지사 합계에 포함');
   }
   applySource();
   actualSelect.onchange=()=>{applySource();draw();};
   reading(data?'대조 전표 · 전사 '+fmt(data.unique)+'건 · 운송 손익 '+fmt(sum(Object.values(data.audit).map(a=>a[6])))+'건 · 전사 월별 차대 일치':year+'년 등록된 전표가 없습니다.');
   draw();
  }catch(e){if(ok()&&revision===current)reading('실적 조회 실패 · '+e.message);}
 }
 get('[data-year]').onchange=e=>{if(discard()&&cancelUpload())select(+e.target.value);else e.target.value=year;};
 get('[data-reload]').onclick=()=>{if(cancelUpload())select(year);};
 select(year);
}
