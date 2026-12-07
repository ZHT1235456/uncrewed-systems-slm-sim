import type { Environment, Island, Mission, Point, RunConfig, Site, TaskId } from './types';

export const STEP = 0.05;
export const X_LIMIT = 135;
export const Z_LIMIT = 108;

const baseline: Environment = { wind: 4.2, wave: 0.35, current: 0.38, direction: 55, light: 0.83,
  weather: 'clear', communication: 'ok', noise: 0.18 };
const point = (x: number, z: number): Point => ({ x, z });
const reef = (x: number, z: number, radius: number, height: number, built = false): Island => ({ x, z, radius, height, built });
const points = (pairs: [number, number][]) => pairs.map(([x, z]) => point(x, z));
const home = { uav: point(-50, 28), usv: point(-44, 43) };

function site(id: TaskId, code: string, name: string, location: string, category: string,
  description: string, method: string, metric: string, islands: Island[], anchors: Point[],
  environment: Partial<Environment>, platform: Mission['platform'] = 'both'): Site {
  return { id, code, name, location, category, description, method, metric, islands, anchors, home,
    environment: { ...baseline, ...environment }, mission: { task: id, platform, count: 4, priority: 'normal', returnHome: true, diagnosis: 'nominal' } };
}

export const SITES: Site[] = [
  site('survey', 'BAY-01', '海湾联合测绘', '青岬湾 · 近岸测区', '协同测绘',
    '两种平台并行覆盖开阔水域，获取空中与水面的互补观测。',
    '双域交错航带 · 分区覆盖', '覆盖进度',
    [reef(-99, -58, 54, 31), reef(-135, -95, 46, 46), reef(75, -75, 54, 26, true), reef(124, -56, 35, 16),
      reef(114, 39, 29, 10), reef(-109, 79, 29, 12), reef(7, -79, 14, 7)],
    points([[-55, -22], [53, -22], [58, 9], [-57, 9], [-58, 50], [62, 50]]), {}),
  site('sample', 'EST-02', '河口定点采样', '白沙口 · 咸淡水交汇区', '环境采样',
    '无人艇到达采样站后保持站位，完成取样后前往下一站。',
    '站点停留 · 采样时窗', '有效样本',
    [reef(-98, -63, 48, 23), reef(96, -54, 35, 13), reef(-100, 84, 30, 16), reef(87, 63, 32, 11)],
    points([[-56, -20], [-21, -7], [17, -31], [49, 9], [34, 51], [-19, 69]]), { current: 0.61 }, 'usv'),
  site('inspect', 'PRT-03', '港区设施巡检', '北堤港 · 科研泊位', '设施巡检',
    '围绕防波堤与桩基连续观测，按视距要求判定每一次巡检。',
    '顺序巡检 · 观测距离', '通过站点',
    [reef(-95, -83, 46, 13, true), reef(59, -64, 39, 16, true), reef(109, -68, 36, 16, true), reef(101, 16, 18, 5)],
    points([[-54, -43], [-22, -50], [19, -35], [52, -14], [89, -9], [64, 23]]), { wind: 3.2, wave: 0.18 }),
  site('ecology', 'WET-04', '湿地低扰动观测', '苇岛湿地 · 缓冲水道', '生态调查',
    '以减速和低噪声代理约束开展湿地观测，比较巡航速度对观测流程的影响。',
    '低速接近 · 延长驻留', '低扰动合格率',
    [reef(-92, -72, 52, 7), reef(-19, -70, 21, 5), reef(46, -69, 25, 8), reef(100, -11, 32, 6), reef(118, 57, 29, 4)],
    points([[-55, -25], [-20, -34], [14, -37], [48, -23], [58, 12], [53, 49]]), { wind: 2.6, wave: 0.14, current: 0.19 }, 'uav'),
  site('debris', 'DRF-05', '水面漂浮物追踪', '远汀水道 · 近岸漂移带', '动态目标',
    '以潮流模型推进虚拟漂浮物，周期重算站点接近路径。',
    '漂移目标 · 滚动重规划', '目标确认数',
    [reef(-108, -66, 44, 27), reef(97, -70, 39, 26), reef(-107, 70, 25, 12)],
    points([[-33, -35], [2, -34], [33, -21], [52, 13], [25, 43], [-16, 57]]), { wind: 5.8, wave: 0.51, current: 0.69, direction: 75 }),
  site('flow', 'TID-06', '潮流断面观测', '蓝屿狭湾 · 潮流测线', '物理测量',
    '在同一断面交替往返，根据带噪声的观测估计流速。',
    '重复横断 · 流速估计', '流速估计均值',
    [reef(-88, -70, 58, 27), reef(68, -67, 48, 28), reef(108, 66, 33, 20), reef(-113, 84, 29, 10)],
    points([[-48, 1], [47, 2], [-48, 1], [47, 2], [-48, 1], [47, 2]]), { current: 0.83, direction: 168, noise: 0.29 }, 'usv'),
  site('energy', 'NRG-07', '低余量续航验证', '雾桥站 · 充能试验区', '能源管理',
    '以受限初始电量执行巡回任务，由约束监督器触发保留余量返程。',
    '能源守卫 · 返程余量', '最低剩余电量',
    [reef(-107, -74, 48, 25, true), reef(84, -79, 42, 20), reef(112, 48, 26, 10), reef(-103, 76, 31, 13)],
    points([[-34, -18], [42, -24], [78, 2], [68, 58], [19, 61], [-30, 59]]), { wind: 6.5, wave: 0.45 }, 'usv'),
  site('recovery', 'LNK-08', '通信故障恢复', '月牙列岛 · 遮蔽水域', '任务恢复',
    '在任务途中注入固定种子的链路中断，验证保持与恢复后的航线重算。',
    '故障注入 · 保持与恢复', '失联保持时长',
    [reef(-111, -57, 45, 24), reef(67, -75, 42, 34), reef(1, -44, 17, 17), reef(88, 48, 28, 22)],
    points([[-41, -21], [31, -10], [52, 17], [37, 49], [-11, 66], [-54, 42]]), { wind: 4.8, wave: 0.55, weather: 'fog', communication: 'intermittent' }),
];

export function getSite(id: TaskId): Site {
  const value = SITES.find(scene => scene.id === id);
  if (!value) throw new Error('场景编号无效');
  return value;
}

export function createConfig(id: TaskId = 'survey', seed = 42): RunConfig {
  const layout = getSite(id);
  return { site: id, title: layout.name, seed, mission: { ...layout.mission }, environment: { ...layout.environment },
    planner: 'astar', controller: 'feedback', controllerGain: 1 };
}

export function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ state >>> 15, state | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}
