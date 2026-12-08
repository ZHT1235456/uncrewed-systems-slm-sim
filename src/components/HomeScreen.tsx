import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowRight, ArrowUpRight, Boxes, CircuitBoard, Fish, Flower2, LayoutGrid, Mountain, Recycle, Sprout, Trees, Wheat, X } from 'lucide-react';
import { getSite } from '../../simulation/sites';
import type { TaskId } from '../../simulation/types';
import { appName, asset } from '../lib/assets';
import { SceneSelect } from './GameLibrary';
import { WindowControls } from './WindowControls';

const fields = [
  { id: 'farm', icon: Wheat, action: '低空喷洒 · 沿垄补播', color: 'crop', image: 'farm' },
  { id: 'pasture', icon: Mountain, action: '饲料吊运 · 坡地补给', color: 'pastoral', image: 'pasture' },
  { id: 'mountain', icon: Trees, action: '工具吊运 · 林道巡护', color: 'forest', image: 'forest' },
] as const;
const habitats = [
  { id: 'orchard', icon: Flower2, action: '花源 · 野蜂 · 果树', color: 'blossom', image: 'orchard' },
  { id: 'grazing', icon: Sprout, action: '牧草 · 白三叶 · 轮休', color: 'pastoral', image: 'grazing' },
  { id: 'woodland', icon: Trees, action: '表土 · 菌根 · 幼苗', color: 'forest', image: 'woodland' },
  { id: 'ricefish', icon: Fish, action: '稻株 · 鱼沟 · 循环水', color: 'paddy', image: 'ricefish' },
  { id: 'mulberry', icon: Recycle, action: '桑叶 · 蚕沙 · 塘泥', color: 'mulberry', image: 'mulberry' },
] as const;

interface Props {
  tab: 'home' | 'training';
  switchTab: (tab: 'home' | 'training') => void;
  current: TaskId;
  opened: boolean;
  enter: (id?: TaskId) => void;
  children?: ReactNode;
}

export function HomeScreen({ tab, switchTab, current, opened, enter, children }: Props) {
  const [all, showAll] = useState(false);
  const [ecological, setEcological] = useState(true);
  useEffect(() => {
    if (!all) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') showAll(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [all]);

  return <main className="base-screen" aria-label={appName}>
    <header className="base-bar" data-tauri-drag-region>
      <div className="base-brand"><span className="base-mark"><Sprout size={23} strokeWidth={1.7} /></span><b>{appName}</b></div>
      <nav className="base-nav" aria-label="工作区">
        <button aria-current={tab === 'home' ? 'page' : undefined} onClick={() => switchTab('home')}><LayoutGrid size={16} />作业大厅</button>
        <button aria-current={tab === 'training' ? 'page' : undefined} onClick={() => { showAll(false); switchTab('training'); }}><CircuitBoard size={17} />机器人训练</button>
      </nav>
      <WindowControls />
    </header>
    {tab === 'training' ? children : <div className="base-main">
      <section className="base-hero">
        <img src={asset('generated/agriculture-cover.webp')} alt="" draggable={false} />
        <div className="base-hero-copy">
          <h1>田野作业</h1>
          <p>调度无人机、无人车与机器狗</p>
          <button className="base-primary" onClick={() => enter()}>
            {opened ? '继续任务' : `进入${getSite(current).name}`}<ArrowRight size={19} />
          </button>
        </div>
      </section>
      <section className="base-missions" aria-label="作业场景">
        <header><div className="base-field-tabs" role="group" aria-label="场景主题">
          <button type="button" aria-pressed={ecological} onClick={() => setEcological(true)}><Flower2 size={16} />生态共生</button>
          <button type="button" aria-pressed={!ecological} onClick={() => setEcological(false)}>常规作业</button>
        </div><button className="base-link" aria-expanded={all} onClick={() => showAll(value => !value)}>
          <Boxes size={16} />全部场景<ArrowUpRight size={15} />
        </button></header>
        <div className={`base-fields${ecological ? ' ecological' : ''}`}>{(ecological ? habitats : fields).map(({ id, icon: Icon, color, image, action }) => <button
          className={`base-field ${color}`} key={id} onClick={() => enter(id)}>
          <span className="field-image" style={{ backgroundImage: `url("${asset(`scenarios/${image}-overview.webp`)}")` }}>
            <span className="field-symbol"><Icon size={20} strokeWidth={1.7} /></span>
          </span>
          <span className="field-body"><span><strong>{getSite(id).name}</strong><small>{action}</small></span><ArrowUpRight size={18} /></span>
        </button>)}</div>
      </section>
    </div>}
    {tab === 'home' && all && <div className="base-scrim" onClick={() => showAll(false)}>
      <div className="base-library" role="dialog" aria-modal="true" aria-label="全部场景" onClick={event => event.stopPropagation()}>
        <header><h2>全部场景</h2><button className="game-icon" aria-label="关闭全部场景" onClick={() => showAll(false)}><X size={19} /></button></header>
        <SceneSelect current={current} choose={id => { showAll(false); enter(id); }} />
      </div>
    </div>}
  </main>;
}
