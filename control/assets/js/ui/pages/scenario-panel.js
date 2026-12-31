import {prepare,simulate,readActuals} from './business-forecast.js';
import {parseCompany,assumeFile} from './scenario-input.js';
import {modes} from './payroll-import.js';
import {months} from './profit-model.js';
import {units} from './profit-form.js';
import {costs} from './expense-model.js';

const fmt=n=>Math.round(n).toLocaleString('ko-KR')+'원';
const sum=(model,k)=>model.plan.reduce((s,r)=>s+r[k],0);
const brief=model=>[5,16,36,64].map((k,i)=>['매출','원가','판관비','영업이익'][i]+' '+fmt(sum(model,k))).join(' · ');
const check=model=>model.plan.map(r=>[5,16,36,64].map(k=>r[k]));
const decode=doc=>{
 if(doc?.format!==1||doc.plan?.rows?.length!==29||doc.check?.length!==12)throw Error('지원하지 않는 시나리오입니다.');
 const config={...doc.options,off:new Set(doc.options.off)};
 const model=simulate(prepare(readActuals(doc.ledger),doc.plan,config),config);
 if(check(model).some((line,i)=>line.some((n,j)=>!Number.isFinite(n)||!Number.isFinite(doc.check[i]?.[j])||Math.abs(n-doc.check[i][j])>.01)))throw Error('저장 당시에 계산한 월 손익과 달라 현재 작업을 유지했습니다.');
 return {config,model};
};
const info=options=>[
 ...Object.values(options.files||{}).map(r=>[r.name,r.note]),
 ...Object.entries(options.amounts||{}).map(([key,a])=>['업무 코드·월 '+key,'매출 / 매입 / 기타 원가　'+a.map(n=>n==null?'유지':fmt(n)).join(' / ')]),
 ...(options.adjust||[]).map(({unit,edit,used})=>[units[unit]+' '+used.join('·')+'월',costs.flatMap(([label],j)=>edit.rates[j]||edit.extra[j]?[label+' '+edit.rates[j]+'% '+fmt(edit.extra[j])]:[]).concat(edit.staff.map(s=>units[s.unit]+' '+s.start+'~'+s.end+'월 '+s.count+'명')).join(' / ')])
];

export function scenarioPanel(root,{state,ready,commit,restore}){
 const get=id=>root.querySelector('#sc-'+id);
 root.innerHTML='<div class="pf-tools"><b>2027년 내 시나리오</b><input id="sc-name" type="text" maxlength="50" placeholder="예시　기본안" aria-label="시나리오 이름"><button id="sc-save" class="primary">서버에 새 버전 저장</button><button id="sc-list">저장 목록</button><select id="sc-history" aria-label="내 시나리오 버전"><option>목록을 먼저 조회하세요</option></select><button id="sc-open" disabled>불러오기</button><button id="sc-new">최신 원장으로 새로 시작</button></div>'+
 '<p id="sc-state"></p><details id="sc-tools"><summary>회사 양식 업로드 · 매출·매입 직접 입력 · 반영 내역</summary>'+
 '<p>공급가 기준 원 단위입니다. 파일은 이 시나리오에만 적용되며 저장 시 기준 자료와 입력 가정이 함께 보관됩니다. 원장과 기존 계획은 유지됩니다.</p>'+
 '<div class="pf-tools"><select id="sc-kind" aria-label="회사 양식"><option value="annual">손익계획 25개 시트</option><option value="brand">매출추정 29개 업무</option><option value="pay">부서 인건비 집계</option></select><select id="sc-mode" aria-label="급여 대체 범위" hidden></select><input type="file" accept=".xlsx" aria-label="회사 양식 파일" id="sc-file"><button id="sc-remove">선택 양식 해제</button></div>'+
 '<p>손익계획 → 매출·직접운송비 → 업무별 직접 입력 → 대수·단가와 가중치 → 급여 대체 및 판관비 조정 순으로 계산됩니다. 판관비·영업이익 검토에서 조정한 뒤 반영 버튼을 눌러 주세요.</p>'+
 '<div class="pf-tools"><select id="sc-job" aria-label="금액 입력 업무"></select><select id="sc-month" aria-label="금액 입력 월"></select>'+
 ['총매출','매입(직접운송비)','기타 원가'].map((n,i)=>'<label>'+n+' <input type="number" step="1" id="sc-n'+i+'" placeholder="기준 유지"></label>').join('')+
 '<button id="sc-set">금액 미리보기</button></div><p>월 기준액 수정입니다. 빈칸은 기존 기준을 사용합니다. 같은 업무의 년간 대수·단가 변경 또는 가중치가 있으면 월 금액을 다시 배분합니다.</p>'+
 '<div id="sc-review" hidden><p id="sc-note"></p><p id="sc-before"></p><strong id="sc-after"></strong><div class="pf-tools"><button class="primary" id="sc-apply">확인 후 적용</button><button id="sc-cancel">취소</button></div></div>'+
 '<ul id="sc-log"></ul><button id="sc-clear">판관비·인력 조정 해제</button></details><p id="sc-msg" role="status"></p>';
 modes.forEach((label,i)=>get('mode').add(new Option(label,i)));
 months.forEach(m=>get('month').add(new Option(m+'월',m)));
 let pending=null,current=null,items=[],saved=null,busy=false,epoch=0,enabled=false;
 const label=()=>current?current.title+' v'+current.revision+(saved===state().config?'':' · 수정 중'):'저장 전 시나리오';
 const msg=s=>get('msg').textContent=s;
 const discard=()=>{pending=null;get('review').hidden=true;};
 const key=()=>get('job').value+':'+get('month').value;
 function values(){
  const {config}=state(),line=config.amounts?.[key()];
  for(let j=0;j<3;j++)get('n'+j).value=line?.[j]??'';
 }
 function refresh(on){
  root.hidden=!on;
  if(enabled!==on){epoch++;enabled=on;discard();}
  if(!on)return;
  const {config,model,stamp}=state();
  if(pending&&pending.model!==model)discard();
  const records=info(config);
  get('state').textContent=label()+'　·　'+(current?'저장 기준 고정':'조회 기준')+' '+(stamp||'준비 중')+'　·　반영 내역 '+records.length+'건　·　본인 계정 전용';
  get('log').replaceChildren(...records.map(a=>{const el=document.createElement('li');el.textContent=a.join('　');return el;}));
  const job=get('job'),last=job.value;
  job.replaceChildren(...(model?.rows||[]).filter(r=>!r.unlinked&&r.unit!=='delta').map(r=>new Option([units[r.unit],r.brand,r.party,r.job].join(' / '),r.code)));
  if([...job.options].some(o=>o.value===last))job.value=last;
  values();
  get('clear').hidden=!config.adjust?.length;
  get('remove').disabled=busy||!model||!config.files?.[get('kind').value];
  get('open').disabled=!items.length||busy;
  for(const id of ['save','file','set','clear','apply'])get(id).disabled=busy||!model;
  for(const id of ['list','new','history','name'])get(id).disabled=busy;
 }
 function preview(config,note){
  const s=state();
  const result=simulate(prepare(readActuals(s.ledger),s.plan,config),config);
  pending={model:s.model,config};
  get('note').textContent=note;
  get('before').textContent='현재　'+brief(s.model);
  get('after').textContent='적용 후　'+brief(result)+'　/　영업이익 차이 '+fmt(sum(result,64)-sum(s.model,64));
  get('review').hidden=false;msg('적용 전입니다. 년간 합계와 차이를 확인하세요.');
 }
 const run=fn=>async()=>{
  if(busy||!enabled||!ready())return;
  msg('');
  try{await fn();}catch(e){msg(e.message||'처리할 수 없습니다. 권한과 연결 상태를 확인하세요.');}
 };
 const buttons=(id,fn)=>get(id).onclick=run(fn);
 get('job').onchange=get('month').onchange=()=>{discard();values();};
 get('kind').onchange=()=>{discard();get('mode').hidden=get('kind').value!=='pay';get('remove').disabled=!state().config.files?.[get('kind').value];};
 get('mode').onchange=discard;
 for(let j=0;j<3;j++)get('n'+j).oninput=discard;
 get('file').onchange=run(async()=>{
  const file=get('file').files[0];get('file').value='';discard();
  if(!file)return;
  if(!/\.xlsx$/i.test(file.name)||file.size>15000000)throw Error('15MB 이하의 xlsx 파일을 선택하세요.');
  const token=++epoch,kind=get('kind').value,mode=+get('mode').value,start=state().model;
  msg('양식과 합계를 확인하고 있습니다.');
  const data=await file.arrayBuffer();
  if(token!==epoch||!ready()||kind!==get('kind').value||mode!==+get('mode').value||state().model!==start||busy)return;
  const fileData=parseCompany(globalThis.XLSX.read(data,{type:'array',cellFormula:true,sheetStubs:true}),kind,state().plan,mode);
  preview(assumeFile(structuredClone(state().config),fileData,file.name),file.name+'　'+fileData.note);
 });
 buttons('set',()=>{
  discard();
  const amounts=[0,1,2].map(n=>{
   const el=get('n'+n);
   if(!el.validity.valid||Math.abs(el.valueAsNumber)>1e14)throw Error('원 단위 정수를 확인하세요.');
   return el.value===''?null:el.valueAsNumber;
  });
  const draft=structuredClone(state().config);
  draft.amounts??={};
  if(amounts.every(v=>v==null))delete draft.amounts[key()];else draft.amounts[key()]=amounts;
  preview(draft,get('job').selectedOptions[0].text+' '+get('month').value+'월 기준액을 변경합니다.');
 });
 buttons('remove',()=>{
  const k=get('kind').value,draft=structuredClone(state().config);
  discard();
  if(!draft.files?.[k])throw Error('해당 양식이 적용되지 않았습니다.');
  delete draft[k];delete draft.files[k];
  if(k==='brand'){draft.rate=draft.preBrand.rate;draft.links=draft.preBrand.links;delete draft.preBrand;}
  preview(draft,'선택 양식을 해제합니다.'+(k==='brand'?' 부서 연결·기타매출률은 업로드 전으로 돌아갑니다.':''));
 });
 buttons('clear',()=>{const draft=structuredClone(state().config);delete draft.adjust;preview(draft,'판관비·인력 수동 조정을 모두 해제합니다.');});
 buttons('apply',()=>{
  if(!pending||pending.model!==state().model)throw Error('기준이 바뀌었습니다. 다시 미리보기 하세요.');
  const draft=pending.config;discard();commit(draft);msg('적용했습니다. 계속 사용하려면 서버에 저장하세요.');
 });
 buttons('cancel',()=>{discard();msg('미리보기를 취소했습니다.');});
 buttons('new',()=>{
  if(!confirm('화면의 미저장 입력을 버리고 최신 기준으로 돌아갈까요? 저장 버전은 유지됩니다.'))return;
  current=saved=null;discard();get('name').value='';restore(null);msg('최근 조회 원장으로 돌아왔습니다.');
 });
 function history(rows){
  items=rows;
  get('history').replaceChildren(...rows.map((r,i)=>new Option(r.title+' v'+r.revision+' · '+new Date(r.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}),i)));
  if(!rows.length)get('history').add(new Option('저장본 없음',''));
 }
 async function request(op){
  if(pending&&op!=='list')throw Error('미리보기를 적용하거나 취소한 뒤 진행하세요.');
  const s=state(),title=get('name').value.trim(),p={op,year:2027};
  if(op==='save'&&root.querySelector('#sc-tools[open]')&&[0,1,2].some(j=>{
   const el=get('n'+j);
   return !el.validity.valid||(el.value===''?null:el.valueAsNumber)!==(s.config.amounts?.[key()]?.[j]??null);
  }))throw Error('변경한 직접 입력액을 먼저 미리보기 후 적용하세요.');
  if(op==='save'){
   if(!title||/[<>\x00-\x1f]/.test(title))throw Error('시나리오 이름을 확인하세요.');
   p.title=title;p.revision=current?.title===title?current.revision:0;
   p.doc={format:1,ledger:s.ledger,plan:s.plan,stamp:s.stamp,options:{...s.config,off:[...s.config.off]},check:check(s.model)};
   decode(p.doc);
  }
  if(op==='load'){
   if(!confirm('선택한 버전으로 화면의 입력을 교체할까요? 저장하지 않은 변경은 사라집니다.'))return;
   const chosen=items[+get('history').value];
   p.title=chosen.title;p.revision=chosen.revision;
  }
  const token=++epoch;busy=true;for(const id of ['list','save','open','new'])get(id).disabled=true;msg('서버에서 처리 중입니다.');
  try{
   const reply=await s.rpc('mm_profit_scenario',{p});
   if(token!==epoch||!ready())return;
   if(op==='list'){history(reply);msg('내 저장본 '+reply.length+'개');return;}
   if(reply?.title!==p.title||reply?.revision!==(op==='save'?p.revision+1:p.revision))throw Error('저장 버전을 확인하지 못했습니다. 목록에서 다시 확인하세요.');
   const {config}=decode(reply.doc);
   if(state().config!==s.config||state().model!==s.model){
    msg(op==='save'?'요청 시점의 입력을 저장했습니다. 현재 변경은 미저장 상태입니다.':'화면이 변경되어 불러오기를 중단했습니다.');return;
   }
   const {doc,...meta}=reply;
   current=meta;saved=config;get('name').value=meta.title;
   history([meta,...items.filter(r=>r.title!==meta.title||r.revision!==meta.revision)]);
   restore({...doc,config});
   msg(label()+(op==='save'?' 저장':' 복원')+' 및 12개월 검산 완료');
  }finally{busy=false;refresh(enabled);}
 }
 for(const [id,op] of [['save','save'],['open','load'],['list','list']])buttons(id,()=>request(op));
 return {refresh,label,info:()=>[['2027년 시나리오',label(),state().stamp],...info(state().config)]};
}
