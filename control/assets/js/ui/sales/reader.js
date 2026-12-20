// Read sequential physical BIFF8 records, including rows past the XLS row index wrap.
export function readNT(buffer,X,accept){
 const file=X.CFB.read(new Uint8Array(buffer),{type:'array'}),stream=X.CFB.find(file,'Workbook');
 if(!stream||stream.content.length>125000000)throw Error('원본 NTMS 운송통계 XLS 파일을 선택하세요.');
 const b=new Uint8Array(stream.content),v=new DataView(b.buffer),u=i=>v.getUint16(i,true);
 let sheet=false,rows=0,cells=0,row=null,strings,done=false,tabs=0;
 const error=()=>{throw Error('행 순서나 열 구성이 다릅니다. 원본을 다시 확인하세요. ('+rows+'행)')};
 function flush(){
  if(!row)return;
  if(cells!==41)error();
  if(rows===1){
    const headers=['NO','하차일자','거래처명','내부거래처','모델','차대번호','상차지명','하차지명','댓수','금액','부가세','합계','운전자명','차량번호','정산여부','마감여부','매출일자','입금액','상차담당자','상차연락처','하차담당자','하차연락처','등록일자','배차일자','상차일자','상차시간','하차시간','운송구분','거래처','운전자','차량명','상차지','하차지','PDI구분','부가세구분','청구방법','거래명세서번호','비고','등록구분','진행구분','사업자 등록번호'];
    if(headers.some((h,i)=>row[i]!==h))error();
  }else{
    if(row[0]!=='계'&&Number(row[0])!==rows-1)error();
    accept(row,rows);
  }
  row=null;
 }
 for(let o=0;o+4<=b.length;){
  const id=u(o),n=u(o+2),i=o+4;o=i+n;
  if(o>b.length)error();
  if(id===0x85)tabs++;
  if(id===0x809){sheet=u(i+2)===16;if(sheet&&done)error()}
  if(!sheet)continue;
  if(id===0x208)continue;
  if(id===0xa){flush();done=true;sheet=false}
  else if(id===0x201||id===0x203||id===0xfd){
   if(!row||cells===41){flush();cells=0;row=[];if(++rows>250001)error()}
   if(u(i)!==((rows-1)%65536)||u(i+2)>=41||row[u(i+2)]!==undefined||n!==(id===0xfd?10:id===0x203?14:6))error();
   if(!strings){
    let end=o,sz=0;
    while(end+4<=b.length&&u(end)!==0x208&&++sz<=50)end+=4+u(end+2);
    const head=b.slice(0,end+4);head.set([10,0,0,0],end);
    strings=X.read(head,{type:'array',sheetRows:1,dense:true,cellHTML:false}).Strings;
   }
   let val=id===0x201?'':id===0x203?v.getFloat64(i+6,true):strings[v.getUint32(i+6,true)]?.t;
   if(val==null)error();
   row[u(i+2)]=typeof val==='string'?val.trim():val;cells++;
  }else if(id===6||row&&cells!==41)error();
 }
 if(tabs!==1||!done||rows<2)error();
 return rows-1;
}
