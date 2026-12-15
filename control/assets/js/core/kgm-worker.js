// Large KGM workbooks are parsed off the UI thread. No workbook bytes are uploaded.
importScripts('../../../vendor/xlsx.full.min.js');
let bytes=null;
onmessage=({data})=>{try{if(data.action==='open'){bytes=data.bytes;const book=XLSX.read(bytes,{type:'array',bookSheets:true});postMessage({id:data.id,sheets:book.SheetNames});return;}if(!bytes)throw Error('파일을 다시 선택하세요.');const book=XLSX.read(bytes,{type:'array',sheets:[data.sheet],cellDates:false,cellStyles:true,cellNF:false,cellText:true,sheetRows:20001});const ws=book.Sheets[data.sheet];if(!ws)throw Error('선택한 시트를 읽지 못했습니다.');const range=XLSX.utils.decode_range(ws['!ref']||'A1');if(range.e.r>=20000)throw Error('한 시트는 20,000행 이하로 나눠 주세요.');range.s={r:0,c:0};range.e.c=Math.min(range.e.c,26);const hiddenRows=[],matrix=Array.from({length:range.e.r+1},(_,r)=>{
 if(ws['!rows']?.[r]?.hidden)hiddenRows.push(r+1);
 return Array.from({length:range.e.c+1},(_,c)=>{
  const cell=ws[XLSX.utils.encode_cell({r,c})];
  if(!cell||cell.t==='z')return '';
  if(cell.t==='e')return cell.w||'#VALUE!';
  if(cell.t==='n'&&/^0[0-9-]+$/.test(cell.w||''))return cell.w;
  return cell.v??'';
 });
});
postMessage({id:data.id,matrix,hiddenRows});}catch(e){postMessage({id:data.id,error:e.message||'엑셀 읽기 실패'});}};
