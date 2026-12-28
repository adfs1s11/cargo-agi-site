import {compute,detail,months,sheet,sum} from './profit-model.js';

// Order is the version 1 storage layout. Additional IDs are source-only departments.
export const planIds=[37,38,3,4,2,6,14,9,10,36,35,33,34,31,29,30,32,18,28,20,21,40,24,0,39];
export const planTabs=["운송사업부","경기지사","평택","테슬라","화성","김포","렌터카운송팀","현대서산","OCI운송팀","GM 계","GM부평 계","GM부평(운송)","GM부평(VDC)","GM창원 계","GM창원(운송)","GM창원(VDC)","GM평택","KG지사","보세운송","상용차","컨테이너","일진","포워딩","사업지원팀","경기지사(지원)"];
const headings=["부 서 : 운송사업부","부 서 : 경기지사","부 서 : 수입차(평택)","부 서 : 수입차(테슬라)","부 서 : 수입차(화성)","부 서 : 수입차(김포)","부 서 : 렌터카운송","부 서 : 현대(서산)","부 서 : OCI운송","부 서 : GM 계","부 서 : GM(부평)","부 서 : GM부평(운송)","부 서 : GM부평(VDC)","부 서 : GM(창원)","부 서 : GM창원(운송)","부 서 : GM창원(VDC)","부 서 : GM평택","부 서 : KG지사","부 서 : 보세운송","부 서 : 보세운송(상용차)","부 서 : 보세운송(컨테이너)","부 서 : 보세운송(일진)","부 서 : 보세운송(포워딩)","부 서 : 사업지원팀","부 서 : 경기지사(지원)"];
const lines={"7":"I.매출액","8":"1.상품매출","9":"2.제품매출","10":"3.보관료수입","11":"4.작업료수입","12":"5.운송료수입","13":"6.하역대행수입","14":"7.임대수입","15":"8.용역수입","16":"9.할인및에누리등","17":"Ⅱ.매출원가","18":"1.용역원가","19":"가.판매직접용역비가.인건비(원가)","20":"나.퇴충금전입액(원가)","21":"다.지입차주산재,고용보험료","22":"라.판매직접용역비","23":"마.판매직접운송비","24":"바.판매직접하역비","25":"사.판매직접장비사용료","26":"아.판매직접임차료","27":"자.수도광렬비","28":"차.소모품및수수료","29":"카.원가성감가상각비","30":"타.차량유지비","31":"2.상품매출원가","36":"Ⅲ.조총이익","38":"Ⅳ.판매간접비","39":"1.급여","46":"2.퇴직급여전입액","47":"3.기타복리후생비","59":"4.여비교통비","63":"5.통신비","68":"6.수도광열비","72":"7.제세공과금","79":"8.임차료","83":"9.감가상각비","86":"10.수선비","89":"11.차량유지비","95":"12.보험료","96":"13.교제비","99":"14.회의비","104":"15.소모품비","108":"16.교육훈련비","115":"17.기타지급수수료","125":"18.용역수수료","134":"19.기타","138":"V.간접부문비","143":"VI.지원부문비","144":"Ⅶ.공통비","145":"1.공통비1","146":"2.공통비2","147":"3.공통비3","148":"4.공통비4","149":"Ⅷ.영업이익","151":"Ⅸ.영업외수익","155":"Ⅹ.영업외비용","165":"XⅠ.법인세차감전순이익"};
const normalize=s=>String(s??'').normalize('NFKC').replace(/\s/g,'');
const src={6:8,7:9,8:10,9:11,10:12,11:13,12:14,13:15,15:16,18:19,19:20,21:22,22:23,23:24,24:25,25:26,26:27,27:28,28:29,29:21,30:30,32:31,
 37:39,38:46,40:47,41:59,42:63,43:68,44:72,45:79,46:83,47:86,48:89,49:95,50:96,51:99,52:104,53:108,54:115,55:125,56:134,57:143,58:138,60:145,61:146,62:147,63:148,66:151,67:155};
export function parseAnnual(wb){
 let year;
 const items=planTabs.map((name,i)=>{
  const s=wb.Sheets[name];
  const fail=why=>{throw Error(name+' 시트 · '+why);};
  if(!s)fail('필수 시트가 없습니다.');
  const title=normalize(s.A2?.v).match(/^(20\d\d)년(?:도)?사업계획$/);
  if(!title||+title[1]<2020||+title[1]>2050)fail('A2의 사업계획 연도를 확인하세요.');
  year??=+title[1];
  if(year!==+title[1])fail('다른 연도 자료가 섞여 있습니다.');
  if(normalize(s.A4?.v)!==normalize(headings[i])||normalize(s.Q4?.v)!=='【단위:원】'||normalize(s.E5?.v)!=='년합계')fail('부서명·금액 단위(원)·연 합계를 확인하세요.');
  for(const [r,label] of Object.entries(lines)){
   const row=['A','B','C','D'].map(k=>normalize(s[k+r]?.v)).join('');
   if(!row.endsWith(normalize(label)))fail(r+'행 항목이 기준 양식과 다릅니다.');
  }
  const val=(col,n,required=false)=>{
   const c=s[col+n],v=c?.v;
   if(!required&&!c?.f&&c?.t!=='e'&&(v==null||v===''))return 0;
   if(c?.t!=='n'||!Number.isFinite(v)||Math.abs(v)>1e14)fail(col+n+' 금액 오류 · 엑셀에서 수식을 계산해 저장한 뒤 다시 선택하세요.');
   return v;
  };
  const check=(col,r,expected)=>{
   if(Math.abs(val(col,r,true)-expected)>0.01)fail(col+r+' 합계와 세부 금액이 일치하지 않습니다.');
  };
  const data=months.map(m=>{
   const col=String.fromCharCode(69+m);
   if(normalize(s[col+'6']?.v)!==m+'월')fail(col+'6 월 순서 확인');
   const get=n=>val(col,n);
   const a=compute(r=>src[r]?get(src[r]):0);
   for(const [r,n] of [[5,7],[16,17],[17,18],[31,31],[34,36],[59,144],[64,149],[68,165]])check(col,n,a[r]);
   check(col,38,a[36]-a[57]-a[58]-a[59]);
   return detail.map(r=>a[r]);
  });
  for(const r of [7,17,36,38,138,143,144,149,151,155,165])check('E',r,sum(months.map(m=>val(String.fromCharCode(69+m),r,true))));
  return data;
 });
 return {year,items};
}
export function planData(items,iljin=-1){
 if(!Array.isArray(items)||items.length!==planIds.length)throw Error('계획 부서 수를 확인하세요.');
 const data={};
 items.forEach((row,i)=>{
  if(!Array.isArray(row)||row.length!==12)throw Error('계획 월 수를 확인하세요.');
  row.forEach((values,j)=>{
   if(!Array.isArray(values)||values.length!==detail.length||!values.every(v=>Number.isFinite(v)&&Math.abs(v)<=1e14))throw Error('계획 금액을 확인하세요.');
   detail.forEach((r,k)=>data[[planIds[i],j+1,r]]=values[k]);
  });
 });
 // Preserve each supplied aggregate, including the division total. Never redistribute discrepancies.
 for(const m of months)for(const r of detail){
  const get=id=>data[[id,m,r]],put=(id,v)=>{data[[id,m,r]]=v;};
  put(5,get(3)+get(4));put(8,get(5)+get(2)+get(6));
  put(19,get(38)+get(18)+get(39)+get(0));
  put(22,get(20)+get(21));put(27,get(28)-get(24));
  if(iljin===23){put(23,get(40));put(25,get(40)+get(24));}
 }
 return data;
}
export function aggregateGaps(data){
 const read=id=>sheet({0:{plan:data}},0,'plan',id);
 return [[37,[19,28,36]],[28,[20,21,40,24]],[38,[8,9,10,14]],[36,[31,32,35]],[35,[33,34]],[31,[29,30]]].flatMap(([id,parts])=>{
  const total=read(id),children=parts.map(read);
  return [5,16,36,64,68].flatMap(r=>{
   const diff=total[r]-sum(children.map(a=>a[r]));
   return Math.abs(diff)>.01?[{id,r,diff}]:[];
  });
 });
}
export const quarters=[1,2,3,4].map(q=>months.slice(3*q-3,3*q));
// Build a separate read-only view. The source never contains estimates.
export function monthlyView(book,y,enabled){
 const original=book[y]?.actual||{},byMonth=new Map(),projected=[];
 const add=(year,values)=>{
  for(const [key,v] of Object.entries(values)){
   if(!Number.isFinite(v))continue;
   const [id,m,...tail]=key.split(','),k=year*12+Number(m);
   if(!byMonth.has(k))byMonth.set(k,new Map());
   byMonth.get(k).set([id,...tail].join(','),v);
  }
 };
 add(y,original);if(enabled)add(y-1,book[y-1]?.actual||{});
 const actual={...original};
 if(enabled)for(const m of months){
  const k=y*12+m,a=byMonth.get(k-2),b=byMonth.get(k-1);
  if(byMonth.has(k)||!a||!b)continue;
  let count=0;
  for(const [key,v] of b){
   if(!a.has(key))continue;
   const [id,...tail]=key.split(',');
   actual[[id,m,...tail]]=(v+a.get(key))/2;count++;
  }
  if(count)projected.push(m);
 }
 return {book:{...book,[y]:{...book[y],actual}},projected};
}
export const populated=a=>detail.some(r=>a[r]!=null);
export function comparePeriod(book,y,id,p,mode='actual',planId=id){
 const included=p.filter(m=>populated(sheet(book,y,mode,id,[m])));
 const basis=included.length?included:p;
 const full=sheet(book,y,'plan',planId,p),plan=sheet(book,y,'plan',planId,basis),actual=sheet(book,y,mode,id,basis);
 const fullPlan=basis.every(m=>populated(sheet(book,y,'plan',planId,[m])));
 const delta=r=>!fullPlan||plan[r]==null||actual[r]==null?null:actual[r]-plan[r];
 const pct=r=>delta(r)==null||!(plan[r]>0)?null:actual[r]/plan[r];
 return {included,full,plan,actual,delta,pct,fullPlan};
}
