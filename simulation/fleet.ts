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
const numeral = '(\\d+|[零一二两三四五六七八九十]+)';
const naturalNumber = (value: string) => /^\d+$/.test(value) ? Number(value) : digits[value] ?? 10;

export function explicitFleet(instruction: string): Partial<Record<Platform, number>> {
  const phrase = instruction.normalize('NFKC').toLowerCase();
  const read = (unit: string) => {
    const match = phrase.match(new RegExp(numeral + '\\s*(?:' + unit + ')'));
    return match ? naturalNumber(match[1]) : undefined;
  };
  const counts = {
    uav: read('架\\s*(?:植保无人机|植保机|吊运无人机|无人机|飞机)|(?:drones?|uavs?)\\b'),
    usv: read('(?:艘|条)\\s*(?:无人艇|无人船|艇)|(?:boats?|usvs?)\\b'),
    ugv: read('(?:辆|台)\\s*(?:无人车|播种机|无人农机|农机|无人拖拉机|拖拉机)|(?:rovers?|ugvs?|tractors?)\\b'),
    dog: read('(?:只|台)\\s*(?:机器狗|四足机器人)|(?:robot dogs?|quadrupeds?)\\b'),
  };
  return Object.fromEntries(Object.entries(counts).filter(([, count]) => count !== undefined));
}

export function explicitCargoCount(instruction: string) {
  const match = instruction.normalize('NFKC').toLowerCase().match(new RegExp(numeral + '\\s*(?:箱|件|个包裹|packages?\\b|crates?\\b)'));
  return match ? naturalNumber(match[1]) : undefined;
}

export function explicitTargetCount(instruction: string) {
  const phrase = instruction.normalize('NFKC').toLowerCase();
  const match = phrase.match(new RegExp('目标数\\s*' + numeral + '|' + numeral + '\\s*(?:个(?!机器狗)(?:目标|点|站)?|处|块|片|排|口鱼塘|台风机|栏|座牧栏|项|次横断|targets?\\b|stations?\\b)'));
  return match ? naturalNumber(match[1] ?? match[2]) : undefined;
}

export function configuredFleet(mission: Mission, instruction: string): Fleet {
  const preset = fleetPresets[mission.task];
  const explicit = explicitFleet(instruction);
  if (Object.values(explicit).some(count => count !== undefined && (count < 1 || count > fleetLimit))) throw new Error('每种设备可派出 1–6 台');
  return makeFleet(platformsOf(mission.platform), platform => explicit[platform] ?? (preset[platform] || 2));
}
