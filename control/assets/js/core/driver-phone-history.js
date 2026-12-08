export function phoneChangeFields(previous,row){
 const digits=v=>String(v||'').replace(/\D/g,'');
 const old=digits(previous?.phone),next=digits(row.phone);
 if(!previous||old===next)return [];
 const tail=v=>v?'끝 '+v.slice(-4):'미등록';
 return [['휴대폰 번호',tail(old),tail(next)+(old.slice(-4)===next.slice(-4)?' (번호 변경)':'')]];
}
