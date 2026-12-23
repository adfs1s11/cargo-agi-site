// Legacy desktop clients must not use the retired write API.
const retired=async()=>{throw Error('구형 연동 종료 · 새로고침하고 읽기 전용 시트 연결을 이용하세요.');};
export {retired as ping,retired as pushAll,retired as pullAll};
