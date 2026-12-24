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
export function createReleaseView(root,openSite,refresh){
  let selected='',state='';
  const reports=sites.map(()=>({status:'조회 중',rows:[]}));
  const cache=new WeakMap();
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
  root.innerHTML='<div class="release-totals" aria-live="polite"></div><div data-regions></div>'+
    '<div class="release-tools"><strong data-count></strong><button type="button" class="btn" data-refresh>저장 자료 다시 조회</button></div>'+
    '<div class="scroll-x" data-combined tabindex="0" role="region" aria-label="종합 미출고 차량 목록"></div>';
  const q=s=>root.querySelector(s);
  const reload=q('[data-refresh]');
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
      (status?'<b class="text-red">'+esc(status)+'</b>':'<b>미출고 '+subset(rows).length+'대</b>')+
      '<small>'+esc(join(note,stamp(at))||'상세 보기')+' ›</small></button>').join('');
    q('.release-totals').querySelectorAll('button').forEach((b,i)=>b.onclick=()=>openSite(i));
    controls(q('[data-regions]'),all,draw,active.length>0);
    q('[data-count]').textContent=join(selected||'전체 권역',state&&labels[state])+' · '+(active.length?'미출고 '+rows.length+'대':'집계 대기')+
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
    const rows=status?[]:items.map(item=>({site,item,kind:assignment(item),region:region(item),position:locations?.get(item.row?.vin)?.position}));
    reports[site]={rows,status,at,note};
    draw();
  }
  return {controls,subset,publish,draw,reset(){selected='';state='';},visible:()=>!root.hidden&&root.isConnected};
}
