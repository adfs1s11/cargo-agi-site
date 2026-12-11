export function pastedVins(text){
  const cells=String(text).trim().split(/[\t\r\n]+/).map(s=>s.trim().replace(/^"(.*)"$/,'$1').toUpperCase()).filter(Boolean);
  if(cells.length<2)return null;
  const keys=new Set(),invalid=new Set();
  for(const cell of cells){
    if(/^(?:[A-Z0-9]{9}|[A-HJ-NPR-Z0-9]{17})$/.test(cell)&&/\d/.test(cell))keys.add(cell);
    else invalid.add(cell);
  }
  return keys.size?{keys,invalid:[...invalid]}:null;
}

export function matchPastedVins(keys,periodRows,visibleRows){
  const hits=new Map(),missing=[],ambiguous=[],hidden=[],ids=new Set();
  for(const row of periodRows){
    const vin=String(row.vin??'').trim().toUpperCase();
    for(const key of new Set([vin,vin.slice(-9)])){
      if(!keys.has(key))continue;
      if(!hits.has(key))hits.set(key,new Set());
      hits.get(key).add(row.id);
    }
  }
  const visible=new Set(visibleRows.map(r=>r.id));
  for(const key of keys){
    const rows=hits.get(key);
    if(!rows)missing.push(key);
    else if(rows.size!==1)ambiguous.push(key);
    else{
      const [id]=rows;
      if(visible.has(id))ids.add(id);else hidden.push(key);
    }
  }
  return {ids,missing,ambiguous,hidden};
}
