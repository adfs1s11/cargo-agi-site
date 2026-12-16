import {state} from '../core/data.js';
import {reviewReport} from '../core/driver-review.js';
import {readServerPeriod,readScorePeriod} from '../core/supabase-cloud.js';
import {supabaseMode,workspaceProfile} from '../core/supabase-session.js';
import {retryWorkspaceRead} from '../core/workspace-read-recovery.js';
import {nf} from '../core/utils.js';

// A period read must never replace the editable workspace or advance its revision.
export async function driverWindow(period,signal,notify){
  const calculate=(data,source=null)=>{
    signal.throwIfAborted();
    const dispatch=data.dispatch.filter(r=>!r.archivedAt&&!r.duplicateOf&&r.date>=period.from&&r.date<=period.to);
    const report=reviewReport({...data,dispatch,transportHistory:[]},period);
    return {report,drivers:data.drivers,source};
  };
  if(!supabaseMode())return calculate(state);
  const progress=({loaded})=>notify('선택 기간 배차 '+nf(loaded)+'건 확인 중…');
  const {reportMasters}=await import('./board-period-report.js');
  return retryWorkspaceRead(async()=>{
    signal.throwIfAborted();
    const source=['admin','dispatch'].includes(workspaceProfile()?.role)
      ? await readScorePeriod(period,{signal,progress})
      : await readServerPeriod(period.from,period.to,progress,['dispatch'],2000,signal);
    signal.throwIfAborted();
    const {drivers,assignments}=await reportMasters(source,signal);
    return calculate({...state,drivers,assignments,dispatch:source.records.dispatch},
      {revision:source.revision,baseImportId:source.baseImportId});
  },reason=>notify(reason+' · 최신 자료로 다시 조회합니다.'));
}
export function sameDriverSource(a,b){
  return a&&b ? a.revision===b.revision&&a.baseImportId===b.baseImportId : !a&&!b;
}
