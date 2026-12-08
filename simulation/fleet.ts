import type { Fleet, Mission, Platform, RunConfig, TaskId } from './types';

export const fleetLimit = 6;
export const launchOffsets = [[0, 0], [13, 0], [-13, 0], [0, 13], [13, 13], [-13, 13]] as const;
export const fleetPresets: Record<TaskId, Fleet> = {
  airmail: { uav: 4, usv: 0 }, freight: { uav: 0, usv: 3 },
  survey: { uav: 3, usv: 2 }, debris: { uav: 2, usv: 3 },
  sample: { uav: 0, usv: 3 }, ecology: { uav: 4, usv: 0 },
  inspect: { uav: 2, usv: 2 }, flow: { uav: 0, usv: 2 },
  energy: { uav: 0, usv: 2 }, recovery: { uav: 3, usv: 2 },
};

export const deviceId = (platform: Platform, index = 0) => `${platform.toUpperCase()}-${String(index + 1).padStart(2, '0')}`;
export const taskUsesCargo = (task: TaskId) => task === 'airmail' || task === 'freight';

export function fleetOf(config: RunConfig): Fleet {
  return config.fleet ?? { uav: config.mission.platform === 'usv' ? 0 : 1, usv: config.mission.platform === 'uav' ? 0 : 1 };
}

const digits: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const numeral = '(\\d+|[零一二两三四五六七八九十]+)';
const naturalNumber = (value: string) => /^\d+$/.test(value) ? Number(value) : digits[value] ?? 10;

export function explicitFleet(instruction: string) {
  const phrase = instruction.normalize('NFKC').toLowerCase();
  const read = (unit: string) => {
    const match = phrase.match(new RegExp(numeral + '\\s*(?:' + unit + ')'));
    return match ? naturalNumber(match[1]) : undefined;
  };
  return { uav: read('架\\s*(?:无人机|飞机)|(?:drones?|uavs?)\\b'), usv: read('(?:艘|条)\\s*(?:无人艇|无人船|艇)|(?:boats?|usvs?)\\b') };
}

export function explicitCargoCount(instruction: string) {
  const match = instruction.normalize('NFKC').toLowerCase().match(new RegExp(numeral + '\\s*(?:箱|件|个包裹|packages?\\b|crates?\\b)'));
  return match ? naturalNumber(match[1]) : undefined;
}

export function explicitTargetCount(instruction: string) {
  const phrase = instruction.normalize('NFKC').toLowerCase();
  const match = phrase.match(new RegExp('目标数\\s*' + numeral + '|' + numeral + '\\s*(?:个(?:目标|点|站)?|处|项|次横断|targets?\\b|stations?\\b)'));
  return match ? naturalNumber(match[1] ?? match[2]) : undefined;
}

export function configuredFleet(mission: Mission, instruction: string): Fleet {
  const preset = fleetPresets[mission.task];
  const explicit = explicitFleet(instruction);
  if (Object.values(explicit).some(count => count !== undefined && (count < 1 || count > fleetLimit))) throw new Error('每种设备可派出 1–6 台');
  return {
    uav: mission.platform === 'usv' ? 0 : explicit.uav ?? (preset.uav || 2),
    usv: mission.platform === 'uav' ? 0 : explicit.usv ?? (preset.usv || 2),
  };
}
