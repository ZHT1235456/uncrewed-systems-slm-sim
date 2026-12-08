import type { MissionObservation, Platform, RunConfig, Snapshot } from '../../simulation/types';
import { number } from './ui';

const readingNames: Record<MissionObservation['kind'], { label: string; unit?: string }> = {
  'air-survey': { label: '空中摄影航带', unit: 'm' }, sounding: { label: '测深断面均值', unit: 'm' }, current: { label: '断面表层流速', unit: 'm/s' },
  'water-sample': { label: '水样盐度', unit: 'PSU' }, 'surface-photo': { label: '水面影像' }, inspection: { label: '桩标检查距离', unit: 'm' },
  wetland: { label: '缓冲带观察距离', unit: 'm' }, detection: { label: '定位漂浮物' }, verification: { label: '近距核验' },
  reserve: { label: '返航剩余电量', unit: '%' }, recovery: { label: '恢复前保持时长', unit: 's' },
  pickup: { label: '装载货件' }, delivery: { label: '交付货件' },
  'crop-scan': { label: '农田航带巡查' }, 'row-seeding': { label: '补播作业', unit: 'm²' },
  'forest-photo': { label: '林区航摄' }, 'trail-check': { label: '林道核验' },
  'blade-check': { label: '叶片巡检' }, 'tower-check': { label: '塔基核验' }, 'land-delivery': { label: '备件交付' },
  'crop-spray': { label: '植保喷洒', unit: 'm²' }, 'forest-delivery': { label: '林场工具交付' },
  'feed-delivery': { label: '饲料吊运' }, 'forage-delivery': { label: '地面运料' }, 'ridge-carry': { label: '坡地补给' },
  'flower-seed': { label: '花带补播' }, 'orchard-watch': { label: '监测果树' },
  'orchard-spray': { label: '局部植保', unit: 'm²' }, 'orchard-cargo': { label: '果园补给' },
  'clover-seed': { label: '白三叶补播' }, 'pasture-feed': { label: '轮牧补给' }, 'rest-paddock': { label: '轮休围栏检查' },
  'woodland-cargo': { label: '苗木吊运' }, 'tree-plant': { label: '坡地补植' },
  'fish-feed': { label: '稻鱼饵料交付' }, 'open-sluice': { label: '开启鱼沟闸' },
  'carry-leaves': { label: '桑叶转运' }, 'return-silt': { label: '塘泥回用' }, 'pond-supply': { label: '蚕沙转运' },
};
const platformNames: Record<Platform, string> = { uav: '无人机', usv: '无人艇', ugv: '无人车', dog: '机器狗' };

export function MissionReadout({ data, config }: { data: Snapshot; config: RunConfig }) {
  const { task, platform } = config.mission;
  const observations = data.observations;
  const count = (kind: MissionObservation['kind']) => observations.filter(row => row.kind === kind).length;
  const last = observations.at(-1);
  const lastBottle = observations.findLast(row => row.kind === 'water-sample');
  const lastValue = last?.value !== undefined ? number(last.value) + ' ' + readingNames[last.kind].unit : '—';
  const values: Record<RunConfig['mission']['task'], [string, string][]> = {
    survey: [['已扫空中航带', String(count('air-survey'))], ['已测水下断面', String(count('sounding'))]],
    sample: [['已取水样', String(count('water-sample')) + ' 瓶'], ['最近样本盐度', lastBottle ? number(lastBottle.value) + ' PSU' : '—']],
    inspect: [['设施检查记录', String(count('inspection'))], ['最近检查距离', lastValue]],
    ecology: [['缓冲带观察记录', String(count('wetland'))], ['低扰动合格率', data.time > 0 ? number(data.metrics.domainValue, 1) + ' %' : '—']],
    debris: [['已定位', `${data.floating.filter(item => item.status !== 'unseen').length}/${data.floating.length}`],
      ...(platform === 'uav' ? [] : [['已核验', `${data.floating.filter(item => item.status === 'verified').length}/${data.floating.length}`] as [string, string]])],
    flow: [['已测横断', `${count('current')}/${data.metrics.targets}`], ['估计表层流速', data.metrics.domainValue === null ? '—' : number(data.metrics.domainValue) + ' m/s']],
    energy: [['最低剩余电量', number(data.metrics.minReserve, 1) + ' %'], ['返航剩余电量', last?.kind === 'reserve' ? lastValue : '—']],
    recovery: [['恢复记录', String(count('recovery'))], ['最长保持时长', count('recovery') ? number(data.metrics.recoverySeconds, 1) + ' s' : '—']],
    airmail: [['装载', String(count('pickup'))], ['已送达邮包', `${count('delivery')}/${data.metrics.targets}`]],
    freight: [['装船', String(count('pickup'))], ['已交付货箱', `${count('delivery')}/${data.metrics.targets}`]],
    farm: [['已喷洒田块', String(count('crop-spray'))], ['已补播田块', String(count('row-seeding'))]],
    mountain: [['工具交付', String(count('forest-delivery'))], ['林道核查', String(count('trail-check'))]],
    windfarm: [['塔基', String(count('tower-check'))], ['备件', String(count('land-delivery'))]],
    pasture: [['饲料吊运', String(count('feed-delivery'))], ['地面运料', String(count('forage-delivery'))], ['坡地补给', String(count('ridge-carry'))]],
    orchard: [['已保育花带', String(count('flower-seed'))], ['已局部植保', String(count('orchard-spray'))]],
    grazing: [['已补播', String(count('clover-seed'))], ['已检查轮休围栏', String(count('rest-paddock'))]],
    woodland: [['已送苗木', String(count('woodland-cargo'))], ['已补植', String(count('tree-plant'))]],
    ricefish: [['已连通鱼沟', String(count('open-sluice'))], ['已完成饵料补给', String(count('fish-feed'))]],
    mulberry: [['已交付桑叶', String(count('carry-leaves'))], ['已回运塘泥', String(count('return-silt'))]],
  };
  return <dl className="mission-readout" aria-label="场景作业进度">{values[task].map(([label, value]) => <div key={label}>
    <dt>{label}</dt><dd className="mono">{value}</dd></div>)}</dl>;
}

export function ObservationTable({ observations }: { observations: MissionObservation[] }) {
  return <div className="scroller"><table className="data-table"><thead><tr><th>作业记录</th><th>编号</th><th>设备</th><th>时间 / s</th><th>观测值</th><th>采样次数</th></tr></thead>
    <tbody>{observations.map((row, index) => {
      const { label, unit } = readingNames[row.kind];
      const id = row.kind === 'detection' || row.kind === 'verification' ? `D-${String(row.target).padStart(2, '0')}` : row.target || '—';
      return <tr key={index}><td>{label}</td><td>{id}</td><td>{platformNames[row.platform]}</td><td>{number(row.t, 1)}</td>
        <td>{row.value === undefined ? '—' : `${number(row.value)} ${unit ?? ''}`}</td><td>{row.samples ?? '—'}</td></tr>;
    })}</tbody></table></div>;
}
