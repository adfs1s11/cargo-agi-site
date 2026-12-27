import {assignedDriver,carrierAssigned} from '../core/dispatch-metrics.js';
import {esc} from '../core/utils.js';
import {REGIONS,destinationRegion} from '../core/destination-regions.js';
import {locationOf} from '../core/mvms-report.js';

const labels={'':'전체',pending:'미배차',assigned:'배차',review:'연결 확인'};
const sites=['SONA','PH선광','PLS'];
const destination=x=>x.order?.destination||x.boardDest||x.row?.destination||x.other?.destination||x.old?.destination||x.dest||'';
const stamp=t=>t&&Number.isFinite(Date.parse(t))?new Date(Date.parse(t)+32400000).toISOString().slice(5,16).replace('T',' '):'';
const join=(...values)=>values.filter(Boolean).join(' · ');
const cell=value=>'<td>'+esc(value||'—')+'</td>';

function summaryRow({site,item:x,region,position,kind}){
  const o=x.order,r=x.row||x,slot=o?.formationSlot;
  const turn=slot?.turn||o?.turn||x.turn;
  const crew=slot?.driver||o?.driver||x.assigned;
  const display=kind==='review'?'연결 확인':kind==='pending'?'미배차':crew||'배차 · 기사 확인';
  const place=position||x.yard?.position||(site===0?locationOf(r):site===1&&(r.yard||r.line||r.cell)?[r.yard||'—',r.line||'—',r.cell||'—'].join(' / '):'');
  const check=site===2?join(r.state==='noApproval'&&'승인일 미기재',r.match):
    join(x.reason,...(x.notes||[]).filter(n=>n!=='미출고'));
  return '<tr>'+cell(sites[site])+cell(region)+cell(destination(x))+
    cell(r.vin||o?.vin||r.commission)+cell(join(site===2&&r.brand,r.model||o?.model))+
    cell(join(display,Number(turn)>0&&turn+'회전',o?.vehicleNo||x.plate))+
    cell(place)+cell(check)+'</tr>';
}

// One date and shared dispatch filters per dialog. Each source owns its release criteria.
export function createReleaseView(root,openSite,refresh,scope){
  let selected='',state='';
  const reports=sites.map(()=>({status:'조회 중',rows:[]}));
  const cache=new WeakMap();
  const other=sites.map(()=>[]),expected=sites.map(()=>new Set());
  const selection=()=>join(selected||'전국',state&&labels[state]);
  const label=rows=>selection()+' 미출고 '+subset(rows).length+'대'+(selected||state?' / 전국 전체 '+rows.length+'대':'');
  const pendingRow=(site,r)=>site===2?['pending','noApproval'].includes(r.state):r.release==='';
  function partition(site,items){
    const ours=[],extra=[];
    for(const item of items){
      const kind=scope.classify(site,item);
      if(kind==='ours')ours.push(item);
      if(kind==='other'||kind==='unknown'){
        const r=item.row||item;
        if(pendingRow(site,r))extra.push({site,r,reason:kind==='unknown'?'식별번호 확인':'당일 시트 미일치'});
      }
    }
    other[site]=extra;
    expected[site]=new Set(ours.filter(x=>pendingRow(site,x.row||x)));
    return ours;
  }
  function info(target,site){
    const report=reports[site];
    const active=reports.flatMap((r,i)=>!r.status&&(!report||i===site)?[i]:[]);
    const pending=active.flatMap(i=>other[i]);
    const open=target.querySelector('details')?.open;
    const line=report?(report.status?report.status+' · 종합 합계 제외':label(report.rows)):'';
    target.innerHTML=(line?'<strong class="'+(report.status?'text-red':'')+'">'+esc(line)+'</strong> · ':'')+
      '<span class="small">구글시트 대조 '+esc(stamp(scope.at))+' · 배차 도착지 기준 · 시트 변경 시 배차판 재조회</span>'+
      (active.length?'<details><summary>기타건 · 전국 미출고 '+pending.length+'대 (합계 제외)</summary>'+
        '<p class="small">조회된 출고장 중 당일 운송목록과 일치하지 않는 차량입니다. 권역·배차 필터와 무관하며 미배차 및 당사 합계에서 제외합니다.</p>'+
        '<div class="scroll-x"></div></details>':'');
    const detail=target.querySelector('details');
    if(!detail)return;
    detail.ontoggle=()=>{
      if(!detail.open)return;
      detail.querySelector('div').innerHTML=pending.length?'<table class="data"><thead><tr><th>출고장</th><th>VIN / Commission</th><th>차종</th><th>원본 도착지</th><th>구분</th></tr></thead><tbody>'+
        pending.map(({site,r,reason})=>'<tr>'+cell(sites[site])+cell(r.vin||r.commission)+cell(r.model)+cell(r.destination||r.dest)+cell(reason)+'</tr>').join('')+'</tbody></table>':'해당 차량이 없습니다.';
    };
    detail.open=!!open;
  }
  function region(x){
    if(x.item&&x.region)return x.region;
    if(!cache.has(x))cache.set(x,destinationRegion({destination:destination(x),customer:x.order?.customer||x.boardCustomer||''}));
    return cache.get(x);
  }
  function assignment(x){
    if(x.item)return x.kind;
    if(x.conflict||x.duplicate)return 'review';
    if(x.order)return assignedDriver(x.order)||carrierAssigned(x.order)?'assigned':'pending';
    return x.boardAssignment||'review';
  }
  const inRegion=x=>!selected||region(x)===selected;
  const inState=x=>!state||assignment(x)===state;
  const subset=rows=>selected||state?rows.filter(x=>inRegion(x)&&inState(x)):rows;
  function controls(target,rows,redraw,available=true){
    const regions=new Map(),states=new Map();
    function add(map,key){map.set(key,(map.get(key)||0)+1);}
    for(const row of rows){
      if(inState(row)){add(regions,'');add(regions,region(row));}
      if(inRegion(row)){add(states,'');add(states,assignment(row));}
    }
    const group=(label,field,options,value,counts)=>
      '<div class="release-tabs" role="group" aria-label="'+label+'"><strong>'+label+'</strong>'+
      options.map(([key,name])=>'<button type="button" class="btn" data-'+field+'="'+key+'" aria-pressed="'+(value===key)+'">'+
        name+' <b>'+(available?counts.get(key)||0:'—')+'</b></button>').join('')+'</div>';
    target.className='release-filters';
    target.innerHTML=group('권역','region',[['','전체'],...REGIONS.map(r=>[r,r])],selected,regions)+
      group('배차 상태','assignment',Object.entries(labels),state,states);
    target.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{
      if(b.hasAttribute('data-region'))selected=b.dataset.region;
      else state=b.dataset.assignment;
      redraw();
      target.querySelectorAll('button')[i]?.focus({preventScroll:true});
      target.closest('section')?.querySelectorAll('.scroll-x,[data-pls-grid]').forEach(box=>{box.scrollTop=0;});
    });
  }
  root.innerHTML='<div class="release-tools"><strong data-count aria-live="polite"></strong><button type="button" class="btn" data-clear>전국 · 배차 전체</button><button type="button" class="btn" data-refresh>저장 자료 다시 조회</button></div>'+
    '<div class="release-totals"></div><div data-scope></div><div data-regions></div>'+
    '<div class="scroll-x" data-combined tabindex="0" role="region" aria-label="종합 미출고 차량 목록"></div>';
  const q=s=>root.querySelector(s);
  const reload=q('[data-refresh]');
  q('[data-clear]').onclick=()=>{selected='';state='';draw();};
  reload.onclick=async()=>{
    reload.disabled=true;reload.textContent='조회 중…';
    try{await refresh();}finally{reload.textContent='저장 자료 다시 조회';reload.disabled=false;}
  };
  function draw(){
    if(root.hidden||!root.isConnected)return;
    const active=reports.filter(r=>!r.status);
    const all=active.flatMap(r=>r.rows),rows=subset(all);
    q('.release-totals').innerHTML=reports.map(({status,rows,at,note},i)=>
      '<button type="button" class="btn" data-site="'+i+'"><strong>'+sites[i]+'</strong>'+
      (status?'<b class="text-red">'+esc(status)+'</b>':'<b>'+esc(label(rows))+'</b>')+
      '<small>'+esc(join(note,stamp(at))||'상세 보기')+' ›</small></button>').join('');
    q('.release-totals').querySelectorAll('button').forEach((b,i)=>b.onclick=()=>openSite(i));
    controls(q('[data-regions]'),all,draw,active.length>0);
    info(q('[data-scope]'));
    q('[data-clear]').hidden=!selected&&!state;
    q('[data-count]').textContent=(active.length?'당사 · '+label(all):'집계 대기')+
      (active.length<3?' · '+active.length+'/3곳 집계 · 미확인 자료 제외':'');
    const box=q('[data-combined]');
    const top=box.scrollTop,left=box.scrollLeft;
    box.innerHTML=rows.length?'<table class="data"><thead><tr>'+
      ['출고장','권역','도착지','VIN / Commission','차종','기사 · 회전 · 운송차량','상품차량 위치','확인 사항'].map(h=>'<th scope="col">'+h+'</th>').join('')+
      '</tr></thead><tbody>'+rows.map(summaryRow).join('')+'</tbody></table>':
      '<p>'+(active.length===3?'선택한 권역과 배차 상태에 해당하는 미출고 차량이 없습니다.':'조회된 미출고 차량이 없습니다. 위 출고장별 조회 상태를 확인하세요.')+'</p>';
    box.scrollTop=top;box.scrollLeft=left;
  }
  function publish(site,items,status='',at='',note='',locations){
    // Compare row identities before applying UI filters. Distinct transport
    // legs may legitimately share a VIN, so a VIN-only Set is insufficient.
    const keys=expected[site];
    if(!status&&(keys.size!==items.length||new Set(items).size!==items.length||items.some(item=>!keys.has(item)))){
      status='상세 대조 불일치 · 재조회 필요';
    }
    const rows=status?[]:items.map(item=>({site,item,kind:assignment(item),region:region(item),position:locations?.get(item.row?.vin)?.position}));
    reports[site]={rows,status,at,note};
    draw();
    return !status;
  }
  return {controls,subset,partition,info,publish,draw,reset(){selected='';state='';},visible:()=>!root.hidden&&root.isConnected};
}
