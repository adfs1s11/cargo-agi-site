import {esc} from '../core/utils.js';
import {REGIONS,destinationRegion} from '../core/destination-regions.js';
import {locationOf} from '../core/mvms-report.js';

const sites=['SONA','PH선광','PLS'];
const destination=x=>x.order?.destination||x.boardDest||x.row?.destination||x.other?.destination||x.old?.destination||x.dest||'';
const stamp=t=>t&&Number.isFinite(Date.parse(t))?new Date(Date.parse(t)+32400000).toISOString().slice(5,16).replace('T',' '):'';
const join=(...values)=>values.filter(Boolean).join(' · ');
const cell=value=>'<td>'+esc(value||'—')+'</td>';

function summaryRow({site,item:x,region,position}){
  const o=x.order,r=x.row||x,slot=o?.formationSlot;
  const turn=slot?.turn||o?.turn||x.turn;
  const crew=slot?.driver||o?.driver||x.assigned;
  const place=position||x.yard?.position||(site===0?locationOf(r):site===1&&(r.yard||r.line||r.cell)?[r.yard||'—',r.line||'—',r.cell||'—'].join(' / '):'');
  const check=site===2?join(r.state==='noApproval'&&'승인일 미기재',r.match):
    join(x.reason,...(x.notes||[]).filter(n=>n!=='미출고'));
  return '<tr>'+cell(sites[site])+cell(region)+cell(destination(x))+
    cell(r.vin||o?.vin||r.commission)+cell(join(site===2&&r.brand,r.model||o?.model))+
    cell(join(crew||(!o&&!x.boardDest?'배차 미연결':'기사 미지정'),Number(turn)>0&&turn+'회전',o?.vehicleNo||x.plate))+
    cell(place)+cell(check)+'</tr>';
}

// One date and one regional selection per dialog. Each source owns its release criteria.
export function createReleaseView(root,openSite,refresh){
  let selected='';
  const reports=sites.map(()=>({status:'조회 중',rows:[]}));
  const cache=new WeakMap();
  function region(x){
    if(x.item&&x.region)return x.region;
    if(!cache.has(x))cache.set(x,destinationRegion({destination:destination(x),customer:x.order?.customer||x.boardCustomer||''}));
    return cache.get(x);
  }
  const subset=rows=>selected?rows.filter(x=>region(x)===selected):rows;
  function controls(target,rows,redraw,available=true){
    const counts=new Map();
    for(const x of rows){const k=region(x);counts.set(k,(counts.get(k)||0)+1);}
    target.className='release-regions';
    target.setAttribute('role','group');
    target.setAttribute('aria-label','도착 권역');
    target.innerHTML='<strong>권역</strong>'+['',...REGIONS].map((name,i)=>
      '<button type="button" class="btn" data-region="'+name+'" aria-pressed="'+(selected===name)+'">'+
      (name||'전체')+' <b>'+(available?(i?counts.get(name)||0:rows.length):'—')+'</b></button>').join('');
    target.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{
      selected=b.dataset.region;
      redraw();
      target.querySelectorAll('button')[i]?.focus({preventScroll:true});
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
    q('[data-count]').textContent=(selected||'전체 권역')+' · '+(active.length?'미출고 '+rows.length+'대':'집계 대기')+
      (active.length<3?' · '+active.length+'/3곳 집계 · 미확인 자료 제외':'');
    const box=q('[data-combined]');
    const top=box.scrollTop,left=box.scrollLeft;
    box.innerHTML=rows.length?'<table class="data"><thead><tr>'+
      ['출고장','권역','도착지','VIN / Commission','차종','기사 · 회전 · 운송차량','상품차량 위치','확인 사항'].map(h=>'<th scope="col">'+h+'</th>').join('')+
      '</tr></thead><tbody>'+rows.map(summaryRow).join('')+'</tbody></table>':
      '<p>'+(active.length===3?'해당 권역에 미출고 차량이 없습니다.':'조회된 미출고 차량이 없습니다. 위 출고장별 조회 상태를 확인하세요.')+'</p>';
    box.scrollTop=top;box.scrollLeft=left;
  }
  function publish(site,items,status='',at='',note='',locations){
    const rows=status?[]:items.map(item=>({site,item,region:region(item),position:locations?.get(item.row?.vin)?.position}));
    reports[site]={rows,status,at,note};
    draw();
  }
  return {controls,subset,publish,draw,reset(){selected='';},visible:()=>!root.hidden&&root.isConnected};
}
