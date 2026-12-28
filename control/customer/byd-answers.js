import {intentFeatures,parsePlan} from './byd-language.js';
import {orderMatches,orderGroups} from './byd-orders.js';

const validDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const groups={model:'차종별',region:'권역별',destination:'도착지별',assignment:'배차 상태별'};
const format=d=>{const [year,month,day]=d.split('-').map(Number);return year+'년 '+month+'월 '+day+'일';};
const labels=q=>[q.region,q.place,q.model,q.assignment,q.exact?.label,q.vin?'차대번호 끝 '+q.vin.slice(-6):''].filter(Boolean).join(' · ');
const caption=(q,s)=>q.day?q.day:q.from?q.from+(q.pair?' / ':' ~ ')+q.to:s.allowedFrom+' ~ '+s.allowedTo;
const validUnits=n=>Number.isSafeInteger(n)&&n>=0;
const contacts='<button class="dc-action" data-contact>담당자 문의</button>';
const search='<button class="dc-action" data-plan-vin>차대번호로 출고 예정일 찾기</button>';
const retry='<button class="dc-action" data-say="출고 예정">날짜별 전체 대수 보기</button>';
const dateApplies=(q,d,s)=>validDate(d)&&d>=s.allowedFrom&&d<=s.allowedTo&&(!q.day||d===q.day)&&
  (!q.from||(q.pair?d===q.from||d===q.to:d>=q.from&&d<=q.to));

function validate(data,q,scope,list,offset,revision){
  const {rows,days,total,queriedAt,nextOffset,unknown}=data;
  if(data.brand!=='BYD'||data.allowedFrom!==scope.allowedFrom||data.allowedTo!==scope.allowedTo)throw Error('scope');
  if(data.format!==2||!data.revision||revision&&revision!==data.revision||!Number.isFinite(Date.parse(queriedAt))||
     !Array.isArray(days)||!Array.isArray(rows)||!validUnits(total)||!validUnits(unknown)||!Array.isArray(data.groups)||
     days.some(d=>!dateApplies(q,d.date,scope)||!validUnits(d.units)||!d.units)||
     new Set(days.map(d=>d.date)).size!==days.length||days.reduce((n,d)=>n+d.units,0)!==total||
     data.groups.some(g=>typeof g.label!=='string'||!validUnits(g.units))||
     data.groups.reduce((n,d)=>n+d.units,0)!==(q.group?total:0)||
     rows.length!==(list?Math.min(8,total-offset):0)||nextOffset!==(list&&offset+rows.length<total?offset+rows.length:null))throw Error('invalidPage');
  for(const r of rows){
    if(!dateApplies(q,r.date,scope)||!/^[A-Z0-9]{17}$/.test(r.vin)||q.vin&&!r.vin.endsWith(q.vin)||
       q.assignment&&q.assignment!==r.assignment)throw Error('scope');
  }
}

export function planChat({scope,release,read,append,say,esc,count,icon,lock,active,recover,planVin,card,openOrder}){
  let previous=null;
  const reset=()=>{previous=null;};
  const last=()=>previous;
  const note=message=>'<div class="dc-note">'+esc(message)+'</div>';
  function button(item,label,callback){
    const b=document.createElement('button');
    b.className='dc-action';b.textContent=label;b.onclick=callback;
    item.querySelector('.dc-time').before(b);
  }
  function showOrders({filters:q,view,clipped},{rows,at,units}){
    previous={...q};
    const period=caption(q,scope),conditions=labels(q);
    const text=[period,conditions].filter(Boolean).join(' · ');
    const title='배차판 · 운송오더\n'+text+'\nBYD 운송 대수는 '+count(units)+'대입니다.';
    const context=note('배차판의 유효 운송 대수입니다. 예정표의 물량은 합산하지 않습니다.')+
      (clipped?note('조회 권한에 포함된 날짜만 집계했습니다.'):'')+
      (rows.some(r=>!r.units)?note('취소·미출고·확인 중인 내역 등은 운송 대수에서 제외됩니다.'):'');
    const list=filters=>run({filters,view:'list',clipped});
    const only=item=>button(item,'예정표만 보기',()=>run({filters:q,view,clipped,sheetOnly:true}));
    if(view==='list'){
      let start=0;
      function next(){
        const batch=rows.slice(start,start+5);
        const item=append((!start?'<strong class="dc-heading">'+esc(title)+'</strong>'+context:'')+
          '<div class="dc-stack">'+batch.map(r=>card(r,!!q.vin)).join('')+'</div>',false,at);
        item.querySelectorAll('.dc-vehicle').forEach((b,i)=>b.onclick=()=>openOrder(batch[i]));
        start+=batch.length;
        if(start<rows.length)button(item,'더 보기 ('+count(start)+'/'+count(rows.length)+')',e=>{e.currentTarget.remove();next();});
        if(start===batch.length)only(item);
      }
      next();return;
    }
    const item=say(title,context,at);
    if(view==='group'||view==='summary'||view==='compare'){
      const key=q.group||'date',entries=orderGroups(rows,key);
      if(view==='compare'){
        for(const d of [q.from,q.to])if(!entries.some(([date])=>date===d))entries.push([d,0]);
        entries.sort((a,b)=>a[0].localeCompare(b[0]));
      }
      let shown=0;
      function next(){
        for(const [label,n] of entries.slice(shown,shown+12)){
          button(item,label+' · '+count(n)+'대',()=>{
            const copy={...q};delete copy.group;
            if(key==='date'){delete copy.from;delete copy.to;delete copy.pair;copy.day=label;}
            else copy.exact={key,label};
            list(copy);
          });
        }
        shown+=12;
        if(shown<entries.length)button(item,'더 보기',e=>{e.currentTarget.remove();next();});
      }
      next();
    }else button(item,'차량 목록 보기',()=>list(q));
    only(item);
  }
  async function run(input,more=null,offset=0,revision=''){
    if(!active())return;
    lock(true,'BYD 운송오더와 예정 정보를 확인하고 있습니다…');
    try{
      let request=input;
      const interpret=async()=>{
        const info=await release({mode:'interpret',features:intentFeatures(input)});
        if(info.brand!=='BYD'||info.allowedFrom!==scope.allowedFrom||info.allowedTo!==scope.allowedTo)throw Error('scope');
        if(!Array.isArray(info.models)||!Array.isArray(info.destinations))throw Error('invalidPage');
        return parsePlan(input,info,previous);
      };
      let parsedLocally=false;
      if(typeof input==='string'){
        try{
          request=parsePlan(input,{...scope,models:[],destinations:[]},previous);
          parsedLocally=true;
        }catch(e){
          if(e.message!=='filters')throw e;
          request=await interpret();
        }
      }
      if(!active())return;
      if(!request.checked&&!request.sheetOnly&&!more){
        const result=await orderMatches(read,scope,request.filters);
        if(!active())return;
        if(result.rows.length)return showOrders(request,result);
        request.checked=true;
      }
      if(parsedLocally){
        const parsed=await interpret();
        if(!active())return;
        if(!request.sheetOnly&&JSON.stringify(parsed.filters)!==JSON.stringify(request.filters)){
          const result=await orderMatches(read,scope,parsed.filters);
          if(!active())return;
          if(result.rows.length)return showOrders(parsed,result);
        }
        request={...request,...parsed};
      }
      const {filters:q,view,clipped}=request,list=view==='list';
      const data=await release({...q,day:q.day||'',vin:q.vin||'',mode:'plan',list,offset,revision});
      if(!active())return;
      validate(data,q,scope,list,offset,revision);
      more?.remove();
      previous={...q};
      const {total,days,rows,nextOffset,queriedAt}=data;
      const scopeText=caption(q,scope),conditions=labels(q);
      const context=(conditions&&view!=='count'?note(conditions):'')+(clipped?note('조회 권한에 포함된 날짜만 집계했습니다.'):'')+
        (q.place?note('도착지 명칭에 포함된 단어로 검색했습니다.'):'')+
        (q.assignment||q.group==='assignment'||q.exact?.key==='assignment'?note('출고 예정일과 운송일, 전체 차대번호가 일치하는 기록만 연결합니다.'+
          (data.unknown?' 연결이 불확실한 차량 '+count(data.unknown)+'대는 확인이 필요합니다.':'')):'')+
        note((request.checked?'일치하는 운송오더가 없어 배송 예정 정보를 안내합니다. ':'배송 예정 정보 · ')+
          '딜러도착일 기준이며 실제 출고·배송은 미확정입니다.');
      const heading=`<strong class="dc-heading">${esc(q.day?q.day+' ':'')}BYD 출고 예정 · ${count(total)}대</strong>`;
      const dateInfo=!q.day?note('조회 기간 '+scopeText):'';
      const seeList=(item,filters=q,label='차량 목록 보기')=>button(item,label,()=>{
        append(esc(label),true);
        const copy={...filters};delete copy.group;
        run({filters:copy,view:'list',clipped,sheetOnly:request.sheetOnly});
      });
      if(view==='compare'){
        const a=days.find(x=>x.date===q.from)?.units||0,b=days.find(x=>x.date===q.to)?.units||0;
        const result=b===a?'두 날짜의 예정 대수가 같습니다.':'앞 날짜보다 '+count(Math.abs(b-a))+'대 '+(b>a?'늘었습니다.':'줄었습니다.');
        const item=say('BYD 출고 예정 비교\n'+q.from+'　'+count(a)+'대\n'+q.to+'　'+count(b)+'대\n'+result,context,queriedAt);
        if(total)seeList(item);return;
      }
      if(!total){
        const item=say(scopeText+' BYD 출고 예정 차량이 없습니다. (0대)',(view==='count'&&conditions?note(conditions):'')+context+search+contacts,queriedAt);
        if(q.model||q.place||q.region||q.assignment)button(item,'전체 출고 예정 보기',()=>run('출고 예정'));
        return;
      }
      if(view==='count'){
        const when=q.day?format(q.day):scopeText;
        const item=say(when+' BYD '+(conditions?conditions+' ':'')+'출고 예정 차량은 '+count(total)+'대입니다.',
          context,queriedAt);
        seeList(item);
        if(!q.day)button(item,'날짜별 대수',()=>run({filters:q,view:'summary',clipped}));
        if(!q.model)button(item,'차종별 대수',()=>run({filters:{...q,group:'model'},view:'group',clipped}));
        return;
      }
      if(view==='summary'||view==='group'){
        const grouped=view==='group';
        const entries=grouped?data.groups:days.map(d=>({label:d.date,units:d.units}));
        const item=append(heading+dateInfo+context+note(grouped?groups[q.group]+' 대수':'날짜를 누르면 차량 목록이 열립니다.')+
          '<div class="dc-stack dc-days"></div>'+search,false,queriedAt);
        const box=item.querySelector('.dc-days');
        let shown=0;
        function add(){
          const batch=entries.slice(shown,shown+12);shown+=batch.length;
          for(const {label,units} of batch){
            const b=document.createElement('button');
            b.innerHTML=`<span>${esc(label)}</span><b>${count(units)}대</b>${icon('next')}`;
            b.onclick=()=>{
              append(esc(label),true);
              const copy={...q};delete copy.group;
              if(!grouped){delete copy.from;delete copy.to;delete copy.pair;copy.day=label;}
              else copy.exact={key:q.group,label};
              run({filters:copy,view:'list',clipped,sheetOnly:request.sheetOnly});
            };
            box.append(b);
          }
          if(shown<entries.length){
            const b=document.createElement('button');b.textContent='더 보기 ('+shown+'/'+entries.length+')';
            b.onclick=()=>{b.remove();add();};box.append(b);
          }
        }
        add();return;
      }
      const item=append(heading+dateInfo+context+'<div class="dc-stack">'+rows.map(r=>`<div class="dc-detail dc-plan">
        <div class="dc-row"><strong>${esc(r.model)}</strong><time>${esc(r.date)}</time></div>
        <div class="dc-route">도착지　${esc(r.destination)}</div><div class="dc-id">차대번호　${esc(r.vin)}${r.assignment?' · '+esc(r.assignment):''}</div></div>`).join('')+'</div>'+
        (nextOffset!==null?`<button class="dc-action dc-more">더 보기 (${count(nextOffset)}/${count(total)})</button>`:'')+
        search+contacts,false,queriedAt);
      const next=item.querySelector('.dc-more');
      if(next)next.onclick=()=>run(request,next,nextOffset,data.revision);
    }catch(e){
      if(!active())return;
      reset();
      if(e.message==='releaseRange')return say('출고 예정일은 '+scope.allowedFrom+' ~ '+scope.allowedTo+' 범위에서 조회해 주세요.');
      if(e.message==='date')return say('날짜를 확인해 주세요. “12월 30일 출고 예정”처럼 입력하거나 두 날짜를 지정해 주세요.',retry);
      if(e.message==='vinHelp')return planVin();
      if(e.message==='context')return say('먼저 기준이 되는 날짜나 차량을 조회해 주세요.',retry);
      if(e.message==='filters')return say('조회 조건을 확인해 주세요. “내일 부산 아토3 몇 대?”처럼 날짜와 도착지, 차종을 입력해 주세요.',retry+contacts);
      if(e.message==='invalidPage')more?.remove();
      recover(e);
    }finally{if(active())lock();}
  }
  return {run,last,reset,remember:filters=>{previous={...filters};}};
}
