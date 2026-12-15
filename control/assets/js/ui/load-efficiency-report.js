import {matchMany} from '../core/multi-search.js';
import {esc} from '../core/utils.js';
import {combineEfficiency} from '../core/load-efficiency.js';
import {reviewDemand} from '../core/two-car-demand.js';

const n=value=>Number(value||0).toLocaleString('ko-KR');
const rate=(a,b)=>b?(100*a/b).toFixed(1)+'%':'—';
const table=(labels,rows)=>'<div class="table-scroll"><table class="data"><thead><tr>'+labels.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+
  (rows.map(row=>'<tr>'+row.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')||'<tr><td colspan="'+labels.length+'">해당 자료가 없습니다.</td></tr>')+'</tbody></table></div>';
const card=(heading,body)=>'<section class="card card-pad"><h3>'+heading+'</h3>'+body+'</section>';

function metric(label,value,unit,detail){
  return '<div class="kpi"><div class="kpi-label">'+esc(label)+'</div><div class="kpi-value">'+n(value)+'<small>'+esc(unit)+'</small></div><div class="kpi-foot">'+esc(detail)+'</div></div>';
}

export function renderEfficiencyReport(months,confirmedOnly=false,filter='',reviews=months.map(m=>reviewDemand(m.demand.lots)),section='demand'){
  const stats={},routes=new Map(),models=new Map(),days=new Map();
  for(const r of reviews){
    for(const [k,v] of Object.entries(r.totals))stats[k]=(stats[k]||0)+v;
    for(const [k,v] of r.routes)routes.set(k,(routes.get(k)||0)+v);
    for(const [k,v] of r.days)days.set(k,v);
    for(const [name,counts] of r.models){
      const model=models.get(name)||{};
      for(const [k,v] of Object.entries(counts))model[k]=(model[k]||0)+v;
      models.set(name,model);
    }
  }
  const {buckets,models:actual}=combineEfficiency(months,confirmedOnly);
  const actualModels=new Map([...actual].map(([key,v])=>[JSON.parse(key)[0],v]));
  const equipment=[...buckets].map(([key,v])=>[...JSON.parse(key),v]).sort((a,b)=>a[0]-b[0]||b[2].trips-a[2].trips);
  const names=[...new Set([...models.keys(),...actualModels.keys()])].filter(name=>matchMany(name,filter))
    .sort((a,b)=>(models.get(b)?.same||0)+(models.get(b)?.near||0)-(models.get(a)?.same||0)-(models.get(a)?.near||0)||a.localeCompare(b,'ko'));
  const monthly=reviews.map(({totals:t},i)=>[months[i].month,n(t.units),n(t.same),n(t.near),n(t.solo),n(t.large),n(t.review+t.pending),n(t.open)]);
  if(section==='demand')return '<section class="card card-pad"><h2>2대 장비를 늘리면 어느 구간에 투입할 수 있나요?</h2><div class="grid grid-4">'+
    metric('동일 도착지',stats.same,'조','같은 날·같은 상차지에서 한 곳으로 일반 차량 정확히 2대')+
    metric('인접 도착지',stats.near,'조','같은 날·같은 상차지에서 가까운 두 지점으로 각 1대')+
    metric('초대형 SUV 단독',stats.solo,'대','담당자가 장비별 단독 상차 조건을 지정한 물량')+
    metric('대형 카캐리어 우선',stats.large,'대','같은 도착지 일반 차량 3대 이상은 함께 유지')+
    '</div><p>예를 들어 평택에서 같은 전시장으로 4대가 나가는 날은 4대 모두 대형 장비 우선 물량입니다. 같은 전시장으로 정확히 2대가 나가는 날은 2대 장비 후보 1조입니다. 월별로 후보가 꾸준한지 본 뒤, 아래의 반복 구간에서 투입할 노선을 찾으세요.</p></section>'+
    card('월별 편성 기회',table(['월','분석 물량(대)','동일 2대(조)','인접 1+1(조)','단독 조건(대)','대형 우선(대)','차종·혼적 확인(대)','미결합 1대(대)'],monthly)+
    '<p>인접은 배차 편성과 같은 기준으로 명시된 시·구가 일치하거나 담당자가 지정한 지점에서 각각 1대씩 짝지은 예시입니다. 한 대는 한 조에만 포함합니다. 주소가 상세한 브랜드는 인접 조합이 더 많이 식별됩니다. 지점명만 있는 거래처는 인접 지점 묶음을 추가해 비교하세요. 실제 이동거리·납기·상차 가능 시간·고객별 제한은 배차 전에 확인하세요.</p>')+
    card('반복되는 2대 편성 구간',table(['편성 유형','상차지','하차지','발생 일수'],[...routes].sort((a,b)=>b[1]-a[1]).slice(0,30).map(([k,v])=>[...JSON.parse(k),n(v)]))+
    '<p>동일·인접 편성이 반복된 상위 30구간입니다. 전체 조회 기간에 단독 상차까지 포함해 후보가 있었던 날은 '+n(days.size)+'일, 하루 최대 후보는 '+n(Math.max(0,...days.values()))+'회입니다. 증차 대수를 정할 때는 같은 시간대에 필요한 장비 수와 하차 후 복귀시간을 함께 확인하세요.</p>');
  if(section==='models')return card('상품차종별 2대 장비 검토','<p>모든 수치는 상품차량 대수입니다. 같은 목적지로 2대를 묶은 후보 1조는 이 표에서 2대로 표시됩니다. 오른쪽 끝 열은 기사·장비·회전이 확인된 과거 배차 중 정원 2대 장비로 실제 운송한 물량입니다. 후보 물량과 실적은 겹칠 수 있습니다.</p>'+table(['대표 차종 / 출고명','동일 2대 물량','인접 1+1 물량','단독 조건','대형 우선','차종·혼적 확인','미결합','실제 2대 장비 운송'],names.map(name=>{
      const v=models.get(name)||{};return [name,n(v.same),n(v.near),n(v.solo),n(v.large),n((v.review||0)+(v.pending||0)),n(v.open),n(actualModels.get(name)?.twoUnits)];
    })))+card('단독 상차 여부를 확인할 차종','<p>에스컬레이드·내비게이터·유콘·익스페디션 계열과 차종 미확인 물량 중 '+n(stats.review)+'대가 확인 대상입니다. 같은 구간에서 혼적 판단을 보류한 일반 차량은 '+n(stats.pending)+'대입니다. 전체 확인 대상은 아래와 같습니다.</p>'+table(['차종','확인 대상(대)'],[...models].filter(([,v])=>v.review).sort((a,b)=>b[1].review-a[1].review).map(([name,v])=>[name,n(v.review)])));
  if(section==='actual')return card('정원별로 실제 몇 대씩 실었나요?','<p>배차 당시 기사·장비·회전이 확인된 기록을 정원과 장비 형식별로 모았습니다. 같은 정원의 장비라도 실제 배차 회전이 적으면 특정 날짜의 영향이 크므로 회전 수를 함께 보세요.</p>'+table(['정원','장비 형식','실제 배차 회전','운송 대수','평균 대수/회','적재율','만차율'],equipment.map(([cap,type,v])=>[cap+'대',type,n(v.trips),n(v.units),(v.units/v.trips).toFixed(2),rate(v.units,v.slots),rate(v.full,v.trips)]))+
    '<p><b>읽는 예</b> 정원 2대 장비가 두 번 운행해 각각 2대와 1대를 실었다면 평균은 1.5대/회, 적재율은 75%(3대 ÷ 4자리), 만차율은 50%(만차 1회 ÷ 전체 2회)입니다.</p><p>과거에 장비를 바꾼 경우 위의 명부 정원 포함을 해제하면 당시 확정 편성에 정원이 남은 회전만 비교할 수 있습니다. 유류비·거리·단가는 이 지표에 포함되지 않습니다.</p>');
  return card('기사·장비 세트 기록 품질',table(['월','식별 세트 회전','세트 식별 운송(건)','동일 회전 충돌(건)','배정 정보 보완(건)','업체 실기사 확인(건)','기사 미배정(건)'],months.map(m=>{
      const c=m.crew.counts;return [m.month,n(m.crew.trips),n(c.ready),n(c.conflict),n(c.partial),n(c.carrier),n(c.pending)];
    }))+'<details><summary>보완 항목별 건수</summary>'+table(['월','기사 확인','당시 장비번호 확인','회전 확인'],months.map(m=>[m.month,n(m.crew.gaps.driver),n(m.crew.gaps.equipment),n(m.crew.gaps.turn)]))+'<p>한 운송에 두 항목이 비어 있으면 양쪽에 표시합니다.</p></details><p>운송일·기사·당시 장비번호·회전을 기준으로 묶습니다. 같은 회전에 장비 또는 기사가 겹친 기록은 실제 장비 효율 집계에서 제외합니다. 주문 식별 충돌 등 보류 건은 아래 자료 범위에서 확인하세요.</p>')+
    card('분석 범위와 보류 자료','<p>월별 배차판 최종 기록을 사용합니다. 같은 날짜·차대번호·구간이 겹치면 운영 원장을 우선하고, 취소·지원·연기·미출고는 후보에서 제외합니다. 식별이나 수량이 충돌하면 해당 구간을 보류합니다. 장비 정원 미확인·초과 회전은 실제 적재율 계산에서 제외합니다.</p>'+
    table(['월','식별·수량 등 보류 건','영향 구간 보류','정원 미확인 회전','회전 자료 불확실','정원 초과 확인'],months.map(m=>[m.month,n(m.demand.held),n(m.demand.blocked),n(m.unknown),n(m.questionable),n(m.over)])));
}
