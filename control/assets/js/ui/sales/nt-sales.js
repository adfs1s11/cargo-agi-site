import {workspaceProfile,workspaceRpc,workspaceSession} from '../../core/supabase-session.js';
import {canOpenPage} from '../../core/workspace-access.js';
import {esc,nf,openModal,confirmBox,loadWorkbookLibrary,todayStr} from '../../core/utils.js';
import {partyKey,canRegisterParty} from '../../core/billing-names.js';
import {matchMany} from '../../core/multi-search.js';
const rpc=(p_op,p={})=>workspaceRpc('mm_nt_sales',{p_op,p},{timeoutMs:20000});
const can=()=>['settlement','admin'].includes(workspaceProfile()?.role)&&['sale-closing','sale-rates','sale-parties'].every(k=>canOpenPage(workspaceProfile().role,k));
const norm=s=>String(s??'').trim();
const route=(p,o,d,m)=>JSON.stringify([p,norm(o),norm(d),norm(m)]);
const group=(arr,key)=>{
 const map=new Map();
 for(const r of arr){const k=key(r);if(!map.has(k))map.set(k,[]);map.get(k).push(r)}
 return map;
};
const sum=(arr,fn)=>arr.reduce((a,x)=>a+fn(x),0);
const label=(x)=>esc(String(x??''));
const opt=(k,v)=>'<option value="'+label(k)+'">'+label(v)+'</option>';
const button=(k,v,primary=false)=>'<button type="button" class="btn '+(primary?'btn-primary':'')+'" data-action="'+k+'">'+label(v)+'</button>';
const box=(labelText,name,value='',type='text')=>'<label>'+labelText+'<input class="input" name="'+name+'" type="'+type+'" value="'+label(value)+'" required></label>';
const partyHeaders=['거래처명','사업자등록번호','대표자','주소','담당자','연락처','이메일','거래처코드'];
const rateHeaders=['거래처코드','출발지','도착지','차종','대당 공급단가','적용일','변경 사유'];
const money=n=>nf(n)+'원';
function rateIndex(arr){return group(arr.sort((a,b)=>b.starts.localeCompare(a.starts)),r=>route(r.party,r.origin,r.dest,r.model))}
export async function bindSalesTools(root,register=false){
 if(!can())return;
 const ok=await rpc('access').catch(()=>null);
 if(!root.isConnected||!ok?.allowed||!can())return;
 const entry=document.createElement('div');entry.className='nt-strip';
 entry.innerHTML='<strong>정산 전용</strong>'+(register?button('거래처','거래처 엑셀 등록·매칭',true):button('매출','거래처별 매출',true)+button('단가','구간 단가 검토')+button('이력','단가 변경 이력')+button('검증','오기입 점검')+button('자료','마감자료 업로드'));
 root.querySelector('.pd-steps')?.after(entry);
 entry.onclick=e=>{const tab=e.target.dataset.action;if(tab)openDesk(tab,root)};return true;
}
export async function applyPrivatePrices(target,orders,calculated,allowed){
 if(!can()||!allowed)return null;
 const list=await rpc('history',{party:target}),idx=rateIndex(list),used=new Map();
 for(const order of orders){
  const e=calculated.get(order.id),q=e?.sale;
  if(!q||q.issues.length!==1||q.issues[0]!=='기본단가 없음'||q.lines.length||q.manual||e.source!=='rates'||e.otherCondition||e.note||order.note)continue;
  const rows=idx.get(route(target,order.origin,order.destination,order.model));
  const r=rows?.find(x=>x.starts<=order.date);
  if(!r||!Number.isSafeInteger(e.count)||e.count!==1||!Number.isSafeInteger(+r.price)||+r.price<=0)continue;
  q.amount=+r.price;q.vat=Math.round(q.amount/10);q.issues=[];q.lines=[{rateId:r.id}];q.nt=r.starts;used.set(order.id,r.id);
 }
 return async lines=>{
  if(!lines.some(l=>used.has(l.id)))return;
  if(JSON.stringify(list)!==JSON.stringify(await rpc('history',{party:target})))throw Error('구간 단가가 변경됐습니다. 기간을 다시 조회하세요.');
 };
}
async function download(title,headers,rows){
 const X=await loadWorkbookLibrary(),b=X.utils.book_new();
 const sh=X.utils.aoa_to_sheet([headers,...rows].map(r=>r.map(v=>String(v??''))));
 sh['!cols']=headers.map(h=>({wch:h==='주소'?46:24}));
 X.utils.book_append_sheet(b,sh,'등록');X.writeFile(b,title+'.xlsx');
}
async function inputSheet(file,headers){
 if(!file||file.size>4000000||!file.name.toLowerCase().endsWith('.xlsx'))throw Error('4MB 이하의 등록 양식 XLSX를 선택하세요.');
 const X=await loadWorkbookLibrary(),book=X.read(await file.arrayBuffer(),{type:'array',cellFormula:true,sheetRows:302,cellHTML:false});
 const s=book.Sheets[book.SheetNames[0]];
 if(!s||book.SheetNames.length!==1||X.utils.decode_range(s['!fullref']||s['!ref']).e.r>300||Object.values(s).some(c=>c?.f||c?.l||c?.t==='e'))throw Error('한 시트에 값만 최대 300행까지 입력하세요. 링크·수식·오류 셀은 제외하세요.');
 const [head,...rows]=X.utils.sheet_to_json(s,{header:1,defval:'',blankrows:false,raw:false});
 if(!rows.length||rows.length>300||JSON.stringify(head)!==JSON.stringify(headers))throw Error('다운로드한 양식의 머리글과 내용을 확인하세요.');
 return rows.map(r=>r.map(norm));
}
function openDesk(start,parent){
 let worker,busy=false,changed=false,watch,timer;
 const sess=workspaceSession()?.nonce;
 const {el,close}=openModal({title:'매출 마감  /  정산 자료실',size:'wide nt-desk',sub:'단가와 매출은 공급가 기준입니다. 기존 확정 마감은 변경되지 않습니다.',
 body:'<div class="nt-tabs"></div><p role="status" data-msg>접근 권한 확인 중…</p><div data-main></div>',canDismiss:()=>!busy,onClose:()=>{clearInterval(watch);clearInterval(timer);worker?.terminate();if(changed&&parent.isConnected)window.dispatchEvent(new HashChangeEvent('hashchange'))}});
 const $=s=>el.querySelector(s),panel=$('[data-main]'),msg=$('[data-msg]'),tabs=$('.nt-tabs');
 const alive=()=>el.isConnected&&parent.isConnected&&can()&&workspaceSession()?.nonce===sess;
 function shut(){panel.replaceChildren();busy=false;if(el.isConnected)close()}
 watch=setInterval(()=>{if(!alive())shut()},800);
 timer=setInterval(()=>rpc('access').then(x=>{if(!x?.allowed)shut()}).catch(shut),60000);
 const tell=(s,bad=false)=>{msg.textContent=s;msg.className=bad?'text-red':'muted'};
 const run=async fn=>{
  if(busy)return;busy=true;panel.inert=tabs.inert=true;
  try{if(!alive())return shut();await fn()}
  catch(e){if([401,403].includes(e.status)||e.code==='42501')return shut();tell(e.code==='23505'?'중복 항목입니다. 최신 목록을 확인하세요.':e.message||'작업을 완료하지 못했습니다.',true)}
  finally{busy=panel.inert=tabs.inert=false}
 };
 let index,people,byId,prices,all=[],loaded=false,tab=start,filter='',ym='',search='',sources;
 const titles={매출:'거래처별 매출',거래처:'거래처 등록·매칭',단가:'구간별 단가',이력:'변경 이력',검증:'오기입 점검',자료:'업로드·양식'};
 const dir=id=>byId.get(id)?.name||'미연결';
 const fetchIndex=async()=>{
  [index,people,prices]=await Promise.all([rpc('index'),workspaceRpc('mm_billing_directory',{p_kind:'sale'}).then(x=>x.parties),rpc('history')]);
  byId=new Map(people.map(p=>[p.id,p]));
 };
 async function load(){
  if(loaded)return;
  let pos=0;const rows=[];
  for(let i=0;i<index.months.length;i+=3){
   const part=index.months.slice(i,i+3);const batches=await Promise.all(part.map(m=>rpc('month',{ym:m.ym})));
   for(const [k,m] of part.entries()){
   if(!alive())return;
   tell('월별 집계 확인 중 · '+(++pos)+' / '+index.months.length);
   const g=batches[k];
   if(!g||sum(g,r=>r[9])!==+m.records||sum(g,r=>r[7]*r[9])!==+m.net||sum(g,r=>r[8]*r[9])!==+m.tax||sum(g,r=>r[6]*r[9])!==+m.units)throw Error('월별 합계가 다릅니다. 다시 조회하세요.');
   for(const [code,name,num,o,d,model,q,a,v,n,first,last,file,row] of g)rows.push({code,name,num,o,d,model,q,a,v,n,first,last,file,row,month:m.ym});
  }
  }
  all=rows;loaded=true;sources=[...group(rows,r=>r.code)].map(([code,list])=>({code,name:list[0].name,nums:[...new Set(list.map(x=>x.num).filter(Boolean))],names:[...new Set(list.map(x=>x.name))]})).sort((a,b)=>a.name.localeCompare(b.name,'ko'));
 }
 function table(headers,rows,events={},mount=$('[data-list]')){
  let page=0,col=-1,asc=1;
  function draw(){
   const batch=rows.slice(page*30,page*30+30);
   mount.innerHTML='<div class="nt-grid"><table><thead><tr>'+headers.map((s,i)=>'<th><button type="button" data-col="'+i+'">'+label(s)+(i===col?(asc===1?' ↑':' ↓'):'')+'</button></th>').join('')+'</tr></thead><tbody>'+
    (batch.map((r,i)=>'<tr>'+r.cells.map((v,j)=>'<td class="'+(typeof v==='number'?'num':'')+'">'+(typeof v==='number'?nf(v):label(v))+'</td>').join('')+(r.action?'<td><button type="button" class="btn btn-sm" data-pick="'+i+'">'+label(r.action)+'</button></td>':'')+'</tr>').join('')||'<tr><td colspan="'+headers.length+'">조건에 맞는 내역이 없습니다.</td></tr>')+
    '</tbody></table></div><div class="nt-strip">'+button('prev','이전')+'<span>'+nf(rows.length)+'건 · '+(page+1)+' / '+Math.max(1,Math.ceil(rows.length/30))+'</span>'+button('next','다음')+'</div>';
   mount.querySelector('[data-action=prev]').disabled=!page;mount.querySelector('[data-action=next]').disabled=(page+1)*30>=rows.length;
   mount.onclick=e=>{
    const {pick,col:c,action}=e.target.dataset;
    if(pick!=null){const r=batch[Number(pick)];return run(()=>events[r.action](r))}
    if(c!=null&&+c<rows[0]?.cells.length){asc=col===+c?-asc:1;col=+c;rows.sort((a,b)=>asc*String(a.cells[col]).localeCompare(String(b.cells[col]),'ko',{numeric:true}));page=0}
    else if(action==='prev'||action==='next')page+=action==='next'?1:-1;else return;
    draw();
   }
  }
  draw();
 }

 function issues(r){
  const list=[];
  if(!r.o||!r.d||!r.model)list.push('구간·차종 누락');
  if(!r.a)list.push('0원');
  if(r.q!==1)list.push('묶음 '+r.q+'대');
  if(r.a%r.q)list.push('대당 나눗셈 잔액');
  if(r.v!==Math.round(r.a/10))list.push('부가세 차이');
  return list;
 }
 const candidate=r=>r.a>0&&r.q===1&&r.o&&r.d&&r.model&&r.v===Math.round(r.a/10);
 function render(){
  tabs.innerHTML=Object.entries(titles).map(([id,t])=>button(id,t,id===tab)).join('');
  tabs.onclick=e=>{const k=e.target.dataset.action;if(titles[k]){tab=k;ym=filter=search='';run(show)}};
  panel.onclick=null;
  tell('매출일 기준 · 대당 공급가와 부가세 별도 · 원본 마감 보존');
  if(tab==='자료')return upload();
  if(tab==='이력'){
    const idx=rateIndex(prices);
    panel.innerHTML='<p>승인한 구간 단가의 적용일 순입니다. 새 단가는 적용일 이후 미마감 운송에만 적용합니다.</p><div data-list></div>';
    return table(['매출처','출발지','도착지','차종','적용일','이전 단가','변경 단가','변경 근거','확정자','등록 시각'],prices.map(r=>{
     const a=idx.get(route(r.party,r.origin,r.dest,r.model));
     return {cells:[dir(r.party),r.origin,r.dest,r.model,r.starts,a[a.indexOf(r)+1]?.price??'최초',r.price,r.why,r.staff,new Date(r.created).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})]};
    }));
  }
  panel.innerHTML='<div class="nt-strip">'+(tab==='거래처'?button('export','등록 정보 다운로드')+button('seed','원본 매출처 양식')+button('template','신규 양식')+button('import','엑셀 업로드·매칭',true):'<select aria-label="매출월" class="select" data-month>'+opt('','전체 매출월')+index.months.map(x=>opt(x.ym,x.ym)).join('')+'</select><select aria-label="거래처" class="select" data-source>'+opt('','전체 거래처')+sources.map(x=>opt(x.code,x.name+' · '+x.code)).join('')+'</select>')+
    '<input data-q type="search" aria-label="거래처 구간 차종 검색" class="input" placeholder="거래처 · 구간 · 차종 검색"></div><p data-total></p><div data-list></div>';
  const q=$('[data-q]');q.value=search;
  if(tab==='거래처'){
   $('[data-action=export]').onclick=()=>run(()=>download('매출거래처',partyHeaders,people.flatMap(p=>{
     const codes=sources.filter(s=>index.links[s.code]===p.id);
     return [[p.name,p.number,p.representative,p.address,p.contact,p.phone,p.email,codes.length===1?codes[0].code:'']];
   })));
   $('[data-action=seed]').onclick=()=>run(()=>download('매출처 매칭 후보',partyHeaders,sources.filter(s=>!index.links[s.code]).map(s=>[s.name,s.nums.length===1?s.nums[0]:'','','','','','',s.code])));
   $('[data-action=template]').onclick=()=>run(()=>download('거래처 등록 양식',partyHeaders,[]));
   $('[data-action=import]').onclick=()=>fileForm(false);
  }else{
   const m=$('[data-month]'),c=$('[data-source]');m.value=ym;c.value=filter;
   m.onchange=c.onchange=()=>{ym=m.value;filter=c.value;drawList()};
  }
  q.oninput=()=>{search=q.value;drawList()};drawList();
 }
 const fits=values=>!search.trim()||matchMany(values.join(' '),search);
 function drawList(){
  const total=$('[data-total]');
  if(tab==='거래처'){
   total.textContent='이력 코드 '+sources.length+'개 · 미연결 '+sources.filter(s=>!index.links[s.code]).length+'개. 사업자번호 일치 여부를 확인한 뒤 연결하세요.';
   return table(['코드','원본 거래처','사업자번호','매칭 근거','정산 거래처','확인'],sources.map(s=>{
    const p=index.links[s.code],num=s.nums.length===1?s.nums[0]:'';
    const same=people.filter(x=>num&&x.number===num),names=people.filter(x=>partyKey(s.name)===partyKey(x.name));
    const h=same.length===1?same[0]:names.length===1?names[0]:null;
    return {cells:[s.code,s.names.join(' / '),s.nums.join(' / ')||'미입력',p?'연결 완료':same.length===1?'번호 일치':h?'이름 후보':'확인 필요',p?dir(p):h?.name||'—',...(p?['완료']:[])],action:p?'':'연결',s,h};
   }).filter(x=>fits(x.cells)),{'연결':link});
  }
  const rows=all.filter(r=>(!ym||r.month===ym)&&(!filter||r.code===filter)&&fits([r.code,r.name,r.o,r.d,r.model]));
  const net=sum(rows,r=>r.a*r.n),tax=sum(rows,r=>r.v*r.n);
  total.textContent=nf(sum(rows,r=>r.n))+'건 · 원본 기재 '+nf(sum(rows,r=>r.q*r.n))+'대 · 공급가 '+money(net)+' · 부가세 '+money(tax)+' · 합계 '+money(net+tax);
  if(tab==='매출')return table(['매출월','거래처','정산 연결','건수','대수','공급가','부가세','합계','상세'],[...group(rows,r=>JSON.stringify([r.month,r.code]))].map(([,a])=>{
   const r=a[0],net=sum(a,x=>x.a*x.n),vat=sum(a,x=>x.v*x.n);
   return {cells:[r.month,r.name,dir(index.links[r.code]),sum(a,x=>x.n),sum(a,x=>x.n*x.q),net,vat,net+vat],action:'구간',r};
  }).sort((a,b)=>b.cells[0].localeCompare(a.cells[0])||b.cells[5]-a.cells[5]),{'구간':({r})=>{tab='단가';ym=r.month;filter=r.code;render()}});
  const list=[],idx=rateIndex(prices);
  for(const a of group(rows,r=>route(r.code,r.o,r.d,r.model)).values()){
   const r=a[0],values=new Set(a.map(x=>x.a/x.q)),p=index.links[r.code];
   const hist=idx.get(route(p,r.o,r.d,r.model))||[];
   if(tab==='검증'){
    for(const x of a){
     const flags=issues(x);if(values.size>1)flags.push('복수 단가');
     const contract=hist.find(h=>h.starts<=x.first);
     if(contract&&x.q===1&&contract.price!==x.a)flags.push('적용 단가 차이');
     if(flags.length)list.push({cells:[flags.join(' · '),x.month,x.name,x.o,x.d,x.model,x.q,x.a,x.n,x.file+'번 파일 / NO '+(x.row-1)],action:'비교',a});
    }
   }else list.push({cells:[r.name,r.o,r.d,r.model,sum(a,x=>x.n),Math.min(...values).toLocaleString('ko-KR')+(values.size>1?' ~ '+Math.max(...values).toLocaleString('ko-KR'):''),!p?'미연결':hist[0]?money(hist[0].price)+' / '+hist[0].starts:values.size>1?'복수 단가':'검토 전'],action:'비교',a});
  }
  if(tab==='검증')total.textContent='검토 후보 '+nf(sum(list,x=>x.cells[8]))+'건 · 동일 조건의 단가 차이는 계약 변경·추가 운임일 수 있습니다. NO는 집계의 첫 원본 번호입니다.';
  table(tab==='검증'?['확인 사유','매출월','거래처','출발지','도착지','차종','대수','건당 공급가','건수','최초 근거','상세']:['거래처','출발지','도착지','차종','건수','대당 환산 범위','최근 확정 / 상태','상세'],list.sort((a,b)=>a.a[0].name.localeCompare(b.a[0].name,'ko')),{비교:compare});
 }
 const back=()=>{$('[data-action=back]').onclick=render};
 function link({s,h}){
  panel.innerHTML=button('back','목록으로')+'<h3>'+label(s.names.join(' / '))+' · '+label(s.code)+'</h3><p>사업자번호 '+label(s.nums.join(' / ')||'미입력')+'</p><label>연결할 매출처<select class="select" data-party>'+opt('','직접 선택')+people.map(p=>opt(p.id,p.name+' / '+(p.number||'번호 없음'))).join('')+'</select></label>'+button('link','선택한 거래처와 연결',true)+'<p>사업자번호가 비어 있으면 계약서와 대조 후 연결하세요. 등록된 거래처가 없으면 거래처 등록 또는 엑셀 업로드를 이용하세요.</p>';
  back();if(h&&h.number&&s.nums.length===1&&h.number===s.nums[0])$('[data-party]').value=h.id;
  $('[data-action=link]').onclick=()=>run(async()=>{
   const party=$('[data-party]').value;
   if(!party||s.nums.length>1)throw Error('거래처와 사업자번호를 확인하세요.');
   if(!await confirmBox(s.name+' → '+dir(party)+' · 기존 마감은 유지하고 이력 코드와 연결합니다. 중복 연결은 차단됩니다.',{title:'매출처 연결',ok:'연결 확정'}))return;
   await rpc('link',{party,code:s.code});await fetchIndex();render();
  });
 }
 const previous=(p,o,d,m)=>rateIndex(prices).get(route(p,o,d,m))?.[0];
 function priceItem(code,origin,dest,model,amount,starts,why){
  const party=index.links[code],last=previous(party,origin,dest,model);
  if(!byId.has(party)||![origin,dest,model].every(Boolean)||!/^[1-9][0-9]{0,8}$/.test(amount)||!/^\d{4}-\d\d-\d\d$/.test(starts)||starts<'2026-12-01'||last?.starts>=starts||why.length<2)throw Error('매출처 연결, 출발지, 도착지, 차종, 양수 단가, 기존보다 늦은 적용일과 근거를 확인하세요.');
  return {party,origin,dest,model,price:+amount,starts,why,previous:last?.id||null};
 }
 async function commitRates(items){
  if(!items.length||!await confirmBox((items.length===1?[dir(items[0].party),items[0].origin+' → '+items[0].dest,items[0].model,items[0].starts,money(items[0].price)].join(' · ')+' / ':'')+items.length+'개 구간의 공급단가를 확정합니다. 기존 마감과 수기 금액은 유지합니다.',{title:'단가 이력 추가',ok:'확정'}))return;
  await rpc('rates',{items});changed=true;await fetchIndex();tab='이력';render();
 }
 function compare({a}){
  const r=a[0],party=index.links[r.code],old=previous(party,r.o,r.d,r.model);
  const list=all.filter(x=>route(x.code,x.o,x.d,x.model)===route(r.code,r.o,r.d,r.model)).sort((a,b)=>b.last.localeCompare(a.last));
  panel.innerHTML=button('back','목록으로')+'<h3>'+label([r.name,r.o+' → '+r.d,r.model].join(' · '))+'</h3><p>전체 매출월 이력 · 단건 대당 공급가 기준입니다. 묶음·세액 차이는 직접 확인하세요.</p><div data-list></div>'+
   (party&&r.o&&r.d&&r.model?'<h3>'+label(dir(party))+' · '+(old?'직전 단가 '+money(old.price)+' ('+old.starts+')':'최초 확정')+'</h3><form class="nt-strip">'+box('배차판 출발지','origin',r.o)+box('배차판 도착지','dest',r.d)+box('배차판 차종','model',r.model)+box('적용 시작일','starts',todayStr(),'date')+box('대당 공급가 (원)','price','','number')+box('변경 근거','why')+'<button class="btn btn-primary">단가 확정</button></form><p>출발지·도착지·차종은 배차판 실제 표기와 같아야 합니다. 연식이 다르면 계약서와 대조하세요. 세액은 10%입니다. 운송일과 구간·차종이 일치하는 미마감 1대 건에 사용합니다. 기존 금액이 우선합니다.</p>':'<p>거래처 연결과 출발지·도착지·차종을 확인하세요.</p>');
  back();
  table(['매출월','하차일 범위','건당 대수','건당 공급가','건당 부가세','건수','후보'],list.map(x=>({cells:[x.month,x.first+' ~ '+x.last,x.q,x.a,x.v,x.n,...(candidate(x)&&party?[]:[issues(x).join(' · ')||'연결 필요'])],action:candidate(x)&&party?'선택':'',x})),{선택:({x})=>{$('[name=price]').value=x.a}});
  const f=panel.querySelector('form');
  if(f)f.onsubmit=e=>{e.preventDefault();run(async()=>{
   const v=Object.fromEntries(new FormData(f)),item=priceItem(r.code,v.origin.trim(),v.dest.trim(),v.model.trim(),v.price,v.starts,v.why.trim());
   if(route(party,r.o,r.d,r.model)!==route(party,item.origin,item.dest,item.model)&&!await confirmBox([item.origin+' → '+item.dest,item.model,money(item.price),item.starts].join(' · '),{title:'배차판 적용 조건 변경 확인',ok:'변경 확인'}))return;
   if(!list.some(x=>candidate(x)&&x.a===item.price)&&!await confirmBox(money(item.price)+'은 과거 단건 이력에 없습니다. 계약서를 확인하셨습니까?',{title:'단가 오기입 확인',ok:'계약 확인'}))return;
   await commitRates([item]);
  })};
 }

 function fileForm(rate){
  const headers=rate?rateHeaders:partyHeaders;
  panel.innerHTML=button('back','목록으로')+' <h3>'+(rate?'구간 단가':'거래처 정보')+' 업로드</h3><p>첫 행의 열 이름을 그대로 사용하세요. 한 파일에 최대 300행입니다. '+(rate?'적용일은 YYYY-MM-DD로 입력하세요. 이전 단가와 다른 신규 금액은 계약서와 대조하세요.':'번호는 하이픈 없이 입력하세요. 빈칸은 유지합니다. 신규 업체는 회사로 등록합니다. 거래처코드는 이력 매칭에 사용합니다.')+'</p><input type="file" accept=".xlsx" aria-label="엑셀 양식">'+button('check','일괄 검증',true)+'<div data-list></div><div data-go></div>';
  back();const file=panel.querySelector('input');
  file.onchange=()=>{$('[data-list]').replaceChildren();$('[data-go]').replaceChildren()};
  $('[data-action=check]').onclick=()=>run(async()=>{
   file.onchange();
   const raw=await inputSheet(file.files[0],headers),unique=new Set(),todo=[],errors=[];
   const rows=raw.map((v,i)=>{
    try{
     if(rate){
      const [code,o,d,m,price,start,note]=v,item=priceItem(code,o,d,m,(/^\d{1,3}(,\d{3})+$/.test(price)?price.replace(/,/g,''):price),start,note),k=route(item.party,o,d,m);
      if(unique.has(k))throw Error('동일 구간 중복');
      unique.add(k);todo.push(item);
      const old=previous(item.party,o,d,m);
      const matches=all.some(t=>t.code===code&&t.o===o&&t.d===d&&t.model===m&&candidate(t)&&t.a===item.price);
      return {cells:[i+2,matches?'이력 일치':'계약 확인 필요',dir(item.party),o,d,m,old?.price??'신규',item.price,start,note]};
     }
     const [name,rawNo,representative,address,contact,phone,email,code]=v,number=rawNo.replace(/[- ]/g,'');
     if(!canRegisterParty(name)||number&&!/^\d{10}$/.test(number)||email&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))throw Error('상호·사업자번호·이메일 확인');
     const matches=people.filter(x=>(number&&x.number===number)||partyKey(x.name)===partyKey(name));
     if(matches.length>1)throw Error('복수 거래처 일치');
     const p=matches[0],s=sources.find(x=>x.code===code);
     if(p&&(partyKey(p.name)!==partyKey(name)||number&&p.number&&number!==p.number))throw Error('기존 상호·번호 충돌');
     if(!p&&!number)throw Error('신규 사업자번호 필요');
     if(code&&(!s||s.nums.length>1||index.links[code]&&index.links[code]!==p?.id||s.nums[0]&&s.nums[0]!== (number||p?.number)))throw Error('이력 코드·사업자번호 불일치');
     for(const k of ['n'+partyKey(name),number?'b'+number:'',code?'c'+code:''].filter(Boolean)){if(unique.has(k))throw Error('파일 내 중복');unique.add(k)}
     const value={name:p?.name||name,number:number||p?.number||'',entity:p?.entity||'company',sources:p?.sources||[],owner:p?.owner||''};
     for(const [k,val] of Object.entries({representative,address,contact,phone,email}))value[k]=val||p?.[k]||'';
     const diff=['number','representative','address','contact','phone','email'].filter(k=>value[k]!==norm(p?.[k]));
     if(!p||diff.length||code&&!index.links[code])todo.push({value,p,code,line:i+2,diff});
     return {cells:[i+2,!p?'신규':diff.length?'정보 변경':code&&!index.links[code]?'연결':'동일',value.name,value.number,code,...['representative','address','contact','phone','email'].map(k=>value[k])]};
    }catch(e){errors.push(i+2);return {cells:[i+2,e.message,...v]}}
   });
   table(rate?['행','판정','매출처','출발지','도착지','차종','기존 단가','변경 단가','적용일','근거']:['행','판정','거래처','번호','코드','대표자','주소','담당자','연락처','이메일'],rows);
   tell('총 '+rows.length+'행 · 변경 '+todo.length+'행 · 오류 '+errors.length+'행'+(errors.length?' · 오류 행 '+errors.slice(0,10).join(', '):''),!!errors.length);
   if(errors.length||!todo.length)return;
   $('[data-go]').innerHTML=button('save','검토한 '+todo.length+'건 저장',true);
   $('[data-action=save]').onclick=()=>run(async()=>{
    if(rate)return commitRates(todo);
    if(!await confirmBox('거래처 '+todo.length+'건을 순서대로 반영합니다. 기존 배차판 연결은 유지합니다. 실패 시 해당 행에서 멈춥니다.',{title:'거래처 저장',ok:'등록·연결'}))return;
    $('[data-go]').replaceChildren();
    for(const {value,p,code,line,diff} of todo){
     if(!alive())return;
     try{
      const id=!p||diff.length?await workspaceRpc('mm_billing_party_save',{p_kind:'sale',p_id:p?.id||null,p_version:p?.version||null,p_value:value}):p.id;
      changed=true;
      if(code&&!index.links[code])await rpc('link',{party:id,code});
     }catch(e){await fetchIndex();throw Error(line+'행에서 중단했습니다. 앞선 저장 및 연결 여부를 다시 확인하세요. '+e.message)}
    }
    await fetchIndex();tab='거래처';render();tell('등록·매칭 처리 완료');
   });
  });
 }
 function upload(){
  panel.innerHTML='<h3>월별 마감 이력 추가</h3><p>NTMS 운송통계 원본 XLS를 선택하세요. 기간이 나뉘면 두 파일을 함께 선택하세요. 매출월이 같은 자료는 한 번에 모두 올려야 합니다. 등록한 월은 덮어쓸 수 없습니다.</p><div class="nt-strip"><input type="file" multiple accept=".xls" aria-label="NTMS 운송통계 원본">'+button('read','원본 검증',true)+'</div><div data-list></div><h3>정산용 양식</h3><p>거래처코드는 거래처 등록·매칭 목록에서 확인하세요. 단가와 적용일은 계약 조건으로 입력하세요.</p><div class="nt-strip">'+button('sample','구간 단가 양식')+button('rates','단가 엑셀 검토')+button('parties','거래처 등록 양식')+button('business','거래처 엑셀 검토')+'</div>';
  const pick=panel.querySelector('input');pick.onchange=()=>{$('[data-list]').replaceChildren()};
  $('[data-action=sample]').onclick=()=>run(()=>download('매출 구간 단가',rateHeaders,[]));
  $('[data-action=parties]').onclick=()=>run(()=>download('거래처 등록',partyHeaders,[]));
  $('[data-action=rates]').onclick=()=>fileForm(true);
  $('[data-action=business]').onclick=()=>fileForm(false);
  $('[data-action=read]').onclick=()=>run(async()=>{
   pick.onchange();tell('파일 구조와 합계행 대조 중…');
   const result=await new Promise((ok,fail)=>{
    worker=new Worker(new URL('./nt-worker.js',import.meta.url));
    const limit=setTimeout(()=>{worker.terminate();fail(Error('검증 시간 초과'))},90000);
    worker.onmessage=e=>{clearTimeout(limit);worker.terminate();ok(e.data)};
    worker.onerror=()=>{clearTimeout(limit);worker.terminate();fail(Error('원본 분석을 시작하지 못했습니다.'))};
    worker.postMessage([...pick.files]);
   });
   if(result.error)throw Error(result.error);
   tell('합계 대조 완료 · 제외 '+JSON.stringify(result.excluded)+' · 과거 등록월 및 미래월 제외');
   const rows=result.months.map(([ym,g])=>{
    const allowed=ym>='2026-12'&&ym<=todayStr().slice(0,7)&&!index.months.some(x=>x.ym===ym);
    return {ym,g,cells:[ym,sum(g,x=>x[9]),sum(g,x=>x[9]*x[6]),sum(g,x=>x[9]*x[7]),sum(g,x=>x[9]*x[8]),...(allowed?[]:['등록 불가'])],action:allowed?'월 등록':''};
   });
   table(['매출월','건수','대수','공급가','부가세','등록'],rows,{'월 등록':async({ym,g})=>{
    if(!await confirmBox(ym+' 전체 매출 자료가 맞습니까? 월별 집계만 저장하며 이후 중복 등록은 차단합니다.',{title:'월 마감 이력',ok:'저장'}))return;
    await rpc('upload',{ym,groups:g});loaded=false;await fetchIndex();tab='매출';await show();
   }});
  });
 }
 async function show(){await load();if(alive())render()}
 run(async()=>{await fetchIndex();await show()});
}
