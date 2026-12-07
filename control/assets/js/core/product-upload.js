import {productFamily} from './product-family.js';

const columns = {
  '브랜드':'brand', '모델':'model', '트림':'trim', '시세(만원)':'price', '판매처':'dealer',
  '지역':'region', '출처':'sourceUrl', '최신화일':'updatedAt', '메모':'note', '대표모델':'representativeModel',
  '공차중량kg':'weightKg', '전장mm':'lengthMm', '차체전폭mm':'widthMm', '전고mm':'heightMm',
  '미러접음mm':'widthFoldedMm', '미러펼침mm':'widthWithMirrorsMm', '제원확인일':'specVerifiedAt', '공식출처':'specSources',
};
export const reviewColumns = ['이력운송대수','확인5대장비회전','검토등급','기준월','장비구조','엔진적용상태'];
export const uploadHeaders = [...Object.keys(columns), ...reviewColumns, '등록ID', '등록구분'];
const aliases = {'가격':'시세(만원)','시세':'시세(만원)','딜러':'판매처','URL':'출처','출처URL':'출처'};
const specs = new Set(['weightKg','lengthMm','widthMm','heightMm','widthFoldedMm','widthWithMirrorsMm']);
const text = v => String(v ?? '').trim();
const norm = v => text(v).normalize('NFKC').replace(/\s+/g,' ').toLowerCase();
const key = p => JSON.stringify([p.brand,p.model,p.trim].map(norm));
export async function newProductId(identity) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key(identity)));
  return 'prd_file_'+Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const kind = p => p.recordType === 'representative' ? '대표 모델' : '세부 출고명';

export function reviewValues(p) {
  const h=p.historyEvidence, c=h?.segment?.candidate;
  return [h?.units??0,h?.eligibleTrips??0,c?.grade||'미확인',c?.month||'',c?.structure||'','검토용'];
}
export function exportProduct(p) {
  return [...Object.values(columns).map(k => {
    if(k==='representativeModel') return p[k] || productFamily(p).model || '';
    if(k==='specSources') return (p[k]||[]).join(' / ');
    return p[k] ?? '';
  }), ...reviewColumns.map((name,i)=>p.uploadReview?.[name]??reviewValues(p)[i]),p.id,kind(p)];
}
function valueOf(name,raw) {
  const v=text(raw), k=columns[name];
  if(k==='price'||specs.has(k)||reviewColumns.slice(0,2).includes(name)){
    if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(v)) throw Error(name+' 숫자를 확인하세요.');
    const n=Number(v.replace(/,/g,''));
    if(!Number.isFinite(n)||n>Number.MAX_SAFE_INTEGER||(reviewColumns.includes(name)&&!Number.isInteger(n))||
       (specs.has(k)&&(n>(k==='weightKg'?100000:30000)||(k!=='weightKg'&&n>0&&n<100)))) throw Error(name+' 단위·범위를 확인하세요.');
    return n;
  }
  if(k==='updatedAt'||k==='specVerifiedAt'){
    const m=v.match(/^(\d{4})[-./]\s*(\d{1,2})[-./]\s*(\d{1,2})\.?$/);
    if(m){const date=[m[1],m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-');
      if(!isNaN(Date.parse(date))&&new Date(date).toISOString().startsWith(date+'T'))return date;}
    throw Error(name+' 날짜를 확인하세요.');
  }
  if(k==='specSources') {
    const urls=[...new Set(v.split(/\s+\/\s+|[\r\n]+/).map(text).filter(Boolean))];
    if(urls.some(u=>{try{return new URL(u).protocol!=='https:';}catch{return true;}}))throw Error('공식출처의 HTTPS 주소를 확인하세요.');
    return urls;
  }
  return v;
}

export function planProducts(matrix, products) {
  const headers=(matrix[0]||[]).map(c=>text(c).replace(/\s/g,'')).map(c=>aliases[c]||c);
  if(!['브랜드','모델'].every(k=>headers.includes(k))) throw Error('첫 행에 브랜드와 모델 열이 필요합니다.');
  const known=headers.filter(h=>uploadHeaders.includes(h));
  if(new Set(known).size!==known.length)throw Error('같은 이름의 열이 두 개 이상 있습니다.');
  const byKey=new Map(), byId=new Map(products.map(p=>[p.id,p]));
  for(const p of products){const k=key(p);if(!byKey.has(k))byKey.set(k,[]);byKey.get(k).push(p);}
  const inputs=[], counts=new Map();
  matrix.slice(1).forEach((cells,i)=>{
    if(!cells.some(c=>text(c)))return;
    const r=Object.fromEntries(headers.map((h,j)=>[h,text(cells[j])]));
    const identity={brand:r['브랜드'],model:r['모델'],trim:r['트림']||''};
    const k=key(identity),id=r['등록ID'],type=r['등록구분'];
    const token=id?'id:'+id:JSON.stringify([k,type||'']);
    counts.set(token,(counts.get(token)||0)+1);
    inputs.push({r,identity,k,id,type,token,line:i+2});
  });
  if(!inputs.length)throw Error('입력된 상품차량이 없습니다.');
  const rows=inputs.map(({r,identity,k,id,type,token,line})=>{
    const base={line,identity};
    try{
      if(!identity.brand||!identity.model)throw Error('브랜드·모델 누락');
      if(counts.get(token)>1)throw Error('파일 내 식별 정보 중복');
      if(type&&!['대표 모델','세부 출고명'].includes(type))throw Error('등록구분 확인 필요');
      const matches=(byKey.get(k)||[]).filter(p=>!type||kind(p)===type);
      if(id&&!byId.has(id))throw Error('기존 등록ID를 찾을 수 없음');
      if(!id&&matches.length>1)throw Error('동일 이름의 등록 자료가 여러 개입니다. 등록ID 확인 필요');
      const old=id?byId.get(id):matches[0];
      if(old&&(key(old)!==k||(type&&kind(old)!==type)))throw Error('등록ID와 브랜드·모델·트림 또는 등록구분 불일치');
      if(!old&&!headers.includes('트림')&&products.some(p=>norm(p.brand)===norm(identity.brand)&&norm(p.model)===norm(identity.model)))throw Error('기존 모델의 트림 열을 추가해 주세요.');
      if(!old&&type==='대표 모델')throw Error('대표 모델은 공식 제원 메뉴에서 먼저 등록하세요.');
      const patch={},changes=[],review={...old?.uploadReview},ranges={...old?.specRanges};
      for(const name of known){
        if(!r[name]||['브랜드','모델','트림','등록ID','등록구분'].includes(name))continue;
        const v=valueOf(name,r[name]),field=columns[name],reviewIdx=reviewColumns.indexOf(name);
        const prev=reviewIdx>=0 ? review[name]??reviewValues(old||{})[reviewIdx] :
          field==='representativeModel' ? old?.representativeModel||productFamily(old||identity).model : old?.[field];
        if(same(v,prev)||(typeof v==='number'&&text(prev)!==''&&Number(prev)===v))continue;
        if(old?.specLock&&(specs.has(field)||field==='specSources'||field==='specVerifiedAt'))throw Error('수동 제원 보호 중 · 변경 내용 확인 필요');
        changes.push({name,before:prev??'',after:v});
        if(reviewIdx>=0){review[name]=v;patch.uploadReview=review;}
        else {patch[field]=v;
          if(specs.has(field)&&ranges[field]){delete ranges[field];patch.specRanges=ranges;}}
      }
      return {...base,id:old?.id,status:old?(changes.length?'변경':'동일'):'신규',changes,patch};
    }catch(e){return {...base,status:'확인 필요',reason:e.message};}
  });
  const targets=new Map();
  for(const row of rows.filter(r=>r.status!=='확인 필요')){
    const token=row.id||key(row.identity);
    if(!targets.has(token))targets.set(token,[]);targets.get(token).push(row);
  }
  for(const group of targets.values())if(group.length>1)for(const row of group){
    row.status='확인 필요';row.reason='여러 행이 같은 상품차량을 가리킵니다.';
  }
  return rows;
}
