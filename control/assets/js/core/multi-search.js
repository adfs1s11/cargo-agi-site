// A new cell or comma starts an alternative. Spaces refine one alternative.
const normalize=v=>String(v??'').normalize('NFKC').toLowerCase().trim();
const split=/[,，;；|\t\r\n]+/;
const compact=s=>s.replace(/[\s-]+/g,'');
let previous,patterns;
export function searchGroups(input){
 const q=String(input??'');
 if(q!==previous){
  previous=q;
  patterns=[...new Set(q.split(split).map(normalize).filter(Boolean))].map(value=>value.split(/\s+/).map(s=>compact(s)||s));
 }
 return patterns;
}
export function matchMany(value,input){
 if(!input)return true;
 const groups=searchGroups(input);
 if(!groups.length)return !String(input).trim();
 const line=normalize(value),text=compact(line);
 return groups.some(words=>words.every(w=>text.includes(w)||line.includes(w)));
}
export function installSearchInputs(doc=document){
 const candidate=t=>t?.tagName==='INPUT'&&!t.readOnly&&!t.disabled&&['search','text'].includes(t.type)&&
  (t.type==='search'||t.matches('[data-search],[data-q],[data-find],[data-search-driver]')||/검색|찾기|search|query|(?:^|[- ])q(?:$| )/i.test([t.placeholder,t.id,t.name,t.getAttribute('aria-label')].join(' ')));
 const hint='쉼표로 여러 항목 검색 · 공백으로 조건 추가 · 엑셀 여러 셀 붙여넣기';
 doc.addEventListener('focusin',e=>{
  const t=e.target;if(!candidate(t))return;
  if(!t.title)t.title=hint;
  if(!t.hasAttribute('aria-description'))t.setAttribute('aria-description',hint);
 });
 // Let the dispatch board's exact VIN selection run first.
 doc.addEventListener('paste',e=>{
  const t=e.target;
  if(e.defaultPrevented||!candidate(t))return;
  const raw=e.clipboardData?.getData('text/plain')||'';
  if(!/[\r\n\t]/.test(raw))return;
  const list=raw.split(/[\t\r\n]+/).map(v=>v.trim().replace(/^"(.*)"$/,'$1')).filter(Boolean);
  if(!list.length)return;
  e.preventDefault();
  const text=[...new Set(list)].join(', ');
  if(t.maxLength>=0&&t.value.length-t.selectionEnd+t.selectionStart+text.length>t.maxLength){
   t.setCustomValidity('검색 항목이 너무 많습니다. 나누어 붙여넣으세요.');t.reportValidity();
   t.setCustomValidity('');return;
  }
  t.setRangeText(text,t.selectionStart,t.selectionEnd,'end');
  t.dispatchEvent(new Event('input',{bubbles:true}));
  if(t.isConnected)t.dispatchEvent(new Event('change',{bubbles:true}));
 });
}
