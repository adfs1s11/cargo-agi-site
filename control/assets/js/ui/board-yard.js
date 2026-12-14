import {esc} from '../core/utils.js';
import {yardIndex,yardMatch,teslaReleaseVin} from '../core/product-yard.js';
import {readYard} from './product-yard.js';

// Each board owns its results. Only visible shipments trigger a read.
export function mountBoardYard(owner,allowed,read=readYard){
  const records=new Map(),days=new Map(),hosts=new Set();
  let running=0,timer;
  function slot(row){
    records.set(String(row.id),row);
    return '<span class="board-yard" data-order-yard="'+esc(row.id)+'">'+esc(row.position||'위치 미등록')+'</span>';
  }
  function paint(){
    if(!owner.isConnected)return;
    const visibleDays=new Set();
    for(const host of hosts){
      if(!host.isConnected){hosts.delete(host);continue;}
      for(const cell of host.querySelectorAll('[data-order-yard]')){
        const row=records.get(cell.dataset.orderYard);
        if(!row)continue;
        const key=String(row.vin||'').trim().toUpperCase();
        const eligible=allowed&&/^\d{4}-\d{2}-\d{2}$/.test(row.date)&&(!!teslaReleaseVin(row)||/^[A-HJ-NPR-Z0-9]{17}$/.test(key)||(/^[A-Z][0-9]{6}$/.test(key)&&/테슬라|tesla/i.test([row.brand,row.customer].join(' ')))||(/^\d{9,10}$/.test(key)&&/벤츠|MBK|MERCEDES|BENZ/i.test([row.brand,row.customer].join(' '))));
        if(eligible)visibleDays.add(row.date);
        if(eligible&&!days.has(row.date))days.set(row.date,{status:'queued'});
        const entry=eligible&&days.get(row.date);
        const found=entry?.index&&yardMatch(entry.index,row);
        const localTime=Date.parse(row.positionUpdatedAt)||0;
        const location=found?.position&&(!row.position||(Date.parse(found.updated_at)||0)>=localTime)?found.position:row.position;
        const failed=entry?.status==='error',loading=entry&&['queued','loading'].includes(entry.status);
        const label=location|| (loading?'위치 조회 중…':failed?'위치 확인 필요':'위치 미등록');
        cell.textContent=label;
        cell.classList.toggle('has-location',Boolean(location));
        if(failed){
          const button=cell.ownerDocument.createElement('button');
          button.type='button';button.className='btn btn-sm btn-ghost';button.textContent='위치 다시 조회';
          button.onclick=e=>{e.stopPropagation();invalidate(row.date);};cell.append(' ',button);
        }
      }
    }
    for(const [day,entry] of days){
      if(running>=2)break;
      if(!visibleDays.has(day)||entry.status!=='queued')continue;
      entry.status='loading';running++;
      Promise.resolve().then(()=>read(day)).then(rows=>{entry.index=yardIndex(rows);entry.status='ready';})
        .catch(()=>{entry.status='error';}).finally(()=>{running--;paint();});
    }
  }
  function refresh(){
    if(!owner.isConnected){clearInterval(timer);return;}
    if(document.hidden)return;
    for(const entry of days.values())if(entry.status!=='loading')entry.status='queued';
    paint();
  }
  function invalidate(day){days.delete(day);paint();}
  return {slot,invalidate,connect(host){if(host){hosts.add(host);paint();if(allowed&&!timer)timer=setInterval(refresh,60000);}}};
}
