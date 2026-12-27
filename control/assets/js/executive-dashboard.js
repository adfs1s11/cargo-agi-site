import {canOpenPage} from './core/workspace-access.js';
import {workspaceRpc, workspaceProfile, workspaceSession} from './core/supabase-session.js';
import {esc} from './core/utils.js';

const tabs = [['overview','종합 관제'],['pnl_and_plan','손익·사업계획'],['equipment_competitiveness','장비·기사·안전']];
const departments = ['전체','수입차','KGM','GM','상용트럭','포워딩'];
const segments = ['벤츠·딜러','EV·PDI','삼성SDS','국내차','미청구·회송','기타','상용트럭','포워딩'];
const nf = new Intl.NumberFormat('ko-KR',{maximumFractionDigits:1});
const measured = v => v != null && String(v).trim() !== '' && Number.isFinite(Number(v));
const fmt = v => measured(v) ? nf.format(v) : '—';
const ratio = (a,b) => measured(a) && measured(b) && Number(b)!==0 ? fmt(100*a/b)+'%' : '—';
const difference = (a,b) => measured(a) && measured(b) ? a-b : null;
const kst = d => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(d);
function range(preset, end=kst(new Date())) {
 const d=new Date(end+'T00:00:00Z');
 if(preset==='이번 주') d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
 if(['이번 달','분기 누적'].includes(preset)) d.setUTCDate(1);
 if(preset==='분기 누적') d.setUTCMonth(Math.floor(d.getUTCMonth()/3)*3);
 return [d.toISOString().slice(0,10),end];
}
const options = values=>values.map(v=>'<option>'+esc(v)+'</option>').join('');
function table(title,head,rows) {
 return '<section class="ex-panel"><h3>'+esc(title)+'</h3><div class="ex-scroll"><table><thead><tr>'+head.map(v=>'<th scope="col">'+esc(v)+'</th>').join('')+'</tr></thead><tbody>'+
 rows.map(r=>'<tr>'+r.map((v,i)=>i?'<td>'+esc(String(v??'—'))+'</td>':'<th scope="row">'+esc(String(v))+'</th>').join('')+'</tr>').join('')+
 (!rows.length?'<tr><td colspan="'+head.length+'">기간 내 자료 없음</td></tr>':'')+'</tbody></table></div></section>';
}
function cards(items){return '<div class="ex-cards">'+items.map(([label,val,detail])=>'<div class="ex-kpi"><span>'+esc(label)+'</span><strong>'+esc(val)+'</strong><small>'+esc(detail)+'</small></div>').join('')+'</div>';}
function chart(title,rows,key,label,second){
 const w=720,h=148, step=w/Math.max(1,rows.length);
 const peak=Math.max(1,...rows.flatMap(r=>[Number(r[key])||0,Number(r[second])||0]));
 const bars=rows.map((r,i)=>[key,...(second?[second]:[])].map((k,j)=>{
  if(r[k]==null)return '';
  const v=Math.max(0,Number(r[k]))/peak*105;
  return '<rect class="ex-bar-'+j+'" x="'+(i*step+step*(j?.48:.09))+'" y="'+(115-v)+'" width="'+Math.max(.6,step*(second?.36:.78))+'" height="'+v+'"><title>'+esc(r[label]+' · '+fmt(r[k]))+'</title></rect>';
 }).join('')).join('');
 const rates=second?rows.map(r=>r.paired_sale>0&&r.margin!=null?100*r.margin/r.paired_sale:null):[];
 const lower=Math.min(0,...rates.filter(Number.isFinite)), upper=Math.max(1,...rates.filter(Number.isFinite));
 let previous=null;
 const line=rates.map((rate,i)=>{
  if(rate===null){previous=null;return '';}
  const x=step*(i+.5),y=115-100*(rate-lower)/(upper-lower);
  const segment=previous?'<line stroke="#2c4859" stroke-width="2" x1="'+previous.x+'" y1="'+previous.y+'" x2="'+x+'" y2="'+y+'"/>':'';
  previous={x,y};return segment+'<circle fill="#203947" cx="'+x+'" cy="'+y+'" r="3"><title>'+esc(rows[i][label]+' 차익률 '+fmt(rate)+'%')+'</title></circle>';
 }).join('');
 return '<section class="ex-panel"><h3>'+esc(title)+'</h3>'+(rows.length?'<svg role="img" aria-label="'+esc(title)+'" viewBox="0 0 '+w+' '+h+'">'+bars+line+'<text x="2" y="141">'+esc(rows[0][label])+'</text><text x="718" y="141" text-anchor="end">'+esc(rows.at(-1)[label])+'</text></svg>'+(second&&rates.some(Number.isFinite)?'<small>선 · 양쪽 확인분 차익률 ('+fmt(lower)+'% ~ '+fmt(upper)+'%)</small>':''):'<p>기간 내 자료 없음</p>')+'</section>';
}
function overview(d,a,b,admin,dept){
 const s=d.summary,f=d.fleet;
 const missingMoney=s.sale==null&&s.purchase==null?'금액 미입력':'금액 일부 입력';
 const daily=d.days.map(([offset,units])=>({day:new Date(Date.parse(a)+offset*86400000).toISOString().slice(0,10),units}));
 const dailyMax=Math.max(1,...daily.map(r=>Number(r.units)||0));
 const cardsBlock=cards([['배차 원장 유효 운송',fmt(s.units)+'대','배정 '+ratio(s.assigned,s.units)+' · 잔여 '+fmt(s.units-s.assigned)+'대'],
 ['양쪽 금액 확인',Number(s.matched)>0?ratio(s.matched,s.orders):missingMoney,'매출·매입 모두 마감 '+ratio(s.closed,s.orders)],
 ['양쪽 금액 확인분 차익',s.margin==null?missingMoney:fmt(s.margin)+'원','차익률 '+ratio(s.margin,s.paired_sale)+' · 미청구·회송 '+fmt(s.risk)+'건'],
 ['전사 가동 장비',fmt(f.active)+'대','등록 '+fmt(f.registered)+'대 · 상태 확인 '+fmt(f.unknown)+'대'],
 ['전사 안전 현황',fmt(f.due)+'대','보험·검사 30일 이내 만료 · 미결 사고·클레임 '+fmt(d.open_incidents)+'건']]);
 const aux=[];
 if(d.kgm)aux.push(['KGM 전용 배차판',fmt(d.kgm.units)+'대','배정·진행·완료 '+fmt(d.kgm.assigned)+'대']);
 for(const [k,v] of Object.entries(d.trucks||{}))aux.push(['상용 '+k,fmt(v.units)+'대','입항예정일 기준 · 도착 단계 기록 '+fmt(v.arrived)+'대']);
 if(d.forwarding!=null)aux.push(['포워딩',fmt(d.forwarding)+'오더','업무일 기준 · 취소 제외']);
 return cardsBlock+'<div class="ex-alert">양쪽 금액 미확인 '+fmt(difference(s.orders,s.matched))+'건 · 적재량 미설정 '+fmt(f.no_capacity)+'대 · 장비 점검일·결과 미확인 '+ratio(difference(f.registered,f.inspected),f.registered)+' · 안전 보류 '+fmt(f.safety_hold)+'대</div>'+
 '<div class="ex-grid">'+('<section class="ex-panel"><h3>일자별 운송 대수</h3>'+ (daily.length?daily.map(r=>'<div class="ex-daily"><time>'+esc(r.day.slice(5))+'</time><meter min="0" max="'+dailyMax+'" value="'+Number(r.units)+'" aria-label="'+esc(r.day)+' 운송 대수"></meter><b>'+fmt(r.units)+'대</b></div>').join(''):'<p>기간 내 자료 없음</p>')+'</section>')+table('브랜드별 배차와 공급가',['브랜드','운송 대수','배정률','청구(원)','하불(원)'],d.brands.map(r=>[r.brand,fmt(r.units),ratio(r.assigned??0,r.units),fmt(r.sale),fmt(r.purchase)]))+
 table('도착 권역 · 기사 섭외 필요 순',['권역','운송 대수','섭외 필요(대)'],d.regions.map(r=>[r.region,fmt(r.units),fmt(r.pending)]))+
 table('배차 병목과 마감 단계',['구분','건수'],Object.entries({...d.queue,'양쪽 마감':s.closed,'매출만 마감':s.sale_only,'매입만 마감':s.purchase_only,'양쪽 미마감':s.neither}).map(([k,v])=>[k,fmt(v)]))+
 table('기간 안전 활동',['현황','실적'],[['기사 일일점검 제출',fmt(d.safety_activity.daily)+'건'],['작업계획서 제출 차량',fmt(d.safety_activity.plans)+'대'],['테슬라 작업계획서 제출 차량',fmt(d.safety_activity.tesla_plans)+'대'],['실시 확인 교육',fmt(d.training)+'회']])+
 table('별도 업무 원장',['업무','기간 실적','기준'],aux)+'</div>'+
 '<p>배차 원장은 대수, 포워딩은 오더로 집계합니다. KGM 전용 배차판과 별도 업무 원장은 중복 합산하지 않습니다. 장비와 미결 사고는 전사 등록 현황입니다.</p>'+
 (admin?'<a class="btn" href="#/board?date='+esc(b)+'">종료일 배차판 열기</a> <a class="btn" href="#/purchase-closing">매입 마감 열기</a> <a class="btn" href="#/safety">안전점검 열기</a>':'');
}
function profit(d,admin){
 const totals=key=>{const vals=d.months.map(r=>r[key]).filter(v=>v!=null);return vals.length?vals.reduce((a,b)=>a+Number(b),0):null;};
 const sales=totals('sale'),costs=totals('purchase');
 return cards([['연초 이후 청구',fmt(sales),'공급가 · 원'],['연초 이후 하불',fmt(costs),'공급가 · 원'],['비교 가능한 차익',fmt(totals('margin')),'양쪽 확인분 차익률 '+ratio(totals('margin'),totals('paired_sale'))]])+
 chart('월별 청구(파랑) · 하불(노랑)',d.months,'sale','label','purchase')+
 table('거래처군별 실적',['거래처군','운송 대수','청구','하불','차익률','미마감 청구','미마감 하불'],d.groups.map(r=>[r.label,fmt(r.units),fmt(r.sale),fmt(r.purchase),ratio(r.margin,r.paired_sale),fmt(r.open_sales),fmt(r.open_costs)]))+
 table('포워딩 · 통화별 별도 집계',['통화','청구','하불','대납금'],Object.entries(d.forwarding||{}).map(([k,r])=>[k,fmt(r.sale),fmt(r.purchase),fmt(r.advance)]))+
 table(d.year+'년 전사 사업계획',['거래처군','목표 대수','청구 목표','하불 목표'],d.targets.map(t=>[t.segment,fmt(t.units),fmt(t.sales),fmt(t.costs)]))+
 (admin?'<form class="ex-panel ex-plan"><h3>사업계획 목표 편집</h3><label>거래처군<select name="segment">'+options(segments)+'</select></label>'+[['units','목표 대수'],['sales','청구 목표(원)'],['costs','하불 목표(원)']].map(([k,v])=>'<label>'+v+'<input name="'+k+'" required type="number" min="0" step="1"></label>').join('')+'<button class="btn btn-primary">목표 저장</button> <button type="button" class="btn" data-remove>목표 삭제</button><p role="status"></p></form>':'')+
 '<section class="ex-panel ex-sim"><h3>물량·단가 시나리오</h3>'+[['vol','물동량 증감',-50,100,0],['rate','청구 단가 조정',-50,100,0],['share','직영·고정 소화 목표',0,100,50]].map(([k,v,min,max,value])=>'<label>'+v+' <output></output><input aria-label="'+v+'" type="range" name="'+k+'" min="'+min+'" max="'+max+'" value="'+value+'"></label>').join('')+'<p data-estimate></p><small>연초~종료일 실적을 같은 일평균으로 연환산합니다. 고정 장비 목표 대수는 운송 물량 기준입니다. 원가 비교는 양쪽 금액이 확인된 건에 한합니다.</small></section>';
}
function fleet(d){
 const score=r=>{
  if(!r.registered||r.utilization==null||!r.turns_sample||r.turns_sample<10)return ['—','자료 축적'];
  const pts=Math.round(50*Math.min(1,r.utilization)+30*r.checked/r.registered+20*r.active/r.registered);
  return [String(pts),r.held||r.checked<r.registered?'안전보완 필요':pts>=90?'증차 검토':pts>=75?'주력 유지':'적재효율·2대 투입 검토'];
 };
 return '<div class="ex-grid">'+table('장비 구조·적재량별 회전 실적',['구조','적재량','등록','가동','기간 평균 근무일','근무일당 대수','회전당 대수','회전당 하차지'],d.types.map(r=>[r.structure,r.capacity_label,fmt(r.registered),fmt(r.active),fmt(r.days),fmt(r.per_day),fmt(r.per_turn),fmt(r.stops)]))+
 table('장비군 투자 검토',['구조·정원','상품차당 청구(원)','상품차당 차익(원)','등록 장비 점검 양호율','참고 점수','검토 의견'],d.types.map(r=>[r.structure+' · '+r.capacity_label,fmt(r.sale_per_unit==null?null:Math.round(r.sale_per_unit)),fmt(r.margin_per_unit==null?null:Math.round(r.margin_per_unit)),ratio(r.checked,r.registered),...score(r)]))+
 table('고정·용차 등급별 운행',['등급','등록','배정 장비','양쪽 확인 차익(원)'],d.cohorts.map(r=>[r.tier,fmt(r.registered),fmt(r.assigned),fmt(r.margin)]))+
 table('고용 형태별 투입',['소속','등록 기사','월 10일 이상 투입'],d.employers.map(r=>[r.employer,fmt(r.registered),fmt(r.regular)]))+
 table('장비 연식',['차령','등록 대수'],Object.entries(d.ages).map(([k,v])=>[k,fmt(v)]))+'</div><p>잠정 투자 점수는 확인된 10회전부터 표시합니다. 정원 대비 적재율 50점, 장비점검 양호율 30점, 가동 등록률 20점입니다. 초대형 SUV 단독 적재와 복수 하차지 등 개별 운행 조건은 증차 판단 시 함께 확인하세요.</p><p>기사·차량·회전을 함께 확인한 배차만 회전 실적에 포함합니다. 연결 추가 확인 '+fmt(d.missing_trip)+'건. 등록 장비·기사 수는 전사 기준입니다.</p>';
}
export default function executive(view){
 const profile=workspaceProfile(),identity=workspaceSession()?.nonce,admin=profile?.role==='admin';
 if(!identity||(!admin&&!['executive_dashboard','executive'].includes(profile?.role))){view.textContent='경영진 조회 권한이 필요합니다.';return;}
 const planAllowed=canOpenPage(profile.role,'profit');
 let current=0,request=0;
 view.innerHTML='<div class="ex-dashboard"><nav aria-label="경영진 대시보드">'+tabs.map(([,label],i)=>'<button '+(i===1&&!planAllowed?'hidden disabled ':'')+'type="button" data-tab="'+i+'">'+label+'</button>').join('')+'</nav><form class="ex-filter"><label>기간<select name="preset">'+options(['이번 달','오늘','이번 주','분기 누적','직접 지정'])+'</select></label><label>시작일<input name="from" type="date" required></label><label>종료일<input name="to" type="date" required></label><label>운영 부서<select name="dept">'+options(departments)+'</select></label><button class="btn btn-primary">조회</button><small role="status"></small></form><div data-results></div></div>';
 const filter=view.querySelector('.ex-filter'),el=filter.elements,result=view.querySelector('[data-results]'),status=filter.querySelector('small');
 [el.from.value,el.to.value]=range('이번 달');
 const load=async()=>{
  const id=++request, tab=current,from=el.from.value,to=el.to.value,dept=el.dept.value;
  if(tab===1&&!planAllowed)return;
  const alive=()=>view.isConnected&&id===request&&workspaceSession()?.nonce===identity;
  view.querySelectorAll('[data-tab]').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===tab)));
  result.replaceChildren();
  if(!from||!to||to<from||(Date.parse(to)-Date.parse(from))/86400000>365){status.textContent='조회 기간을 366일 이내로 지정하세요.';return;}
  status.textContent='서버 집계 조회 중…';
  try{
   const data=await workspaceRpc('exec_dashboard_'+tabs[tab][0],{p_from:from,p_to:to,p_dept:dept});
   if(!alive())return;
   if(!data?.asof)throw Error('집계 준비 중');
   result.innerHTML=tab===0?overview(data,from,to,admin,dept):tab===1?profit(data,data.edit_plan===true):fleet(data);
   status.textContent='배차 집계 '+new Date(data.asof).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' 기준';
   if(tab===1)bindPlan(data,to);
  }catch(error){if(alive())status.textContent=error.code==='PGRST202'?'운영 서버의 경영 집계 기능 설치 대기 중입니다.':error.status===403?'경영 집계 조회 권한을 확인하세요.':'경영 집계를 불러오지 못했습니다. 조회를 다시 눌러주세요.';}
 };
 function bindPlan(d,to){
  const form=result.querySelector('.ex-plan');
  if(form){
   const f=form.elements,selected=()=>d.targets.find(t=>t.segment===f.segment.value);
   form.querySelector('[data-remove]').hidden=!admin;
   const choose=()=>{const t=selected();for(const k of ['units','sales','costs'])f[k].value=t?.[k]??'';form.querySelector('[data-remove]').disabled=!t;};
   choose();f.segment.addEventListener('change',choose);
   const save=async del=>{
    if(del&&!confirm('선택한 거래처군의 사업계획 목표를 삭제할까요?'))return;
    const buttons=form.querySelectorAll('button');buttons.forEach(b=>b.disabled=true);
    try{await workspaceRpc('exec_business_plan_save',{p_year:d.year,p_segment:f.segment.value,p_version:selected()?.version??0,p_units:Number(f.units.value),p_sales:Number(f.sales.value),p_costs:Number(f.costs.value),p_delete:del});if(form.isConnected)await load();}
    catch{form.querySelector('[role=status]').textContent='저장하지 못했습니다. 다시 조회해 목표의 최신 값을 확인하세요.';buttons.forEach(b=>b.disabled=false);}
   };
   form.addEventListener('submit',e=>{e.preventDefault();save(false);});
   form.querySelector('[data-remove]').addEventListener('click',()=>save(true));
  }
  const sim=result.querySelector('.ex-sim'),year=Number(to.slice(0,4)),start=Date.UTC(year,0,1),annual=(Date.UTC(year+1,0,1)-start)/(Date.parse(to)-start+86400000);
  function change(){
   const rates=Array.from(sim.querySelectorAll('input'),input=>{input.previousElementSibling.textContent=input.value+'%';return Number(input.value)/100;});
   const [volume,rate,share]=rates,sum=key=>d.months.reduce((n,r)=>n+Number(r[key]||0),0),expected=sum('sale')*(1+volume)*(1+rate)*annual,paired=sum('paired_sale'),margin=sum('margin');
   sim.querySelector('[data-estimate]').textContent='예상 연간 청구 '+(d.months.some(r=>r.sale!=null)?fmt(Math.round(expected))+'원':'산출 보류')+' · 비교 가능 차익률 '+ratio(paired*(1+rate)-(paired-margin),paired*(1+rate))+' · 고정 장비 목표 운송 '+fmt(Math.round(sum('units')*(1+volume)*annual*share))+'대/년';
   const cap=d.capacity,usable=el.dept.value==='전체'&&cap?.observed===cap?.registered&&cap?.days>=10&&cap?.units>0;
   const gap=usable?Math.max(0,Math.ceil(sum('units')*(1+volume)*share/(cap.units/cap.observed))-cap.registered):null;
   sim.querySelector('[data-estimate]').textContent+=gap==null?' · 증차·인력 산출 보류 (전사 고정·직영 장비 운행자료 필요)':' · 현재 장비당 처리량 기준 추가 장비 '+fmt(gap)+'대 / 기사 '+fmt(gap)+'명 (장비당 1명)';
  }
  sim.addEventListener('input',change);change();
 }
 filter.addEventListener('submit',e=>{e.preventDefault();load();});
 el.preset.addEventListener('change',()=>{if(el.preset.value!=='직접 지정'){[el.from.value,el.to.value]=range(el.preset.value);load();}});
 [el.from,el.to].forEach(i=>i.addEventListener('change',()=>{el.preset.value='직접 지정';}));
 el.dept.addEventListener('change',load);
 view.querySelectorAll('[data-tab]').forEach((b,i)=>b.addEventListener('click',()=>{current=i;load();}));
 load();
}
