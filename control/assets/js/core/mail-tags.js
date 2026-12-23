const kinds={cancel:'취소',delay:'연기',block:'출고보류',schedule:'일정변경',place:'도착지·담당변경',change:'배차수정',review:'내용확인',restore:'재개확인',call:'사전연락',return:'회송',info:'운송참고'};
const hints={urgentAdd:'긴급추가',urgent:'긴급확인',add:'추가요청'};
export function mailTag(x){
 if(x.trip)return String(x.summary);
 const s=String(x.summary||'').replace(/\s/g,'');
 if(x.op==='release'||/관리자보류해제/.test(s)&&x.auto)return '#보류해제';
 if(x.op==='unshare')return '#공유종료';
 if(x.op==='normal')return '#정상판단';
 if(x.op==='review')return '#추가확인';
 if(Object.hasOwn(kinds,x.kind))return '#'+(['info','change'].includes(x.kind)&&Object.hasOwn(hints,x.hint)?hints[x.hint]:kinds[x.kind]);
 if(/취소(아님|철회|불가|없|해제|번복|요청없|요청철회|요청아님|하지않)|보류해제|변경없|재개안내|정상진행/.test(s))return '#재확인';
 if(/대상·내용확인필요|여부|문의|예시|하지않|아닙|미확정|검토중|취소가능|취소예정|취소하지|취소금지|취소요청이아|취소요청이없/.test(s))return '#내용확인';
 if(/운송취소|배차취소|탁송취소|^취소$|#취소/.test(s))return '#취소';
 if(/연기·이월|일정연기|운송연기|#연기/.test(s))return '#연기';
 if(/출고차단|운송보류/.test(s)||x.held)return '#출고보류';
 if(/긴급(배차|운송)?추가|추가긴급/.test(s))return '#긴급추가';
 if(/일정변경|시간변경/.test(s))return '#일정변경';
 if(/도착지변경|배송지변경|주소변경/.test(s))return '#도착지변경';
 if(/사전연락|통화필수/.test(s))return '#사전연락';
 if(/배차수정|배차변경|재배차|변경사항확인/.test(s))return '#배차수정';
 if(/회송안내/.test(s))return '#회송';
 return '#운송참고';
}
export const mailTags=items=>[...new Set(items.map(mailTag))];
