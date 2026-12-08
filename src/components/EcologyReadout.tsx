import { Leaf } from 'lucide-react';
import type { EcoFrame, EcoPolicy } from '../../simulation/types';

export const ecoPolicyNames: Record<EcoPolicy, string> = { habitat: '保育作业', quick: '连续作业' };

export function EcologyReadout({ frame, resolved, observing }: { frame: EcoFrame; resolved: boolean; observing: boolean }) {
  const meetsTarget = frame.score >= frame.targetScore;
  return <aside className="eco-readout overlay-card" aria-label="生态观测" data-day={frame.day}>
    <header><span><Leaf size={17} />生态观测</span><small>第 {frame.day} / {frame.days} 日</small></header>
    <dl>{frame.indicators.map(item => <div key={item.name}>
      <dt>{item.name}</dt><dd>{item.value}<small>{item.unit}</small></dd>
    </div>)}</dl>
    <footer>
      <span>{resolved ? meetsTarget ? '生态达标' : '生态未达标' : observing ? '观察恢复中' : '生态评分'}</span>
      <meter aria-label="生态评分" min={0} max={100} low={frame.targetScore} optimum={100} value={frame.score} />
      <b>{frame.score}<small> / {frame.targetScore}</small></b>
    </footer>
  </aside>;
}
