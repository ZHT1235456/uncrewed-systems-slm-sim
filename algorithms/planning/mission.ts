import schema from '../../configs/tasks.json';
import { getSite, namedSite } from '../../simulation/sites';
import { fleetLimit, groupFor, mentionedPlatforms, platformIds, platformsOf } from '../../simulation/fleet';
import { isLandTask } from '../../simulation/land';
import type { Diagnosis, Environment, LanguageState, Mission, MissionInterpretation, RunConfig, TaskId } from '../../simulation/types';
import { safePoint } from './routes';

export type { LanguageState } from '../../simulation/types';
export const missionInstructionLimit = 300;
export const missionTargetLimit = schema.maxTargets;
export const taskIds = schema.tasks.map(task => task.id as TaskId);
export const taskName = (task: TaskId) => schema.tasks.find(item => item.id === task)?.label ?? task;
export const taskPlatforms = (task: TaskId) => schema.tasks.find(item => item.id === task)?.platforms ?? [];
export const PLATFORM_NAMES = {
  uav: '无人机', usv: '无人艇', both: '空水协同', ugv: '无人车', dog: '机器狗',
  airCar: '无人机和无人车', airDog: '无人机和机器狗', ground: '无人车和机器狗', land: '空地混合编队',
};
export const DIAGNOSIS_NAMES = { nominal: '运行正常', energy: '能源余量不足', link: '链路失联', sensor: '传感读数异常' };
export const PRIORITY_NAMES = { low: '低', normal: '常规', high: '高' };

export function diagnosis(state: LanguageState): Diagnosis {
  if (state.battery < 20) return 'energy';
  if (state.link === 'lost') return 'link';
  return state.sensor === 'degraded' ? 'sensor' : 'nominal';
}

export function isLanguageState(value: unknown): value is LanguageState {
  if (!value || typeof value !== 'object') return false;
  const v = value as LanguageState;
  return bounded(v.battery, 0, 100) && ['ok', 'lost'].includes(v.link) &&
    ['ok', 'degraded'].includes(v.sensor) && ['calm', 'windy'].includes(v.wind);
}

export function validateMission(value: unknown): Mission {
  if (!value || typeof value !== 'object') throw new Error('缺少结构化任务');
  const mission = value as Mission;
  if (!taskIds.includes(mission.task)) throw new Error('任务类型超出当前实验支持范围');
  if (!taskPlatforms(mission.task).includes(mission.platform)) throw new Error('设备能力与任务不匹配');
  if (!Number.isInteger(mission.count) || !bounded(mission.count, 1, missionTargetLimit)) throw new Error(`目标数须为 1–${missionTargetLimit} 的整数`);
  if (!schema.priorities.includes(mission.priority) || typeof mission.returnHome !== 'boolean' || !schema.diagnoses.includes(mission.diagnosis)) {
    throw new Error('优先级、返程或诊断字段无效');
  }
  return { task: mission.task, platform: mission.platform, count: mission.count, priority: mission.priority,
    returnHome: mission.returnHome, diagnosis: mission.diagnosis };
}

const bounded = (value: number, min: number, max: number) => Number.isFinite(value) && value >= min && value <= max;

export function validateEnvironment(e: Environment) {
  if (!e || !bounded(e.wind, 0, 18) || !bounded(e.wave, 0, 1.5) || !bounded(e.current, 0, 1.5) ||
      !bounded(e.direction, 0, 359) || !bounded(e.light, 0.2, 1) || !bounded(e.noise, 0, 3) ||
      !['clear', 'fog', 'rain'].includes(e.weather) || !['ok', 'lost', 'intermittent'].includes(e.communication)) {
    throw new Error('环境参数超出仿真范围');
  }
}

export function validateConfig(value: unknown): asserts value is RunConfig {
  if (!value || typeof value !== 'object') throw new Error('场景配置无效');
  const c = value as RunConfig;
  if (!taskIds.includes(c.site) || typeof c.title !== 'string' || !c.title.trim() || c.title.length > 72 ||
      !Number.isInteger(c.seed) || !bounded(c.seed, 0, 2 ** 32 - 1) ||
      !['astar', 'direct'].includes(c.planner) || !['feedback', 'lqr'].includes(c.controller) || !bounded(c.controllerGain, 0.5, 1.5)) {
    throw new Error('场景、种子或求解器配置无效');
  }
  const mission = validateMission(c.mission);
  validateEnvironment(c.environment);
  if (c.ecoPolicy !== undefined && c.ecoPolicy !== 'habitat' && c.ecoPolicy !== 'quick' ||
      c.spray !== undefined && c.spray !== 'selective' && c.spray !== 'off') throw new Error('生态作业设置无效');
  const devices = platformsOf(mission.platform);
  if ((isLandTask(c.site) || isLandTask(mission.task)) && c.site !== mission.task) throw new Error('陆地任务与场景不匹配');
  if (c.fleet !== undefined && (!c.fleet || !platformIds.every(platform => {
    const active = devices.includes(platform);
    const count = c.fleet![platform] ?? 0;
    return Number.isInteger(count) && bounded(count, active ? 1 : 0, active ? fleetLimit : 0);
  }))) throw new Error('编队数量与任务设备不匹配');
  if (c.interpretation !== undefined) validateInterpretation(c.interpretation);
  if (isLandTask(c.site) && c.customTargets !== undefined) throw new Error('陆地场景按田块或作业点分配');
  if (c.customTargets !== undefined && (!Array.isArray(c.customTargets) || c.customTargets.length < mission.count ||
      c.customTargets.length > schema.maxTargets || c.customTargets.some(p => !p || !safePoint(p, getSite(c.site).islands, 4)))) {
    throw new Error('自定义坐标须位于测区内，并与岸线保持至少 4 米间隔');
  }
}

function validateInterpretation(value: MissionInterpretation) {
  const source = value?.source;
  if (!value || typeof value.instruction !== 'string' || !value.instruction.trim() || value.instruction.length > missionInstructionLimit ||
      value.contextSite !== undefined && !taskIds.includes(value.contextSite) ||
      !isLanguageState(value.state) || !Number.isFinite(value.elapsedMs) || value.elapsedMs < 0 ||
      (source?.kind !== 'rules' && source?.kind !== 'model') || (source.kind === 'model' &&
        (typeof source.version !== 'string' || !source.version || !Number.isSafeInteger(source.parameters) || source.parameters < 1)) ||
      (value.confidence !== undefined && (!value.confidence || typeof value.confidence !== 'object' ||
        Object.values(value.confidence).some(probability => !bounded(probability, 0, 1))))) {
    throw new Error('模型解析记录无效');
  }
  validateMission(value.proposed);
}

export function parseRules(instruction: string, state: LanguageState): Mission {
  const text = instruction.normalize('NFKC').toLowerCase();
  const named = namedSite(text);
  const matches = schema.tasks.filter(task => named ? task.id === named.id : task.aliases.some(word => text.includes(word)));
  if (matches.length !== 1) throw new Error('请提供一个明确的任务类型');
  const count = text.match(/目标数\s*(\d+)|(\d+)\s*(?:个|处|块|件|箱|台风机|项|次横断|targets?|stations?|packages?|jobs?)/);
  if (!count) throw new Error('请写明目标数量，例如「4 个站点」');
  const devices = mentionedPlatforms(text);
  const platform = /空水协同/u.test(text) ? 'both' : groupFor(devices) ?? named?.mission.platform;
  if (!platform) throw new Error('请写明设备类型');
  return validateMission({ task: matches[0].id, platform, count: Number(count[1] ?? count[2]),
    priority: /高优先|high priority/.test(text) ? 'high' : /低优先|low priority/.test(text) ? 'low' : 'normal',
    returnHome: /完成后返航|return to base/.test(text), diagnosis: diagnosis(state) });
}

export function missionSteps(mission: Mission) {
  const both = mission.platform === 'both';
  const exercise = {
    survey: both ? '无人机扫摄影航带，无人艇沿独立断面测深' : mission.platform === 'uav' ? '沿摄影航带连续观测' : '沿测深断面连续观测',
    sample: '无人艇到站稳位后取样', inspect: '在桩标外低速停留并记录检查距离', ecology: '避开栖息区，在缓冲带外减速观测',
    debris: both ? '无人机搜索并交接坐标，无人艇重算路线后近距核验' : mission.platform === 'uav' ? '搜索并记录漂浮物位置' : '搜索漂浮物并近距核验',
    flow: '沿同一断面交替横渡，航行中连续测流', energy: '触发返航保护并记录抵达时的电量', recovery: '失联时保持位置，重连后重算航线',
    airmail: '按邮包分派无人机，在离岛接收台交付', freight: '无人艇按泊位分派货箱，装船后送达卸货码头',
    farm: '比较作业带方向，按田块分配喷洒与补播', mountain: '规划林道巡护与无人机工具补给',
    windfarm: '按设备能力和预计完工时间分配机位工序',
    pasture: '分派饲料吊运、地面运料与坡地补给',
    orchard: '保护花带并按风况安排果树植保',
    grazing: '安排混播补给和轮休',
    woodland: '按坡度规划送苗和补植接力',
    ricefish: '联通鱼沟后安排水田补给',
    mulberry: '按桑叶、蚕沙、塘泥的顺序分配运输',
  };
  const scope = mission.task === 'flow' ? `规划 ${mission.count} 次横断` : mission.task === 'debris' ? `部署 ${mission.count} 件可漂移物体` : `分配 ${mission.count} 个作业目标`;
  return [scope, isLandTask(mission.task) ? '计算地形约束下的路线' : '计算带岸线净距的起始路径', exercise[mission.task],
    mission.returnHome ? '返回起始站并归档实验' : '在作业结束的位置归档实验'];
}
