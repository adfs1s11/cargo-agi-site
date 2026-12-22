import {boardBrands,boardQueryBrand} from '../../core/board-brand.js';
export const noticeLabel=value=>boardQueryBrand(value)||String(value||'').trim().toUpperCase();
const clean=items=>[...new Set(items.map(noticeLabel).filter(s=>s&&s.length<=40))];
export const mainLabels=clean(boardBrands.filter(s=>s!=='기타'));
export function noticeOptions(host,call,previous=[],route=false){
 const list=host.querySelector('[data-notice-options]'),feedback=host.querySelector('[data-choice-status]');
 function fill(data={}){
  const brands=clean([...mainLabels,...(data.brands||[]),...previous]);
  const clients=clean(data.clients||[]).filter(n=>!brands.includes(n));
  list.replaceChildren();
  if(!route)list.add(new Option('브랜드·거래처 선택',''));
  for(const [name,items] of [['브랜드',brands],['거래처',clients]]){
   if(!items.length||route&&name==='거래처')continue;
   const group=route?list:document.createElement('optgroup');
   if(!route){group.label=name;list.append(group);}
   for(const v of items)group.append(new Option(v,v));
  }
 }
 fill();
 if(!call)return;
 call('mm_notice_choices',{}).then(data=>{
  if(!list.isConnected)return;
  const value=list.value;fill(data);if(!route)list.value=value;
  if(feedback)feedback.textContent='';
 }).catch(()=>{if(feedback)feedback.textContent='최신 목록을 불러오지 못했습니다. 직접 입력하거나 작성 창을 다시 열어 주세요.';});
}
