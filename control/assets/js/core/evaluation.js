import {directoryDrivers,primaryDriverId} from './driver-directory.js';
import {validDriverName} from './driver-master.js';
import {summarizePerformance} from './transport-performance.js';
import {evaluationWeights,usageInPeriod,incidentEstimate,confirmedPenalty} from './system-use.js';
/* 운전자 평가 엔진 — M&M 5개 부문 100점 − 확정 사고 감점 */
import { state } from './data.js';
import { norm, num, str, clamp, round, gradeOf, unique, addDays, todayStr, parseYmd, diffDays } from './utils.js';

export const METRIC_LABELS = {
  volume: '운송량',
  continuity: '근무 지속성',
  destVariety: '도착지 다양성',
  customerVariety: '거래처 다양성',
  systemUse: '시스템 활용',
};

export {GRADE_RANGES} from './utils.js';

export function periodRange(preset = '6m', custom = null) {
  const dates = state.dispatch.map((r) => r.date).filter(Boolean).sort();
  const latest = dates[dates.length - 1] || todayStr();
  const end = latest;
  if (preset === 'custom' && custom?.from) return { from: custom.from, to: custom.to || end, end };
  if (preset === 'month') {
    const d = parseYmd(latest);
    return { from: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`, to: end };
  }
  if (preset === '3m') return { from: addDays(end, -89), to: end };
  if (preset === '6m') return { from: addDays(end, -181), to: end };
  if (preset === 'all') return { from: dates[0] || addDays(end, -181), to: end };
  return { from: addDays(end, -181), to: end };
}

const counted = (r) => !['cancelled', 'notshipped', 'support'].includes(r.status);
const canonicalName = (name) => {
  const n = norm(name);
  if (!n) return '';
  const master = state.drivers.find((d) => norm(d.name) === n || (d.aliases || []).some((a) => norm(a) === n));
  return master ? master.name : str(name);
};

export function evaluate({ from, to, includeHistory=false, data=state, performanceSummary } = {}) {
  const fromDate = from || addDays(todayStr(), -181);
  const toDate = to || todayStr();
  const spanDays = Math.max(1, diffDays(fromDate, toDate) + 1);
  const cfg = data.settings.eval;
  const weights=evaluationWeights(cfg.weights);
  const factor = cfg.prorate ? Math.max(0.05, spanDays / (cfg.periodDays || 182)) : 1;
  const std = {
    volume: (cfg.standards.volume || 498) * factor,
    days: (cfg.standards.days || 84) * factor,
    destRatio: cfg.standards.destRatio || 0.344,
    customers: cfg.standards.customers || 3,
  };

  const performance=performanceSummary??summarizePerformance(data,{from:fromDate,to:toDate,includeHistory});
  const historyPerformance=includeHistory||!data.transportHistory?.length?performance:summarizePerformance(data,{from:fromDate,to:toDate,includeHistory:true});
  const rows=performance.rows;
  const driverMap = new Map();
  const resolve=performance.resolve;
  const fresh=owner=>({name:owner.name,driverKey:owner.key,master:owner.master,count:0,workdays:new Set(),destinations:new Set(),customers:new Set(),brands:new Set(),rows:[],cancelled:0,support:0,turns:0,firstDate:'',lastDate:'',byDate:new Map()});
  for(const r of rows){
    const owner=resolve(r);if(!owner.key||!validDriverName(owner.name))continue;
    if(!driverMap.has(owner.key))driverMap.set(owner.key,fresh(owner));const d=driverMap.get(owner.key);d.rows.push(r);
    if(r.status==='cancelled'){d.cancelled++;continue;}if(r.status==='support'){d.support++;continue;}if(!counted(r))continue;
    const cnt=Number(r.count);if(!Number.isInteger(cnt)||cnt<1)continue;
    d.count+=cnt;d.workdays.add(r.date);d.byDate.set(r.date,(d.byDate.get(r.date)||0)+cnt);
    if(r.destination)d.destinations.add(norm(r.destination));if(r.customer)d.customers.add(norm(r.customer));if(r.brand)d.brands.add(norm(r.brand));
    if(!d.firstDate||r.date<d.firstDate)d.firstDate=r.date;if(!d.lastDate||r.date>d.lastDate)d.lastDate=r.date;
  }
  for(const master of directoryDrivers(data.drivers))if(validDriverName(master.name)&&!driverMap.has(master.id))driverMap.set(master.id,fresh({key:master.id,name:master.name,master}));
  const incidents = data.incidents.filter((i) => i.date >= fromDate && i.date <= toDate);
  const incidentByDriver = new Map();
  for (const i of incidents) {
    if((i.status==='history'||i.type==='원인 불명 데미지')&&!i.driverId)continue;
    const name=i.driverId?primaryDriverId(i.driverId):resolve({driver:i.driverName,vehicleNo:i.vehicleNo,date:i.date}).key;
    if (!name) continue;
    if (!incidentByDriver.has(name)) incidentByDriver.set(name, []);
    incidentByDriver.get(name).push(i);
  }

  const results = [...driverMap.values()].map((d) => {
    const days = d.workdays.size;
    const avgPerDay = days ? d.count / days : 0;
    const destRatio = d.count ? d.destinations.size / d.count : 0;
    // Continuity is 60% attendance plus the highest applicable service bonus.
    // Scale both the attendance target and the bonus thresholds for short periods.
    const tier = [100,80,60].find(n => days >= Math.ceil(n * factor));
    const bonus = tier ? (cfg.bonus?.['d'+tier] ?? ({60:4,80:6,100:8})[tier]) : 0;
    const attendance = clamp(days / Math.max(1, std.days), 0, 1);
    const usage = usageInPeriod(d.master?.systemUseDays, fromDate, toDate);
    const points = (key, ratio) => round(weights[key] * clamp(ratio, 0, 1), 1);
    const subscores = {
      volume: points('volume', d.count / Math.max(1, std.volume)),
      continuity: points('continuity', (12 * attendance + bonus) / 20),
      destVariety: points('destVariety', Math.sqrt(destRatio / Math.max(0.01, std.destRatio))),
      customerVariety: points('customerVariety', d.customers.size / Math.max(1, std.customers)),
      systemUse: usage.checked ? points('systemUse', usage.used / usage.checked) : null,
    };

    const inc = incidentByDriver.get(d.driverKey) || [];
    const preview=incidentEstimate(inc,cfg.penalties.incident);
    const incidentPenalty=confirmedPenalty(inc,cfg.penalties.incident);
    const penalty = incidentPenalty;
    const available=Object.keys(subscores).reduce((sum,k)=>sum+(subscores[k]===null?0:weights[k]),0);
    const earned=Object.values(subscores).reduce((sum,v)=>sum+(v??0),0);
    const baseScore = round(earned * 100 / available, 1);
    const total = round(clamp(baseScore - penalty, 0, 100), 1);
    const grade = gradeOf(total);
    return {
      name: d.name,driverKey:d.driverKey,performance:performance.byDriver.get(d.driverKey)||null,historyPerformance:historyPerformance.byDriver.get(d.driverKey)||null,
      driverId: d.master?.id || '',
      phone: d.master?.phone || '',
      vehicleNo: d.master?.vehicleNo || d.rows.find((r) => r.vehicleNo)?.vehicleNo || '',
      type: d.master?.type || '미등록',
      active: !d.master || d.master.status === 'active',
      count: d.count,
      days,
      avgPerDay: round(avgPerDay, 2),
      destinations: d.destinations.size,
      customers: d.customers.size,
      brands: d.brands.size,
      destRatio: round(destRatio, 3),
      turns: performance.byDriver.get(d.driverKey)?.tripCount||0,
      cancelled: d.cancelled,
      support: d.support,
      incidents: inc.length,
      incidentCost: inc.reduce((s, i) => s + num(i.cost), 0),
      usage,incidentPenalty:round(incidentPenalty,1),incidentEstimate:round(preview,1),
      baseScore, available,
      penalty: round(penalty, 1),
      subscores, total,
      grade,
      firstDate: d.firstDate,
      lastDate: d.lastDate,
      recent: d.rows.slice(-8).reverse(),
      incidentList: inc,
    };
  }).sort((a, b) => b.total - a.total || b.count - a.count);

  const distribution = { S: 0, A: 0, B: 0, C: 0, D: 0, F: 0 };
  results.filter(r=>r.count>0||r.usage.checked>0).forEach((r) => distribution[r.grade]++);
  const active = results.filter((r) => r.count > 0||r.usage.checked>0);
  return {
    from: fromDate, to: toDate, spanDays, factor,
    standards: std,weights,includeHistory,performance,historyPerformance,
    results,
    summary: {
      drivers: results.length,
      activeDrivers: active.length,
      avgScore: round(active.reduce((s, r) => s + r.total, 0) / Math.max(1, active.length), 1),
      totalVolume: active.reduce((s, r) => s + r.count, 0),
      distribution,
      incidents: incidents.length,
      incidentCost: incidents.reduce((s, i) => s + num(i.cost), 0),
    },
  };
}

export function evaluationForDriver(name, range) {
  const ev = evaluate(range);
  return ev.results.find((r) => norm(r.name) === norm(name)) || null;
}

export function gradeCache(range) {
  const ev = evaluate(range);
  const map = new Map();
  for (const r of ev.results) map.set(norm(r.name), r);
  return map;
}
