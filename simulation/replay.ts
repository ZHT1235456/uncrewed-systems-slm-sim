import { deviceId } from './fleet';
import type { Cargo, Experiment, Snapshot, Vehicle } from './types';

export function replayFrame(result: Experiment, t: number, baseline: Snapshot): Snapshot {
  const metrics = { ...result.metrics };
  const logs = result.logs.filter(log => log.t <= t);
  const observations = (result.observations ?? []).filter(row => row.t <= t);
  const recorded = new Map<string, Experiment['readings']>();
  for (const item of result.readings) if (item.t <= t + .001) {
    const id = item.vehicleId ?? deviceId(item.platform);
    const track = recorded.get(id) ?? [];
    track.push(item);
    recorded.set(id, track);
  }
  const vehicles: Vehicle[] = [];
  for (const [id, records] of recorded) {
    const last = records.at(-1), previous = records.at(-2);
    if (!last) continue;
    const init = baseline.vehicles.find(vehicle => vehicle.id === id);
    const yaw = previous && Math.hypot(last.x - previous.x, last.z - previous.z) > .001 ?
      Math.atan2(last.x - previous.x, last.z - previous.z) : init?.yaw ?? 0;
    vehicles.push({ id, platform: last.platform, x: last.x, z: last.z, y: last.height, yaw, pitch: 0, roll: 0, vx: 0, vz: 0, vy: 0, surge: 0, sway: 0, yawRate: 0,
      speed: last.speed, linked: last.linked, battery: last.battery, control: last.control, error: last.error, energyWh: last.energyWh,
      spraying: last.spraying,
      phase: last.phase ?? (last.linked ? 'transit' : 'hold'), distance: 0, completed: 0, total: init?.total ?? 0,
      path: result.engineVersion ? init?.path ?? [] : [], trail: records.map(({ x, z }) => ({ x, z })) });
  }

  const frames = result.floatingFrames ?? [];
  const prevIndex = frames.findLastIndex(frame => frame.t <= t);
  const from = frames[prevIndex], to = frames[prevIndex + 1];
  const ratio = from && to ? (t - from.t) / (to.t - from.t) : 0;
  const floating = (from?.objects ?? []).map(item => {
    const next = to?.objects.find(other => other.id === item.id) ?? item;
    const latest = observations.findLast(row => row.target === item.id && (row.kind === 'detection' || row.kind === 'verification'));
    return { ...item, x: item.x + (next.x - item.x) * ratio, z: item.z + (next.z - item.z) * ratio,
      yaw: item.yaw + (next.yaw - item.yaw) * ratio,
      status: latest?.kind === 'verification' ? 'verified' as const : latest?.kind === 'detection' ? 'located' as const : item.status };
  });
  const cargo: Cargo[] = (result.landCargo ?? baseline.cargo).map(item => {
    if (result.landCargo) {
      if (observations.some(row => row.target === item.id)) return { ...item, status: 'delivered', carrier: null };
      const carrier = result.landPlan?.jobs.find(job => job.id === item.id)?.vehicleId;
      return carrier && item.loadedAt !== undefined && item.loadedAt <= t ? { ...item, status: 'loaded', carrier } :
        { ...item, status: 'waiting', carrier: null };
    }
    if (result.landPlan) {
      if (observations.some(row => row.target === item.id && row.kind === 'land-delivery')) return { ...item, status: 'delivered' };
      const carrier = result.landPlan.jobs.find(job => job.id === item.id)?.vehicleId;
      return carrier && recorded.get(carrier)?.some(row => row.speed > .1) ? { ...item, status: 'loaded', carrier } : item;
    }
    const latest = observations.findLast(row => row.target === item.id && (row.kind === 'pickup' || row.kind === 'delivery'));
    return latest ? { ...item, status: latest.kind === 'delivery' ? 'delivered' : 'loaded',
      carrier: latest.kind === 'pickup' ? latest.vehicleId ?? deviceId(latest.platform) : null } : item;
  });
  const debris = result.config.mission.task === 'debris' && result.floatingFrames;
  if (t < result.time) metrics.completed = result.landPlan ? observations.length :
    debris ? observations.filter(row => row.kind === (result.config.mission.platform === 'uav' ? 'detection' : 'verification')).length :
    logs.filter(log => log.text.includes('完成目标')).length;
  return { ...baseline, vehicles, logs, metrics, observations, floating, cargo, lines: result.engineVersion ? baseline.lines : [], goals: result.engineVersion ? baseline.goals : [],
    time: t, step: Math.round(t * 20), status: t >= result.time ? result.state : 'paused', landPlan: result.landPlan ?? baseline.landPlan,
    ecology: result.ecologyFrames?.findLast(frame => frame.t <= t) ?? baseline.ecology };
}
