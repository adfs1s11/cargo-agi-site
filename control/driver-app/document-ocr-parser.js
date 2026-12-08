// Only fields explicitly labelled on the photographed document become candidates.
export function extractDocumentFields(kind,raw) {
 const text=String(raw||'').normalize('NFKC').replace(/[ \t]+/g,' ');
 const compact=text.replace(/\s/g,'');
 const datePattern=/(?:19|20)\d{2}[-./년]\d{1,2}[-./월]\d{1,2}/g;
 function dates(section) {
   return [...(section||'').matchAll(datePattern)].map(([value])=>{
     const [y,m,d]=value.match(/\d+/g);
     const iso=[y,m.padStart(2,'0'),d.padStart(2,'0')].join('-');
     return Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().slice(0,10)===iso?iso:null;
   }).filter(Boolean);
 }
 function rangeEnd(label) {
   const found=[...compact.matchAll(new RegExp(label+'[:：]?((?:(?:19|20)\\d{2}[-./년]\\d{1,2}[-./월]\\d{1,2}일?)[.~∼～~부터\\-]+(?:(?:19|20)\\d{2}[-./년]\\d{1,2}[-./월]\\d{1,2}))','g'))];
   const pair=found.length===1?dates(found[0][1]):[];
   return pair.length===2&&pair[0]<=pair[1]?pair[1]:null;
 }
 const fields={};
 if(kind==='license'){
   const end=rangeEnd('(?:적성검사기간|갱신기간)');if(end)fields.licenseExpiry=end;
 }else{
   const plates=[...new Set(compact.match(/(?:(?:서울|부산|대구|인천|광주|대전|울산|경기|강원|충북|충남|전북|전남|경북|경남|제주|세종))?\d{2,3}[가-힣]\d{4}(?!\d)/g)||[])];
   if(plates.length===1)fields.plateNo=plates[0];
   if(kind==='insurance'){
     const end=rangeEnd('(?:보험기간|보험가입기간|보장기간)');if(end)fields.insuranceExpiry=end;
   }else{
     const vins=[...new Set(text.toUpperCase().match(/\b[A-HJ-NPR-Z0-9]{17}\b/g)||[])];if(vins.length===1)fields.vin=vins[0];
     const end=rangeEnd('검사유효기간');if(end)fields.inspectionExpiry=end;
     const first=dates(compact.match(/최초등록일[:：]?((?:19|20)\d{2}[-./년]\d{1,2}[-./월]\d{1,2})/)?.[1]);if(first.length)fields.firstRegisteredAt=first[0];
   }
 }
 return fields;
}
