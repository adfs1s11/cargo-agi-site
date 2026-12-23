// Shared parser for dispatch counts. No amount or date inference.
export function transportCount(raw) {
  if (raw == null || (typeof raw==='string' && !raw.trim())) return {units:0,issue:'대수 확인 필요 · 누락'};
  const s=typeof raw==='string'?raw.trim():typeof raw==='number'?String(raw):'';
  if (/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(s)) {
    const n=Number(s.replaceAll(',',''));
    if (n===0) return {units:0,issue:'대수 확인 필요 · 0대'};
    if (n<0) return {units:0,issue:'대수 확인 필요 · 음수'};
    if (Number.isSafeInteger(n) && /^[0-9,]+(?:\.0+)?$/.test(s)) return {units:n,issue:''};
  }
  return {units:0,issue:'대수 확인 필요 · 양의 정수 입력'};
}
export const unitsOf=row=>transportCount(row?.count).units;
export const countIssue=row=>transportCount(row?.count).issue;
export function storedCount(raw){
  return transportCount(raw).units || (typeof raw==='number' && Number.isFinite(raw)?raw:String(raw??'').trim());
}


// A single VIN occupies one loading slot. It is not evidence for billing.
export const inferredUnit=row=>row?.sourceQuantity?.basis==='singleVin';
export const settlementIssue=row=>countIssue(row)||(inferredUnit(row)&&!row?.quantityReviewed?'대수 확인 필요 · 원본 공란 (VIN 배차)':'');
export function vinLoadingSlot(value) {
  const id=String(value??'').trim().toUpperCase();
  return /^(?:[A-HJ-NPR-Z0-9]{17}(?:-(?:[2-9]|[1-9]\d+))?|\d{6,12})$/.test(id);
}
