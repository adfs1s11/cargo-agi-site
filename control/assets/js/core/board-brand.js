// Keep the dispatch filters and SMS audience aligned with tms_private.urgent_brand.
// Billing, order identities and source customer labels remain unchanged.
export const boardBrands=['TESLA','MBK','BYD','VOLVO','POLSTAR','GM','GM 뷰익','ZEEKR','KGM','기타'];
export function boardBrand(row){
 const c=String(row.customer||'').replace(/\s/g,'').toUpperCase(),m=String(row.model||'').toUpperCase(),k=String(row.brand||'').trim().toUpperCase();
 if(/^(GM)?(BUICK|뷰익)$/.test(k.replace(/[\s_-]/g,''))||/뷰익|BUICK/.test(m)||/뷰익|BUICK/.test(c)||
  ((/^GM|한국지엠|지엠코리아|GENERALMOTORS/.test(c)||k==='GM')&&/(ELECTRA|엘렉트라|일렉트라|엘레트라)[\s_-]*E[\s_-]*7([^A-Z0-9]|$)/.test(m)))return 'GM 뷰익';
 if(/메르세데스벤츠코리아|MERCEDESBENZKOREA|^MBK/.test(c))return 'MBK';
 if(/삼성SDS|SAMSUNGSDS/.test(c))return 'TESLA';
 if(/KG모빌리티|케이지모빌리티|쌍용|^KGM/.test(c))return 'KGM';
 if(/한국지엠|지엠코리아|GENERALMOTORS|^GM([^A-Z]|S$|KOREA|$)/.test(c))return 'GM';
 if(['지커','ZEEKR'].includes(k)||/지커|ZEEKR/.test(m+c)||(/^7\s?X$/.test(m)&&/PH선광|피에이치선광/.test(c)))return 'ZEEKR';
 if(/지에스글로벌|GS글로벌|GSGLOBAL/.test(c)){
  if(/VOLVO|볼보|\b(XC|EX|EC|S|V)\s?(30|40|60|90)\b/.test(m))return 'VOLVO';
  if(/POLE?STAR|폴스타/.test(m))return 'POLSTAR';
  if(/\bBYD\b|비와이디|비야디|ATTO|아토|DOLPHIN|돌핀|SEAL|씰|실라이언/.test(m))return 'BYD';
  return k||'기타';
 }
 return ({'테슬라':'TESLA','벤츠':'MBK','쉐보레':'GM','볼보':'VOLVO','폴스타':'POLSTAR'})[k]||k||'기타';
}
export function boardQueryBrand(q){
 return /^(?:GM)?(?:뷰익|BUICK)$/i.test(String(q||'').replace(/[\s_-]/g,''))?'GM 뷰익':'';
}
