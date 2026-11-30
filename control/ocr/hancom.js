// Keep the receipt in this form so checking a slow job never uploads the photo again.
export function hancomJob(call) {
  let ticket;
  return {
    reset(){ticket=null;},
    async read(makeUpload, progress, signal) {
      const send=async body=>{
        if(signal.aborted)throw Error('인식을 취소했습니다.');
        const result=await call({...body,provider:'hancom'});
        if(!result.ok)throw Error(result.error||'한컴 요청에 실패했습니다.');
        return result;
      };
      if(!ticket){
        if(!(await send({action:'status'})).enabled)throw Error('한컴 OCR API 키 등록 대기 중입니다. PaddleOCR 또는 OCR.space를 선택하세요.');
        const result=await send(await makeUpload());
        if(!result.ticket)throw Error('한컴 접수번호를 확인하지 못했습니다.');
        ticket=result.ticket;
      }
      const receipt=ticket;
      for(let i=0;i<15;i++){
        progress('한컴에서 처리 중 · 접수번호 '+receipt.id+' · '+(i+1)+'회 확인');
        await new Promise(resolve=>setTimeout(resolve,2000));
        const result=await send({action:'poll',ticket:receipt});
        if(result.state==='done'){ticket=null;return result;}
      }
      throw Error('한컴에서 처리 중입니다. 같은 사진에서 다시 읽기를 누르면 접수한 결과를 이어서 확인합니다.');
    }
  };
}
