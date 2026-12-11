export function readFailureReason(error) {
  if (error?.code === 'PGRST003') return '자료 서버 연결 대기 중';
  if (error?.code === 'read_timeout') return '서버 응답 시간 초과';
  if (error?.code === '57014' && /statement timeout/i.test(error.message)) return '서버 조회 시간 초과';
  if (error?.status >= 500 && error.status < 600) return '자료 서버가 혼잡합니다';
  if (error?.code === '40001' || error?.code === 'PT409') return '조회 중 원장 변경';
  if (!error?.status && /자료 서버에 연결하지 못했습니다/.test(error?.message||'')) return '자료 서버 연결 지연';
  if(error?.retryable===true)return '자료 조회 일시 지연';
  return '';
}

// Each attempt starts a fresh read. Never pass a save or a cache installation here.
export async function retryWorkspaceRead(read, onRetry, wait = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read(attempt);
    } catch (error) {
      const reason = readFailureReason(error);
      if (!reason || error?.pageRetriesExhausted || attempt >= 2) throw error;
      onRetry(reason, attempt + 1);
      await wait(readRetryDelay(error, attempt));
    }
  }
}
export function readRetryDelay(error, attempt) {
  const overloaded = error?.code === 'PGRST003' || [503,504].includes(error?.status);
  return (overloaded ? [3000,8000][Math.min(1,attempt)] : 600 * 2 ** attempt) + Math.random() * 500;
}

export async function retryDashboardRead(read, current) {
  try { return await read(); }
  catch (error) {
    if (!readFailureReason(error) || error.pageRetriesExhausted || [400,401,403,409].includes(error.status) || ['40001','PT409','42501'].includes(error.code)) throw error;
    await new Promise(resolve => setTimeout(resolve, Math.max(1500,readRetryDelay(error,0))));
    if (!current()) throw error;
    return read();
  }
}

export function requireSameRevision(start, end) {
  if (start !== end) {
    const error = new Error('조회 중 원장이 갱신됐습니다.');
    error.code = '40001';
    throw error;
  }
}
