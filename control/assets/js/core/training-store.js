import {trainingDefault}from './training-default.js';
import * as db from './db.js';
import {canOpenPage,operationsRole} from './workspace-access.js';
import {workspaceRpc,workspaceProfile,supabaseMode} from './supabase-session.js';
import {todayStr} from './utils.js';
import {normalizeTraining,TRAINING_PREFIX,latestTrainings,applyTrainingToPlan} from './training-model.js';
const operational=()=>supabaseMode()&&operationsRole(workspaceProfile()?.role);
const trainingRpc=p=>workspaceRpc('mm_dispatch_field',{p:{store:'safety-training',...p}});
export const canManageTraining=()=>!supabaseMode()||canOpenPage(workspaceProfile()?.role,'safety-training');
export async function trainingRecords(){if(!canManageTraining())throw Error('교육 자료 권한을 확인하세요.');if(operational())return trainingRpc({op:'get'});return (await db.getAll('meta',db.metaFamilyRange(TRAINING_PREFIX))).map(x=>x.value);}
export async function saveTraining(input,drivers,{id=crypto.randomUUID(),expectedId=''}={}){
 if(!canManageTraining())throw Error('교육 등록 권한을 확인하세요.');const clean=normalizeTraining(input,{today:todayStr(),driverIds:drivers.map(d=>d.id)}),all=await trainingRecords(),previous=expectedId?all.find(r=>r.id===expectedId):null;
 if(expectedId&&!previous)throw Error('이전 교육 기록을 다시 조회하세요.');
 if(operational())return trainingRpc({op:'save',id,previous:expectedId,doc:clean});
 const row={...clean,id,rootId:previous?.rootId||id,previousId:expectedId,version:(previous?.version||0)+1,createdAt:new Date().toISOString(),createdBy:workspaceProfile()?.name||clean.verifiedBy||'관리자'};
 const database=await db.openDb();await new Promise((resolve,reject)=>{let failure;const tx=database.transaction('meta','readwrite'),s=tx.objectStore('meta');s.getAll(db.metaFamilyRange(TRAINING_PREFIX)).onsuccess=e=>{try{const records=e.target.result.map(x=>x.value),old=latestTrainings(records).find(r=>r.rootId===row.rootId||r.id===row.rootId);if((old?.id||'')!==expectedId)throw Error('다른 화면에서 교육 기록이 변경됐습니다. 다시 조회하세요.');s.add({key:TRAINING_PREFIX+id,value:row});}catch(err){failure=err;tx.abort();}};tx.oncomplete=resolve;tx.onabort=()=>reject(failure||tx.error);tx.onerror=()=>reject(failure||tx.error);});return row;
}
export async function linkedTrainingCells(cells,driverId){const id=cells.TRAINING_ID||(await trainingDefault()).trainingId;if(!id)return cells;if(!canManageTraining())throw Error('교육 자료는 관리자 계정에서 관리합니다.');const record=operational()?(await trainingRecords()).find(r=>r.id===id):(await db.get('meta',TRAINING_PREFIX+id))?.value;if(!record)throw Error('연결한 교육 기록을 확인하세요.');return applyTrainingToPlan(cells,record,driverId);}
