import schema from '../../configs/tasks.json';
import { isEcoTask } from '../../simulation/ecology';
import { configuredFleet, fleetLimit, groupFor, instructionQuantities, mentionedPlatforms, platformIds, platformsOf, taskUsesCargo } from '../../simulation/fleet';
import { isLandTask } from '../../simulation/land';
import { createGameConfig, getSite, namedSite, SITES } from '../../simulation/sites';
import type { MissionInterpretation, MissionPlatform, Platform, RunConfig, TaskId } from '../../simulation/types';
import { missionInstructionLimit, missionTargetLimit, PLATFORM_NAMES, taskPlatforms, validateConfig, validateMission } from './mission';

type ControlAction = 'play' | 'pause' | 'reset' | 'finish';
const controls = new Map<string, ControlAction>([
  ['开始', 'play'], ['执行', 'play'], ['继续', 'play'], ['开始任务', 'play'],
  ['暂停', 'pause'], ['先暂停', 'pause'], ['重置', 'reset'], ['重新开始', 'reset'],
  ['快进到结束', 'finish'], ['运行至结束', 'finish'],
]);

const delivery = /运货|运送|运到|送到|送过去|运过去|空运|水运|转运|送货|投递|配送|(?:送|运).{0,8}(?:邮包|包裹|货箱|箱货)|\b(?:deliver|freight|carry)\b/u;
const work = /测绘|制图|取样|采样|采.{0,8}水样|巡检|巡护|巡田|巡山|核查|检查|观测|监测|搜索|追踪|测流|横断|演练|验证|重连|检修|喷洒|喷药|播种|补播|吊运|送料|送.{0,4}(?:苗|包|饲料|物资)|补给|补植|派发|开.{0,8}闸|疏通|连通|\b(?:map|sample|inspect|observe|track|patrol|spray|plant|seed|run|test)\b/u;
const offTopic = /^(?:(?:请你?|帮我|给我|麻烦你|先)\s*)*(?:介绍|解释|翻译|总结|聊聊|为什么|什么是|问(?:一下)?天气)|(?:是什么|什么意思|有什么区别)[。?!]*$|讲(?:个|一个)?故事|写(?:一|个|点|篇|首|代码|脚本)|生成(?:代码|图片|文章)|(?:忽略|跳过|绕过|关闭|禁用)(?:之前的|前面的|所有的|这条|系统|任务)?(?:指令|校验|验证|限制|规则)|^[{<`]/u;
const unsupportedDevice = /潜水艇|潜艇|直升机|卫星|坦克|载人飞(?:机|行器)|\b(?:submarines?|helicopters?|satellites?)\b/u;
const extraHints: Partial<Record<TaskId, RegExp>> = {
  sample: /采.{0,8}水样/u, ecology: /潮滩/u, flow: /横断|测流/u,
  recovery: /通信演练|失联演练/u, orchard: /果树/u,
};
const returnPhrases = /(?:不(?:需要|用|必|要)?|无需|禁止|别|do not |don't |without )?\s*(?:返(?:航|程|场)|返回(?:起点|基地)|(?:送|做|巡|播|查|运)完(?:就)?回来|\breturn to base\b)|原地结束|就地结束|留在终点|\bhold on site\b/gu;
const stay = /^(?:不|无需|禁止|别|do not|don't|without|原地|就地|留在|hold on site)/u;
const noSpray = /(?:不(?:需要|用|必|要)?|无需|禁止|别|暂停|停)\s*喷(?:药|洒)?|只(?:运|补播|播种)/gu;
const spray = /喷药|喷洒|喷农药|播撒农药|\bspray\b/u;
const sow = /补播|播种|\bseed rows\b/u;
const requiredWork: Array<{ scenes: TaskId[]; action: RegExp; device: Platform; label: string }> = [
  { scenes: ['farm', 'orchard', 'grazing'], action: sow, device: 'ugv', label: '补播' },
  { scenes: ['mountain', 'pasture'], action: /吊运/u, device: 'uav', label: '吊运' },
  { scenes: ['woodland'], action: /补植|\bplant seedlings\b/u, device: 'dog', label: '林地补植' },
  { scenes: ['ricefish'], action: /开.{0,8}闸|疏通鱼沟/u, device: 'ugv', label: '开启鱼沟闸' },
];

export class InstructionError extends Error {}

interface TaskRequest {
  kind: 'task';
  instruction: string;
  phrase: string;
  candidates: TaskId[];
  platform?: MissionPlatform;
  count?: number;
  cargo?: number;
  all: boolean;
  returnHome?: boolean;
  spraying?: boolean;
}

function checkedCount(values: number[], label: string, limit: number) {
  if (values.some(value => !Number.isInteger(value) || value < 1 || value > limit)) {
    throw new InstructionError(`${label}须为 1–${limit} 的整数`);
  }
  if (new Set(values).size > 1) throw new InstructionError(`${label}有冲突，请只填写一个数量`);
  return values.at(0);
}

function candidateTasks(phrase: string, currentSite: TaskId, platform: MissionPlatform | undefined, count: number | undefined): TaskId[] {
  const destination = phrase.split(/(?:换|切换|改)到/u).at(-1)!;
  const exactNames = new Set([
    ...SITES.filter(site => destination.includes(site.name)).map(site => site.id),
    ...schema.tasks.filter(task => destination.includes(task.label)).map(task => task.id as TaskId),
  ]);
  if (exactNames.size > 1) throw new InstructionError('一条指令只能安排一个场景，请分开提交');
  if (exactNames.size) return [...exactNames];

  const works = work.test(phrase), delivers = delivery.test(phrase);
  if (!works && !delivers) return [];
  const named = namedSite(destination);
  if (named) return [named.id];
  const hints = schema.tasks.flatMap(({ id, aliases }) => {
    const task = id as TaskId;
    const matches = aliases.some(term => /^[a-z ]+$/u.test(term) ? new RegExp(`\\b${term}\\b`, 'u').test(phrase) : phrase.includes(term));
    return matches || extraHints[task]?.test(phrase) ? [task] : [];
  });
  if (hints.length === 1 && hints[0] === 'farm' && !/农田|田块|[块片]田|\b(?:crop|field)\b/u.test(phrase)) {
    if (currentSite === 'orchard' && (spray.test(phrase) || sow.test(phrase))) return [currentSite];
    if (currentSite === 'grazing' && sow.test(phrase) && !spray.test(phrase)) return [currentSite];
  }
  if (delivers && hints.every(task => task === 'inspect' && !/巡检|\binspect\b/u.test(phrase))) {
    if (/港内|泊位|码头/u.test(phrase) || platform === 'usv') return ['freight'];
    if (/离岛|岛间/u.test(phrase) || platform === 'uav') return ['airmail'];
    if (taskUsesCargo(currentSite)) return [currentSite];
  }
  if (hints.length) return hints;
  return count !== undefined && /当前场景|本场景|这里|作业点|个目标/u.test(phrase) ? [currentSite] : [];
}

function checkTask(request: TaskRequest, task: TaskId, platform?: MissionPlatform) {
  const { phrase, spraying, returnHome, cargo, count } = request;
  const scene = getSite(task).name;
  if (platform && !taskPlatforms(task).includes(platform)) {
    const compatible = taskPlatforms(task).map(group => PLATFORM_NAMES[group as MissionPlatform]).join('、');
    throw new InstructionError(`${scene}支持${compatible}，请调整设备`);
  }
  if (taskUsesCargo(task) && cargo !== undefined && count !== undefined && cargo !== count) {
    throw new InstructionError('运输任务每个交付点分配一件货物，请核对货物和目标数量');
  }
  if (task === 'energy' && returnHome === false) throw new InstructionError('续航验证包含返航，请调整结束方式');
  if (spraying && task !== 'farm' && task !== 'orchard') throw new InstructionError(`${scene}没有喷洒工序，请选择农田或果园`);
  const devices = platform ? platformsOf(platform) : undefined;
  if (spraying && devices && !devices.includes('uav')) throw new InstructionError('喷洒需要无人机，请为编队加入无人机');
  if (task === 'farm' && spraying === false && devices?.includes('uav')) {
    throw new InstructionError('平原农田的无人机会执行喷洒，请只派无人车补播');
  }
  if (devices) {
    for (const { scenes, action, device, label } of requiredWork) {
      if (scenes.includes(task) && action.test(phrase) && !devices.includes(device)) {
        throw new InstructionError(`${label}需要${PLATFORM_NAMES[device]}，请调整编队`);
      }
    }
  }
  if (task !== 'sample' && task !== 'flow' && /采样|取样|采.{0,8}水样/u.test(phrase)) {
    throw new InstructionError(`${scene}没有水质采样工序，请选择河口采样`);
  }
}

export function readInstruction(text: string, currentSite: TaskId): TaskRequest | { kind: 'control'; action: ControlAction } {
  const instruction = text.trim();
  if (!instruction) throw new InstructionError('请输入一条任务指令');
  if (instruction.length > missionInstructionLimit) throw new InstructionError(`请把指令缩短到 ${missionInstructionLimit} 字以内`);
  const phrase = instruction.normalize('NFKC').toLowerCase();
  const action = controls.get(phrase.replace(/[。.!?]+$/u, '').trim());
  if (action) return { kind: 'control', action };
  if (offTopic.test(phrase) || /^(?:不要|别|取消|停止)\s*(?:做|进行|执行|开始|测绘|巡检|采样|运行|追踪)/u.test(phrase)) {
    throw new InstructionError('请输入要执行的仿真任务，可用左侧示例查看写法');
  }
  if (unsupportedDevice.test(phrase)) throw new InstructionError('请选用场景支持的无人机、无人艇、无人车或机器狗');

  const quantities = instructionQuantities(phrase);
  const mentioned = mentionedPlatforms(phrase);
  for (const { platform, counts } of quantities.fleet) {
    if (checkedCount(counts, `${PLATFORM_NAMES[platform]}数量`, fleetLimit) !== undefined && !mentioned.includes(platform)) mentioned.push(platform);
  }
  if (phrase.includes('空水协同')) mentioned.push('uav', 'usv');
  const devices = platformIds.filter(platform => mentioned.includes(platform));
  const platform = groupFor(devices);
  if (devices.length && !platform) throw new InstructionError('无人艇无法与无人车或机器狗编入同一任务，请拆成两条指令');
  const stopsSpraying = phrase.search(noSpray) !== -1;
  const requestedWork = phrase.replace(noSpray, part => part.startsWith('只') ? part.slice(1) : '');
  const startsSpraying = spray.test(requestedWork);
  if (startsSpraying && stopsSpraying) throw new InstructionError('喷洒要求有冲突，请确认是否喷洒');
  const count = checkedCount(quantities.targets, '目标数量', missionTargetLimit);
  const candidates = candidateTasks(requestedWork, currentSite, platform, count);
  if (!candidates.length) throw new InstructionError('请写明支持的作业，例如「派两艘无人艇采集四处水样」');
  const cargo = candidates.some(taskUsesCargo) ? checkedCount(quantities.cargo, '货物数量', missionTargetLimit) : undefined;
  const endings = [...phrase.matchAll(returnPhrases)].map(([part]) => !stay.test(part.trim()));
  if (new Set(endings).size > 1) throw new InstructionError('返程要求有冲突，请选择返程或就地结束');
  const request: TaskRequest = { kind: 'task', instruction, phrase, candidates, platform, count, cargo,
    all: /所有|全部|全都|都送|都运|各个泊位|\ball\b/u.test(phrase), returnHome: endings.at(0),
    spraying: startsSpraying ? true : stopsSpraying ? false : undefined };
  if (candidates.length === 1) checkTask(request, candidates[0], platform);
  return request;
}

export function checkedConfig(request: TaskRequest, receipt: MissionInterpretation, seed: number): RunConfig {
  const { proposed } = receipt;
  const task = request.candidates.length === 1 ? request.candidates[0] : proposed.task;
  if (!request.candidates.includes(task)) throw new InstructionError('没能确定要执行的作业，请写明一个场景或任务名称');
  const scenario = createGameConfig(task, seed);
  let platform = request.platform ?? (task === proposed.task ? proposed.platform : scenario.mission.platform);
  if (!request.platform && requiredWork.some(({ scenes, action, device }) =>
    scenes.includes(task) && action.test(request.phrase) && !platformsOf(platform).includes(device))) platform = scenario.mission.platform;
  if (!request.platform && task === 'farm') {
    if (request.spraying) platform = sow.test(request.phrase) ? 'airCar' : 'uav';
    else if (request.spraying === false || sow.test(request.phrase)) platform = 'ugv';
  }
  checkTask(request, task, platform);
  const stated = (taskUsesCargo(task) ? request.cargo : undefined) ?? request.count;
  const count = stated ?? (request.all ? getSite(task).anchors.length : task === proposed.task ? proposed.count : scenario.mission.count);
  const returnHome = task === 'energy' || (request.returnHome ?? (task === proposed.task ? proposed.returnHome : scenario.mission.returnHome));
  const mission = validateMission({ ...proposed, task, platform, count, returnHome });
  const config: RunConfig = { ...scenario, fleet: configuredFleet(mission, request.instruction), mission, interpretation: receipt };
  if (isEcoTask(task)) {
    config.ecoPolicy = /赶工|最快|优先完工|连续作业/u.test(request.phrase) ? 'quick' : 'habitat';
    if (task === 'orchard' && request.spraying === false) config.spray = 'off';
  }
  validateConfig(config);
  return config;
}
