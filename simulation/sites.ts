import type { Environment, Island, Mission, Point, RunConfig, Site, TaskId } from './types';
import { fleetPresets, taskUsesCargo } from './fleet';
import { airmailHome, airmailStops } from './airmail';
import { landMap } from './land';
import { ecoTasks, isEcoTask } from './ecology';

export const STEP = 0.05;
export const X_LIMIT = 135;
export const Z_LIMIT = 108;

const baseline: Environment = { wind: 4.2, wave: 0.35, current: 0.38, direction: 55, light: 1.0,
  weather: 'clear', communication: 'ok', noise: 0.18 };
const point = (x: number, z: number): Point => ({ x, z });
const reef = (x: number, z: number, radius: number, height: number, built = false): Island => ({ x, z, radius, height, built });
const points = (pairs: [number, number][]) => pairs.map(([x, z]) => point(x, z));
const home = { uav: point(-50, 28), usv: point(-44, 43) };

const settings: Record<TaskId, { name: string; location: string; names: string[] }> = {
  survey: { name: '海湾测绘', location: '开阔海湾', names: ['海湾测绘'] },
  sample: { name: '河口采样', location: '河口浅滩', names: ['河口采样'] },
  inspect: { name: '港池巡检', location: '防波堤', names: ['港池巡检'] },
  ecology: { name: '潮滩生态观测', location: '潮间带', names: ['潮滩生态', '潮滩观测'] },
  debris: { name: '漂浮物追踪', location: '滨海水域', names: ['漂浮物'] },
  flow: { name: '海峡测流', location: '狭长水道', names: ['海峡测流'] },
  energy: { name: '湖面续航', location: '内陆湖泊', names: ['湖面续航'] },
  recovery: { name: '通信恢复演练', location: '离岸列岛', names: ['通信恢复演练'] },
  airmail: { name: '岛间邮航', location: '近岸群岛', names: ['岛间邮航'] },
  freight: { name: '港内箱货转运', location: '装卸码头', names: ['箱货转运'] },
  farm: { name: '平原农田', location: '植保与补播', names: ['平原农田', '农田植保'] },
  mountain: { name: '山地林场', location: '林道巡护与补给', names: ['山地林场', '林场巡护'] },
  windfarm: { name: '草原风场', location: '机位检修与补给', names: ['草原风场'] },
  pasture: { name: '丘陵牧场', location: '饲料投送与栅栏巡护', names: ['丘陵牧场', '牧场补给'] },
  orchard: { name: '花带果园', location: '野蜂授粉与低扰作业', names: ['果园', '花带', '野蜂', '开花的草带'] },
  grazing: { name: '混播轮牧', location: '草场恢复与围栏巡护', names: ['轮牧', '轮休草场', '白三叶'] },
  woodland: { name: '林地更新', location: '幼苗补植与表土保护', names: ['林地更新', '林地补植', '菌根', '树苗'] },
  ricefish: { name: '稻鱼共作', location: '水田遮阴与鱼沟连通', names: ['稻鱼', '稻田养鱼', '鱼沟'] },
  mulberry: { name: '桑蚕鱼循环', location: '塘泥回收与桑叶转运', names: ['桑蚕鱼', '桑基鱼塘', '蚕沙', '塘泥'] },
};

function site(id: TaskId, code: string, category: string,
  description: string, method: string, metric: string, islands: Island[], anchors: Point[],
  environment: Partial<Environment>, platform: Mission['platform'] = 'both', launch = home): Site {
  const { name, location } = settings[id];
  return { id, code, name, location, category, description, method, metric, islands, anchors, home: launch,
    environment: { ...baseline, ...environment }, mission: { task: id, platform, count: 4, priority: 'normal', returnHome: true, diagnosis: 'nominal' } };
}

export const SITES: Site[] = [
  site('survey', 'BAY-01', '协同测绘',
    '无人机沿摄影航带扫测，无人艇沿另一组断面模拟测深。两种观测在不同航线上完成。',
    '空中摄影航带 · 艇载测深断面', '有效测线',
    [reef(-99, -58, 54, 31), reef(-135, -95, 46, 46), reef(75, -75, 54, 26, true), reef(124, -56, 35, 16),
      reef(114, 39, 29, 10), reef(-109, 79, 29, 12), reef(7, -79, 14, 7)],
    points([[-29, -36], [-12, -16], [6, 4], [24, 24], [40, 43], [52, 59]]), {}),
  site('sample', 'EST-02', '环境采样',
    '无人艇在采样浮标附近减速并连续保持站位，探头完成一个采样周期后记录模拟盐度。',
    '减速稳位 · 探头定点取样', '有效样本',
    [reef(-98, -63, 48, 5), reef(96, -54, 35, 4.5), reef(-100, 84, 30, 4), reef(87, 63, 32, 5)],
    points([[-56, -20], [-21, -7], [17, -31], [49, 9], [34, 51], [-19, 69]]), { current: 0.61 }, 'usv'),
  site('inspect', 'PRT-03', '设施巡检',
    '港区桩标作为独立设施加入场景。设备抵达设施外的观察点，保持低速并记录检查距离。',
    '避开设施 · 定距检查桩标', '设施检查',
    [reef(-95, -83, 46, 13, true), reef(59, -64, 39, 16, true), reef(109, -68, 36, 16, true), reef(101, 16, 18, 5)],
    points([[-54, -43], [-22, -50], [19, -35], [52, -14], [89, -9], [64, 23]]), { wind: 3.2, wave: 0.18 }),
  site('ecology', 'WET-04', '生态调查',
    '设备以低速绕开湿地核心区，在缓冲区之外保持观察，记录观测距和低扰动比例。',
    '绕开栖息区 · 缓冲带外观测', '低扰动合格率',
    [reef(-92, -72, 52, 4.7), reef(-19, -70, 21, 3.1), reef(46, -69, 25, 3.6), reef(100, -11, 32, 4.2), reef(118, 57, 29, 3.4)],
    points([[-55, -25], [-20, -34], [14, -37], [48, -23], [58, 12], [53, 49]]), { wind: 2.6, wave: 0.14, current: 0.19 }, 'uav'),
  site('debris', 'DRF-05', '动态目标',
    '塑料瓶、浮球、废弃周转箱和漂木随流移动。空水协同时，无人机搜索定位，无人艇按报告更新路线并近距核验。',
    '搜索定位 · 位置交接 · 近距核验', '目标确认数',
    [reef(-108, -66, 44, 27), reef(97, -70, 39, 26), reef(-107, 70, 25, 12)],
    points([[-33, -35], [2, -34], [33, -21], [52, 13], [25, 43], [-16, 57]]), { wind: 5.8, wave: 0.51, current: 0.69, direction: 75 }),
  site('flow', 'TID-06', '物理测量',
    '无人艇沿垂直于主流方向的断面交替往返，在航行中连续取样并计算表层流速。',
    '往返横断 · 航行中连续测流', '断面表层流速',
    [reef(-88, -70, 58, 10), reef(68, -67, 48, 12), reef(108, 66, 33, 8), reef(-113, 84, 29, 7)],
    points([[0, 2], [0, 2], [0, 2], [0, 2], [0, 2], [0, 2]]), { current: 0.83, direction: 168, noise: 0.29 }, 'usv'),
  site('energy', 'NRG-07', '能源管理',
    '以受限初始电量执行巡回任务，由约束监督器触发保留余量返程。',
    '能源守卫 · 返程余量', '最低剩余电量',
    [reef(-107, -74, 48, 13, true), reef(84, -79, 42, 12), reef(112, 48, 26, 7), reef(-103, 76, 31, 8)],
    points([[-34, -18], [42, -24], [78, 2], [68, 58], [19, 61], [-30, 59]]), { wind: 6.5, wave: 0.45 }, 'usv'),
  site('recovery', 'LNK-08', '任务恢复',
    '在任务途中注入固定种子的链路中断，验证保持与恢复后的航线重算。',
    '故障注入 · 保持与恢复', '失联保持时长',
    [reef(-111, -57, 45, 24), reef(67, -75, 42, 34), reef(1, -44, 17, 17), reef(88, 48, 28, 22)],
    points([[-41, -21], [31, -10], [52, 17], [37, 49], [-11, 66], [-54, 42]]), { wind: 4.8, wave: 0.55, weather: 'clear', communication: 'intermittent' }),
  site('airmail', 'AIR-09', '运输',
    '从岛上的邮站装载，向各岛投递邮包。', '离岛空运', '已送达邮包',
    [reef(-130, 59, 17, 19), reef(-67, -79, 17, 23), reef(88, -50, 16, 26)],
    airmailStops, { wind: 3.8, wave: .48, current: .37 }, 'uav', { uav: airmailHome, usv: point(-72, 49) }),
  site('freight', 'CRG-10', '运输',
    '从西岸货栈装箱，通过港池和岸侧航道运往不同泊位。无人艇以交付货箱计进度。', '港内水运', '已交付货箱',
    [reef(-106, -77, 43, 4), reef(-28, -103, 34, 4), reef(49, -106, 35, 4), reef(115, -76, 40, 5), reef(116, 72, 27, 3), reef(-130, 83, 30, 3)],
    points([[-67, -27], [-37, -50], [3, -52], [42, -51], [76, -34], [92, 4]]),
    { wind: 2.2, wave: .12, current: .23, direction: 74 }, 'usv', { uav: point(-69, 51), usv: point(-78, 27) }),
  ...(['farm', 'mountain', 'windfarm', 'pasture'] as const).map((id, i) => {
    const map = landMap(id);
    const definition = {
      farm: { code: 'FLD-11', category: '农业', description: '无人农机沿垄补播，植保无人机随后低空喷洒。', method: '分幅覆盖 · 低空喷洒', metric: '已完成田间工序', mode: 'airCar' },
      mountain: { code: 'MTN-12', category: '林业', description: '机器狗核查林道险段，无人机向林间停放点吊运工具。', method: '坡度寻路 · 工具吊运', metric: '已完成林场工序', mode: 'airDog' },
      windfarm: { code: 'WND-13', category: '风电', description: '无人机和无人车运送备件，机器狗负责碎石机位。', method: '分工巡检 · 备件配送', metric: '已完成检修工序', mode: 'land' },
      pasture: { code: 'PST-14', category: '牧业', description: '无人机吊运饲料，地面车辆运送料包，机器狗负责坡地饮水槽。', method: '饲料补给 · 山脊负重', metric: '已完成牧场工序', mode: 'land' },
    }[id];
    return site(id, definition.code, definition.category, definition.description, definition.method, definition.metric,
      [], map.targets, { wave: 0, current: 0, wind: [3.4, 2.8, 7.1, 4.2][i] }, definition.mode as Mission['platform'],
      { uav: map.depot, usv: map.depot });
  }),
  ...ecoTasks.map(id => {
    const map = landMap(id);
    const definition = {
      orchard: { code: 'ORC-15', description: '保住花带与传粉活动，延后高漂移时段的喷洒。', method: '花带保护 · 局部植保', wind: 5.6, platform: 'airCar' },
      grazing: { code: 'GRZ-16', description: '追踪草高、轮休和放牧压力，给需要恢复的草地补播。', method: '白三叶混播 · 草场轮休', wind: 3.9, platform: 'land' },
      woodland: { code: 'WDL-17', description: '借空中转运苗木，在有坡度的林地保护表土与幼苗。', method: '坡地接力 · 幼苗补植', wind: 2.4, platform: 'airDog' },
      ricefish: { code: 'RFS-18', description: '连通鱼沟和水田，兼顾鱼群、稻株与水体状态。', method: '疏通鱼沟 · 饵料补给', wind: 3.1, platform: 'airCar' },
      mulberry: { code: 'SLK-19', description: '把桑叶、蚕沙和塘泥依序送到下一环节。', method: '桑叶转运 · 塘泥回用', wind: 3.7, platform: 'airCar' },
    }[id];
    return site(id, definition.code, '生态共生', definition.description, definition.method, '已完成作业工序',
      [], map.targets, { wave: 0, current: 0, wind: definition.wind }, definition.platform as Mission['platform'],
      { uav: map.depot, usv: map.depot });
  }),
];

export function getSite(id: TaskId): Site {
  const value = SITES.find(scene => scene.id === id);
  if (!value) throw new Error('场景编号无效');
  return value;
}

export function namedSite(instruction: string) {
  const text = instruction.normalize('NFKC');
  const matches = SITES.filter(item => settings[item.id].names.some(name => text.includes(name)));
  return matches.length === 1 ? matches[0] : undefined;
}

export function createConfig(id: TaskId = 'survey', seed = 42): RunConfig {
  const layout = getSite(id);
  return { site: id, title: layout.name, seed, mission: { ...layout.mission }, environment: { ...layout.environment },
    planner: 'astar', controller: 'feedback', controllerGain: 1, ...(isEcoTask(id) ? { ecoPolicy: 'habitat' } : {}) };
}

export const defaultGameSite: TaskId = 'orchard';

export function createGameConfig(id: TaskId = defaultGameSite, seed = 42): RunConfig {
  const config = createConfig(id, seed);
  return { ...config, fleet: { ...fleetPresets[id] }, mission: { ...config.mission, count: taskUsesCargo(id) ? 6 : config.mission.count } };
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
