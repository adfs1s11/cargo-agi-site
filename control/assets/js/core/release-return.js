import {transportBrand,canonicalProductBrand} from './transport-brands.js';

// The dispatch destination identifies a return leg. A dealer name followed
// by "(SONA)" is still a delivery, even if the two legs share a VIN.
const sona=/^(?:벤츠|MBK)?(?:화성)?(?:SONA|소나|쏘나)(?:화성)?(?:VPC|PDI)?(?:출고장|사업장|물류센터)?$/;
const ph=/^(?:테슬라|TESLA|지커|ZEEKR)?(?:평택)?(?:(?:PH|피에이치)?선광|PH(?=[12]사업장))(?:[12]사업장)?(?:PDI|VPC)?(?:출고장|물류센터)?$/;
const pls=/^(볼보|VOLVO|BYD|비와이디)?(?:평택)?(?:PLS|피엘에스|GS|지에스)(?:PDI|출고장|물류센터)?$/;
const unclassified=/^(?:기타|미분류|미입력|UNKNOWN|-)?$/i;
export function releaseBrand(order){
  const kind=canonicalProductBrand(order.brand);
  if(!unclassified.test(kind))return kind==='BENZ'?'MBK':kind;
  const brand=transportBrand(order);
  if(brand!=='기타')return brand;
  const vin=String(order.vin||'').trim().toUpperCase();
  const model=String(order.model||'').trim().toUpperCase();
  if(/^L6T/.test(vin)||/^7\s?X\b/.test(model))return 'ZEEKR';
  if(/^(LRW|5YJ|7SA|XP7|7G2)/.test(vin)||/테슬라|TESLA|(?:MODEL|모델)\s*[3YSX]/i.test([order.customer,model].join(' ')))return 'TESLA';
  if(/^(W1[ANKV]|WDD|WDC|WDB|4JG)/.test(vin)||/벤츠|MBK|BENZ|MERCEDES/i.test(order.customer)||/^V\s?300D\b/.test(model))return 'MBK';
  if(/^(VOLVO|볼보|(?:XC|EX|EC|V|S)\s?(?:30|40|60|90)(?!\d))/.test(model))return 'VOLVO';
  if(/^(BYD|비와이디|비야디|ATTO|아토|DOLPHIN|돌핀|SEAL|씰|실라이언)/.test(model))return 'BYD';
  if(/^T\s?35\b/.test(model)&&/(지에스글로벌|GS글로벌|GSGLOBAL)/i.test(String(order.customer||'').replace(/\s/g,'')))return 'BYD';
  return '';
}
export function returnDepot(order){
  const dest=String(order.destination||'').normalize('NFKC').toUpperCase()
    .replace(/[\s·_-]+/g,'').replace(/^(?:하차지|도착지):/,'')
    .replace(/\((?:PDI|VPC)\)$/,'')
    .replace(/(?:\((?:경비실앞하차|회송|반납|입고|복귀)\)|회송|반납|복귀)$/,'')
    .replace(/^(.+?)담당(?:자)?:.*$/,'$1').replace(/^\(([^()]+)\)$/,'$1');
  if(sona.test(dest)){
    const brand=releaseBrand(order);
    return !brand||brand==='MBK'?'SONA':'';
  }
  if(ph.test(dest))return ['TESLA','ZEEKR'].includes(releaseBrand(order))?'PH선광':'';
  const site=pls.exec(dest);
  if(!site||/(?:GS|지에스)$/.test(dest))return '';
  const brand=releaseBrand(order)||canonicalProductBrand(site[1]);
  return ['VOLVO','BYD'].includes(brand)?'PLS':'';
}

export function returnItem(order){
  return {order,category:'return',notes:['출고장 도착 · 출고 확인 제외'],changes:[]};
}

// Keep an outbound report when the same vehicle also comes back that day.
export function releaseFilter(orders,keys){
  const back=new Set(),out=new Set();
  if(!orders.some(returnDepot))return ()=>true;
  for(const order of orders){
    const set=returnDepot(order)?back:out;
    for(const k of keys(order))if(k)set.add(k);
  }
  return row=>{
    const ids=keys(row);
    return !ids.some(k=>back.has(k))||ids.some(k=>out.has(k));
  };
}
