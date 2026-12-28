import {koreaDay} from './delivery-query.js';

// Encode Korean character n-grams locally. No raw question, digits or Latin VIN goes to the intent model.
export function intentFeatures(value){
  const cleaned=value.normalize('NFKC').replace(/\s+/g,'').replace(/어제|오늘|내일|금일|모레|익일|다음주|이번주|그중|비야디|비와이디|[0-9]+[년월일]자?/g,'').replace(/[^가-힣]/g,'');
  const set=new Set();
  for(let i=cleaned.length-1;i>=0&&set.size<132;i--){
    let key=17;
    for(let j=i;j<Math.min(i+3,cleaned.length);j++){
      key=(Math.imul(131,key)+cleaned.charCodeAt(j))&32767;
      set.add(key);
    }
  }
  return [...set].sort((a,b)=>a-b);
}

const compact=v=>String(v||'').normalize('NFKC').toUpperCase().replace(/\s+/g,'');
const qty=/몇(?:대|건)|대수|수량|물량|건수|차량수|몇이나|합계|총계|얼마나|모두더|합쳐|증감|규모/;
const explicit=/출고|배송예정|입고|딜러도착|예정일|도착예정/;
const detail=/목록|리스트|명단|상세|내역|나열|차량별/;
const status=/배차|배정|미배차|미배정/;
const continuation=/그중|그가운데|이중|그럼|그러면|같은조건|전날|다음날|이튿날|방금|그차|해당차|그날|거기|그것|여기서|위에서/;
const actual=/실시간|실제|위치|완료됐|배송완료|출고완료|도착완료|인도완료|출고됐|출고되었|출고여부|미출고|배송중|운송중|출발했|도착했|도착했어|도착여부|배송된|배송했|배송한|미배송|진행상황/;
const modelPattern=/SEALION[67]?|(?:씨|시|씰|실)라이(?:언|온)[67]?|ATTO3?|아토3?|DOLPHIN|돌핀|SEAL|씰/;
export function isPlanQuestion(value,previous){
  const t=compact(value);
  if(actual.test(t)||/기사|운전자|비밀번호|전화|계좌|휴대폰|연락|운임|정산|가격|수수료|비용|매출|단가|요금|주소지/.test(t))return false;
  if(/(?:차대번호|VIN|[A-Z0-9]{6,17})/.test(t)&&/(?:오늘|내일|익일|어제|모레|\d[./월-]\d)/.test(t))return true;
  if(status.test(t)&&!explicit.test(t)&&!continuation.test(t)&&!(previous&&/^(미배차|배차된|배차완료|배정된|배정완료|배차대기)/.test(t))){
    return /전시장|권역|지역|차종|도착지|이번주|다음주|부터|까지/.test(t)||modelPattern.test(t)||cities.some(k=>t.includes(k));
  }
  if(explicit.test(t)||/(?:[A-Z0-9]{6,17}).*(?:언제|도착할|오는날)|언제.*[A-Z0-9]{6,17}/.test(t))return true;
  if(/배송|운송/.test(t)&&(cities.some(k=>t.includes(k))||modelPattern.test(t)||/\d월|\d[./-]\d/.test(t)))return true;
  if(/배송현황|운송현황|배송상태|운송일/.test(t)&&!qty.test(t))return false;
  if(/^(?:차대번호로찾기|[A-Z0-9]{6,17})[?!.]*$/.test(t)&&!/^SEALION[67]?$/.test(t))return false;
  if(qty.test(t)||modelPattern.test(t)||detail.test(t)||/전시장|도착지별|권역별|차종별|모델별|들어올차|오는차|오는물|스케줄|일정표|입차|배달|비교|보다|대비|이번주|다음주|지난주|\d+월전체|이번달|다음달|가는차량|도착할차|도착하는차/.test(t))return true;
  if(previous&&(continuation.test(t)||detail.test(t)||/만|별로|로만|보여줘|은[?？]?$|는[?？]?$|한정|전체로|만요/.test(t)))return true;
  return false;
}
const pad=n=>String(n).padStart(2,'0');
const shift=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
const allowed=(d,s)=>d>=s.allowedFrom&&d<=s.allowedTo;
function calendar(input,s,previous,today){
  let t=input;
  const dates=[];
  const fail=()=>{throw Error('date');};
  const choose=(year,m,d)=>{
    const date=y=>y+'-'+pad(+m)+'-'+pad(+d);
    const candidates=[...new Set([s.allowedFrom.slice(0,4),s.allowedTo.slice(0,4)])].map(date).filter(v=>allowed(v,s));
    const res=year?date(year):candidates.length===1?candidates[0]:date(today.slice(0,4));
    if(!Number.isFinite(Date.parse(res))||shift(res,0)!==res)fail();
    return res;
  };
  const deltas={어제:-1,전일:-1,오늘:0,금일:0,내일:1,익일:1,모레:2,글피:3,그제:-2};
  const anchor=previous?.day||previous?.to;
  t=t.replace(/(?<!\d)(?:(20\d{2})[-./년])?(\d{1,2})[-./월](\d{1,2})일?자?(?!\d)|(?<!\d)(20\d{2})(\d{2})(\d{2})(?!\d)|다음날|이튿날|전날|어제|전일|오늘|금일|내일|익일|모레|글피|그제/g,
    (raw,y,m,d,yy,mm,dd)=>{
      if(m||mm)dates.push(choose(y||yy,m||mm,d||dd));
      else if(Object.hasOwn(deltas,raw))dates.push(shift(today,deltas[raw]));
      else {if(!anchor)fail();dates.push(shift(anchor,raw==='전날'?-1:1));}
      return '△';
    });
  t=t.replace(/(?<!\d)(\d{1,2})일(?:자)?(?!정|자별)/g,(raw,d)=>{
    const base=dates[0]||anchor;
    if(!base&&s.allowedFrom.slice(0,7)!==s.allowedTo.slice(0,7))fail();
    const [year,month]=(base||s.allowedFrom).split('-');
    dates.push(choose(year,month,d));return '△';
  });
  let period={},clipped=false;
  const relative=t.match(/(이번|다음|지난|금|금번)(주말|주|달|월)|(?:(20\d\d)년)?(\d{1,2})월/);
  if(relative){
    if(dates.length)fail();
    let lo,hi;
    const [,word,unit,year,m]=relative;
    const n=word==='지난'?-1:word==='다음'?1:0;
    if(unit?.startsWith('주')){
      const mon=shift(today,7*n-((new Date(today).getUTCDay()+6)%7));
      lo=unit==='주말'?shift(mon,5):mon;hi=shift(mon,6);
    }else{
      lo=m?choose(year,m,1):shift(new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7)-1+n,1)).toISOString().slice(0,10),0);
      hi=new Date(Date.UTC(+lo.slice(0,4),+lo.slice(5,7),0)).toISOString().slice(0,10);
    }
    if(hi<s.allowedFrom||lo>s.allowedTo)throw Error('releaseRange');
    clipped=lo<s.allowedFrom||hi>s.allowedTo;
    period={from:lo<s.allowedFrom?s.allowedFrom:lo,to:hi>s.allowedTo?s.allowedTo:hi};
    t=t.replace(relative[0],'');
  }
  const compare=/비교|보다|대비|차이|더많|더적|늘었|줄었|증감/.test(t);
  if(compare&&dates.length===1&&!relative)dates.push(continuation.test(input)&&anchor&&anchor!==dates[0]?anchor:today);
  if(compare&&(dates.length!==2||dates[0]===dates[1]))fail();
  if(dates.length>2||/주말|요일|주간|개월|매주|지난해|작년|내년|올해|다다음|이후|이전/.test(t))fail();
  if(dates.some(d=>!allowed(d,s)))throw Error('releaseRange');
  if(dates.length===1){
    if(/부터|까지|~/.test(t))fail();
    period={day:dates[0]};
  }
  if(dates.length===2){
    const range=/부터|까지|~|–|△-△/.test(t);
    if(range&&dates[0]>dates[1])fail();
    const [from,to]=[...dates].sort();
    period=from===to?{day:from}:{from,to,pair:compare||!range};
  }
  return {period,clipped,compare,words:t.replace(/△|부터|까지|~|–/g,'')};
}

const regions=['수도권','경상','호남','충청','강원','제주'];
const cities='서울 부산 대구 대전 울산 인천 세종 광주 수원 성남 용인 고양 강남 서초 강서 송파 강동 마포 성수 일산 수지 분당 판교 안양 부천 광명 안산 하남 동탄 김포 평택 의정부 파주 남양주 천안 청주 전주 광양 여수 순천 제주 서귀포 춘천 원주 강릉 포항 창원 진주 김해 양산 해운대 수영 연제 수성 달서 구미 송도 광산 경기 경북 경남 전북 전남 충북 충남'.split(' ');
const names=values=>[...new Set(values.filter(v=>v.length>=2))].sort((a,b)=>b.length-a.length);
function takeFilters(words,info){
  let t=words.replace(/BYDCARS|BYDAUTO|BYD|비야디|비와이디/g,'');
  const filters={};
  const region=regions.find(k=>t.includes(k+'권')||k==='수도권'&&t.includes(k));
  if(region){filters.region=region;t=t.replace(region+(region==='수도권'?'':'권'),'');}
  const known=names(info.models.map(m=>compact(m).replace(/^(?:BYDCARS|BYD)/,'')));
  const model=known.find(x=>t.includes(x)&&!(x==='SEAL'&&t.includes('SEALION')))||t.match(modelPattern)?.[0];
  if(model){
    filters.model=model.replace(/^아토/,'ATTO').replace(/^돌핀/,'DOLPHIN').replace(/^(?:씨|시|씰|실)라이(?:언|온)/,'SEALION').replace(/^씰$/,'SEAL');
    t=t.replace(model,'');
  }
  const placeNames=names(info.destinations.flatMap(d=>[d,...d.split(/[\s()[\],_/·-]+/)]).map(k=>compact(k)
    .replace(/BYDCARS|BYDAUTO|BYD|비야디|비와이디|특별시|광역시/g,''))
    .filter(k=>!['전시장','지점','대리점','센터','출고장','도착지','영업소','판매점','확인중','서비스센터'].includes(k)));
  const place=names([...placeNames,...cities]).find(v=>t.includes(v));
  if(place){
    filters.place=place;
    t=t.replace(place,'').replace(/특별시|광역시/g,'');
  }
  if(filters.model==='ATTO3')filters.model='ATTO 3';
  if(/^SEALION[67]$/.test(filters.model))filters.model=filters.model.replace('SEALION','SEALION ');
  return {filters,rest:t};
}
function leftover(t){
  // Unknown locations, extra constraints and negations must never turn into an all-vehicle count.
  return t.replace(/도착하는|도착해요?|도착할까요|들어올까요|들어오나요|들어오는지|잡혀있나요|잡혔어|잡힌|들어오지|있을까요|예정인지|입고되는|배송되는|오는지|많아요?|적어요?|늘었어요?|줄었어요?|나눠주세요|나눠줘요?|구분해줘|얼마인가요|부탁할게요|대략|예상되는|얼마정도|언제인가요|언제쯤인가요|들어올지|도착하나요|오는날|신차|세어주세요|궁금하네요|하는지|들어올수|납품/g,'')
    .replace(/(?:그중에서|그가운데|그중|그럼|이중|그러면|거기서|방금|여기서|위에서|해당|그날|같은조건|거기|그것|이거|해당차|이번에는|이번엔|그쪽|그대로|앞에서)/g,'')
    .replace(/출고예정일|배송예정일|예정일|출고|배송|입고|입차|배달|운송|딜러도착|도착|예정|예상|입항|들어오는|들어올|들어오나요|들어오죠|들어와요?|들어올까요|들어오니|나가나요|나가요|오나요|옵니까|오는|와요|올까요|온다|받을|가는|가나요|가는지|언제쯤|언제|어디로|몇시|스케줄|일정표?|계획표?/g,'')
    .replace(/얼마나|몇대|몇건|몇이나|몇개|합쳐서|합쳐|총합|합계|총계|대수|수량|물량|규모|건수|차량수|차량|차종|모델|자동차|전시장|도착지|영업소|판매점|대리점|지점|지역|권역|딜러사|딜러|리스트|목록|상세|명단|세부|내역|정보|날짜|일자|각각|그룹|기준|총|현황|전체|전부|모두|모든|한정|정도|궁금합니다|궁금해요|궁금해|확인|조회를|조회|한번|건별|별로|비교|보다|대비|차이|더많아|더적어|늘었|줄었|증감|더해줘|합산|구분|나눠서|나눠|따로|다시|배차|배정|완료|대기|미배차|미배정|안된|필요|상태/g,'')
    .replace(/보여주세요|보여줄래요?|보여줘요?|보여주실래요?|알려주세요|알려줘요?|알려줄래요?|알수있나요|보고싶어요?|보고싶습니다|부탁드립니다|부탁드려요|부탁해요?|어떻게되나요|어떻게돼요|어떻게돼|가능할까요|가능한가요|가능해요|가능|입니까|인가요|일까요|이에요|이죠|이야|예요|있나요|있어|되나요|돼요|될까요|어떻게|무엇|차대번호|VIN|검색|보자|나열해줘|알려|볼래요?|볼수있어|예정/g,'')
    .replace(/[\s?!.~…,:;'"“”‘’()·_-]/g,'');
}
export function parsePlan(value,info,previous=null,now=Date.now()){
  let t=compact(value).replace(/배송예정/g,'출고예정');
  const today=koreaDay(0,now);
  if(/빼고|제외|말고|이상|이하|미만|초과|오전|오후|색상|대신|취소|아닌/.test(t))throw Error('filters');
  const numbers=(value.normalize('NFKC').toUpperCase().replace(/VIN(?=[0-9A-Z]{6})/g,' ').match(/[A-Z0-9]+/g)||[])
    .filter(s=>s.length>=6&&/\d/.test(s)&&!/^20\d{6}$|^SEALION[67]$/.test(s));
  if(numbers.length>1||numbers.some(s=>s.length>17))throw Error('vinHelp');
  const vin=numbers[0]||'';
  if(vin)t=t.replace(vin,'');
  if(/차대번호|VIN/.test(t)&&!vin&&!detail.test(t))throw Error('vinHelp');
  const {period,words,compare,clipped}=calendar(t,info,previous,today);
  const explicitDate=!!(period.day||period.from);
  const by=/차종별|모델별/.test(t)?'model':/도착지별|전시장별|지점별|대리점별/.test(t)?'destination':
    /권역별|지역별/.test(t)?'region':/배차별|배차현황|배차상태|배정상태/.test(t)?'assignment':'';
  const {filters,rest}=takeFilters(words,info);
  const follow=!!previous&&(!/처음부터|전체기간|모든차량|전체로|필터해제/.test(t))&&
    (continuation.test(t)||!explicitDate&&!vin&&!explicit.test(t)&&!/^배송/.test(t));
  const q=follow?{...previous}:{};
  delete q.group;
  if(q.exact&&(q.exact.key==='destination'&&filters.place||filters[q.exact.key]||q.exact.key==='assignment'&&status.test(t)))delete q.exact;
  if(explicitDate){for(const k of ['day','from','to','pair'])delete q[k];Object.assign(q,period);}
  if(vin)q.vin=vin;
  if(filters.place&&!filters.region)delete q.region;
  Object.assign(q,filters);
  if(by)q.group=by;
  if(/미배차|미배정|배차대기|배정대기|배차안된/.test(t))q.assignment='배차 대기';
  else if(/배차된|배정된|배차완료|배정완료/.test(t))q.assignment='배차 완료';
  else if(/확인필요/.test(t))q.assignment='확인 필요';
  else if(status.test(t))q.group='assignment';
  const residue=leftover(rest.replace(/미배차|미배정|전체기간|처음부터|필터해제|기간별/g,''));
  if(!/^[은는이가를을의에으로인할될야요좀차량수일자만도와과로별씩간건대중분쪽행지된올다나요해보더때면서기니까지받을한것죠]*$/.test(residue))throw Error('filters');
  if(!previous&&continuation.test(t))throw Error('context');
  const ai=info.intent;
  const list=!!vin||detail.test(t)||!qty.test(t)&&!by&&!/^(출고예정|배송예정)[?!.]*$/.test(t)&&
    (ai==='list'||/가는차량|오는차량|차량을|도착하는차|보여줘|보여주세요/.test(t));
  const wantsCount=!list&&(qty.test(t)||ai==='quantity'||follow||by||q.assignment||filters.model||filters.place||filters.region);
  if(!q.day&&!q.from&&!vin&&!explicit.test(t)&&!follow&&!/전체기간|날짜별|일자별|전체로/.test(t))q.day=today;
  if(!q.day&&!q.from&&!vin&&!explicit.test(t)&&!follow&&!wantsCount&&!list&&!by)throw Error('filters');
  return {filters:q,view:compare?'compare':by||q.group?'group':list?'list':wantsCount?'count':q.day?'list':'summary',clipped};
}
