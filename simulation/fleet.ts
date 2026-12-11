import schema from '../configs/tasks.json';
import type { Fleet, Mission, MissionPlatform, Platform, RunConfig, TaskId } from './types';

export const fleetLimit = 6;
export const launchOffsets = [[0, 0], [13, 0], [-13, 0], [0, 13], [13, 13], [-13, 13]] as const;
export const platformIds: Platform[] = ['uav', 'usv', 'ugv', 'dog'];
const members = schema.platformMembers as Record<MissionPlatform, Platform[]>;
export const platformsOf = (group: MissionPlatform): Platform[] => members[group] ?? [];
export function groupFor(devices: Platform[]): MissionPlatform | undefined {
  return (schema.platforms as MissionPlatform[]).find(group => {
    const options = members[group];
    return options.length === devices.length && options.every(platform => devices.includes(platform));
  });
}

export function mentionedPlatforms(text: string): Platform[] {
  return platformIds.filter(platform => ({
    uav: /无人机|\bdrones?\b|\buavs?\b/u,
    usv: /无人艇|无人船|\bboats?\b|\busvs?\b/u,
    ugv: /无人车|农机|拖拉机|播种机|\brovers?\b|\bugvs?\b|\btractors?\b/u,
    dog: /机器狗|四足|\brobot dogs?\b|\bquadrupeds?\b/u,
  })[platform].test(text));
}
export const fleetPresets: Record<TaskId, Fleet> = {
  airmail: { uav: 4, usv: 0 }, freight: { uav: 0, usv: 3 },
  survey: { uav: 3, usv: 2 }, debris: { uav: 2, usv: 3 },
  sample: { uav: 0, usv: 3 }, ecology: { uav: 4, usv: 0 },
  inspect: { uav: 2, usv: 2 }, flow: { uav: 0, usv: 2 },
  energy: { uav: 0, usv: 2 }, recovery: { uav: 3, usv: 2 },
  farm: { uav: 3, usv: 0, ugv: 3 }, mountain: { uav: 2, usv: 0, dog: 3 },
  windfarm: { uav: 2, usv: 0, ugv: 2, dog: 2 },
  pasture: { uav: 2, usv: 0, ugv: 2, dog: 3 },
  orchard: { uav: 2, usv: 0, ugv: 2 },
  grazing: { uav: 2, usv: 0, ugv: 2, dog: 3 },
  woodland: { uav: 2, usv: 0, dog: 3 },
  ricefish: { uav: 2, usv: 0, ugv: 2 },
  mulberry: { uav: 2, usv: 0, ugv: 2 },
};

export const deviceId = (platform: Platform, index = 0) => `${platform.toUpperCase()}-${String(index + 1).padStart(2, '0')}`;
export const taskUsesCargo = (task: TaskId) => task === 'airmail' || task === 'freight';

export function fleetOf(config: RunConfig): Fleet {
  return config.fleet ?? makeFleet(platformsOf(config.mission.platform), () => 1);
}

export function fleetEntries(fleet: Fleet) {
  return platformIds.flatMap(platform => {
    const count = fleet[platform] ?? 0;
    return count ? [{ platform, count }] : [];
  });
}

function makeFleet(platforms: Platform[], count: (platform: Platform) => number): Fleet {
  const fleet: Fleet = { uav: 0, usv: 0 };
  for (const platform of platforms) fleet[platform] = count(platform);
  return fleet;
}

const digits: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const numberToken = String.raw`[+\-−正负]?\s*(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:e[+\-]?\d+)?|\.\d+|[零〇一二两三四五六七八九十百千万半]+(?:点[零〇一二两三四五六七八九]+)?)`;
const quantity = String.raw`(?<![\d.])(${numberToken}(?:\s*(?:[-–—~至到]|或)\s*${numberToken})?)`;
const quantityPattern = (units: string) => new RegExp(`${quantity}\\s*(?:${units})`, 'gu');
const fleetQuantities: Record<Platform, RegExp> = {
  uav: quantityPattern(String.raw`(?:架|台|个)\s*(?:植保无人机|植保机|吊运无人机|无人机|飞机)|(?:drones?|uavs?)\b`),
  usv: quantityPattern(String.raw`(?:艘|条|台|个)\s*(?:无人艇|无人船|艇)|(?:boats?|usvs?)\b`),
  ugv: quantityPattern(String.raw`(?:辆|台|个)\s*(?:无人车|播种机|无人农机|农机|无人拖拉机|拖拉机)|(?:rovers?|ugvs?|tractors?)\b`),
  dog: quantityPattern(String.raw`(?:只|条|台|个)\s*(?:机器狗|四足机器人)|(?:robot dogs?|quadrupeds?)\b`),
};
const cargoQuantities = quantityPattern(String.raw`箱|件|个包裹|个邮包|packages?\b|crates?\b`);
const targetQuantities = quantityPattern(String.raw`个(?:目标|点|站|作业(?:点|目标)|采样点|观测点|交付点|泊位|风机|漂浮物|岛(?:屿)?|工位|取样点|任务|(?=\s*(?:[,，、。;；!！?？]|$)))|处|块|片|排|口鱼塘|台风机|栏|座牧栏|项|次横断|targets?\b|stations?\b`);
const labeledTargetQuantity = new RegExp(String.raw`目标(?:数(?:量)?)[\s:=为]*${quantity}`, 'gu');

function readQuantities(phrase: string, pattern: RegExp): number[] {
  return Array.from(phrase.matchAll(pattern), ([, value]) => {
    const numeral = value.replace(/[\s,]/gu, '').replace(/[−负]/gu, '-').replace(/正/gu, '+');
    return digits[numeral] ?? Number(numeral);
  });
}

export function instructionQuantities(instruction: string) {
  const phrase = instruction.normalize('NFKC').toLowerCase();
  return {
    fleet: platformIds.map(platform => ({ platform, counts: readQuantities(phrase, fleetQuantities[platform]) })),
    cargo: readQuantities(phrase, cargoQuantities),
    targets: [...readQuantities(phrase, labeledTargetQuantity), ...readQuantities(phrase, targetQuantities)],
  };
}

export function explicitFleet(instruction: string): Partial<Record<Platform, number>> {
  return Object.fromEntries(instructionQuantities(instruction).fleet.flatMap(({ platform, counts }) => counts.length ? [[platform, counts[0]]] : []));
}

export function explicitCargoCount(instruction: string) {
  return readQuantities(instruction.normalize('NFKC').toLowerCase(), cargoQuantities).at(0);
}

export function explicitTargetCount(instruction: string) {
  return instructionQuantities(instruction).targets.at(0);
}

export function configuredFleet(mission: Mission, instruction: string): Fleet {
  const preset = fleetPresets[mission.task];
  const explicit = explicitFleet(instruction);
  if (Object.values(explicit).some(count => count !== undefined && (!Number.isInteger(count) || count < 1 || count > fleetLimit))) {
    throw new Error(`设备数量须为 1–${fleetLimit} 的整数`);
  }
  return makeFleet(platformsOf(mission.platform), platform => explicit[platform] ?? (preset[platform] || 2));
}
