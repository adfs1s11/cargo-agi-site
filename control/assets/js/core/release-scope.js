import {teslaReleaseVin} from './product-yard.js';
import {commissionKey} from './mvms-sheet-rows.js';
import {returnDepot} from './release-return.js';

const normalize=value=>String(value??'').normalize('NFKC').replace(/[\s-]/g,'').toUpperCase();
function identifiers(row,sona){
  const keys=[];
  const vin=normalize(row.vin);
  if(/^[A-HJ-NPR-Z0-9]{17}$/.test(vin))keys.push(vin);
  if(sona)for(const value of [vin,normalize(row.commission)]){
    const number=commissionKey(value);
    if(number)keys.push('COM:'+number);
  }
  return keys;
}

// Membership is independent of driver assignment and of the visible board filters.
// Keep the source identities even when dispatch linking is ambiguous.
export function releaseScope(day,dispatch,basis){
  if(!Number.isFinite(Date.parse(basis?.at))||!basis.orders)return null;
  // The dispatch role receives only projected fields. The sheet worker issues
  // dsp_gs_ + the 64-digit fingerprint even when source metadata is omitted.
  const source=dispatch.filter(r=>r.date===day&&(r.sourceRecordType==='googleSheet'||r.sourceSpreadsheetId||
    r.sourceAssignmentReference?.spreadsheetId||(!r.sourceRecordType&&/^dsp_gs_[a-f0-9]{64}$/.test(r.id))));
  if(!source.length)return null;
  const outbound=new Set(),returns=new Set(),phOut=new Set(),phReturns=new Set(),eligible=new Set();
  for(const row of source){
    const flags=[basis.orders[row.id],basis.separate?.[row.id]];
    if(flags.includes('sourceMissing')||flags.includes('dateMoved'))continue;
    const target=returnDepot(row)?returns:outbound;
    for(const key of identifiers(row,true))target.add(key);
    const redelivery=teslaReleaseVin(row);
    if(redelivery)(target===returns?phReturns:phOut).add(redelivery);
    if(!flags.includes('routeChanged'))eligible.add(row.id);
  }
  if(!outbound.size&&!returns.size&&!phOut.size&&!phReturns.size)return null;
  return {
    at:basis.at,
    eligible:r=>eligible.has(r.id),
    classify(site,item){
      const row=item.row||item;
      if((site===2?row.arrival:row.day)!==day)return 'outside';
      const keys=identifiers(row,site===0);
      if(keys.some(key=>outbound.has(key)||site===1&&phOut.has(key))||item.order&&eligible.has(item.order.id)&&!returnDepot(item.order))return 'ours';
      if(keys.some(key=>returns.has(key)||site===1&&phReturns.has(key)))return 'outside';
      return keys.length?'other':'unknown';
    }
  };
}
