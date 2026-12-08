import { useMemo, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Anchor, ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, CircuitBoard, Fish, Flower2, LayoutGrid, LocateFixed,
  Mountain, Package, Recycle, ScanLine, Sprout, Trees, Waves, Wheat, Wind } from 'lucide-react';
import { fleetPresets } from '../../simulation/fleet';
import { createGameConfig, getSite } from '../../simulation/sites';
import type { TaskId } from '../../simulation/types';
import { appName, asset } from '../lib/assets';
import { Viewport } from '../scene/Viewport';
import { FieldChart, chartPoints } from './FieldChart';
import { describeFleet, FleetCount } from './GameFleet';
import { WindowControls } from './WindowControls';

const categories = [
  { name: '生态共生', icon: Flower2, color: 'habitat', tasks: ['orchard', 'grazing', 'woodland', 'ricefish', 'mulberry'] },
  { name: '陆地作业', icon: Mountain, color: 'land', tasks: ['farm', 'pasture', 'mountain', 'windfarm'] },
  { name: '水域调查', icon: Waves, color: 'water', tasks: ['survey', 'sample', 'inspect', 'flow', 'ecology', 'debris'] },
  { name: '运输与演练', icon: Package, color: 'logistics', tasks: ['airmail', 'freight', 'energy', 'recovery'] },
] as const;

const previews = {
  orchard: [Flower2, 'orchard-overview'], grazing: [Sprout, 'grazing-overview'], woodland: [Trees, 'woodland-overview'],
  ricefish: [Fish, 'ricefish-overview'], mulberry: [Recycle, 'mulberry-overview'],
  farm: [Wheat, 'farm-overview'], pasture: [Mountain, 'pasture-overview'], mountain: [Trees, 'forest-overview'], windfarm: [Wind],
  survey: [ScanLine, 'survey'], sample: [Waves, 'sample'], inspect: [ScanLine, 'inspect'], flow: [Waves, 'flow'],
  ecology: [Sprout, 'ecology'], debris: [Anchor, 'debris'],
  airmail: [Package], freight: [Anchor], energy: [Waves, 'energy'], recovery: [CircuitBoard, 'recovery'],
} as const;

interface Props {
  tab: 'home' | 'training';
  switchTab: (tab: 'home' | 'training') => void;
  current: TaskId;
  opened: boolean;
  enter: (id?: TaskId) => void;
  children?: ReactNode;
}

export function HomeScreen({ tab, switchTab, current, opened, enter, children }: Props) {
  const [selected, setSelected] = useState<TaskId>(() => opened ? current : 'ricefish');
  const [camera, setCamera] = useState<{ anchor: number | null; revision: number }>({ anchor: null, revision: 0 });
  const scene = getSite(selected);
  const config = useMemo(() => createGameConfig(selected), [selected]);
  const points = useMemo(() => chartPoints(scene), [scene]);
  const category = categories.find(group => (group.tasks as readonly TaskId[]).includes(selected))!;
  const tasks: readonly TaskId[] = category.tasks;
  const [Icon, still] = previews[selected];
  const fleet = fleetPresets[selected];

  function focus(anchor: number | null) {
    setCamera(previous => ({ anchor, revision: previous.revision + 1 }));
  }

  function choose(id: TaskId) {
    setSelected(id);
    focus(null);
  }

  function cycle(direction: number) {
    const next = (tasks.indexOf(selected) + direction + tasks.length) % tasks.length;
    choose(tasks[next]);
    return tasks[next];
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!direction) return;
    event.preventDefault();
    const next = cycle(direction);
    event.currentTarget.querySelector<HTMLButtonElement>(`button[data-scene="${next}"]`)?.focus();
  }

  return <main className="base-screen" data-tab={tab} aria-label={appName}>
    <header className="base-bar" data-tauri-drag-region>
      <div className="base-brand" data-tauri-drag-region><span className="base-mark"><Sprout size={21} strokeWidth={1.7} /></span><b>{appName}</b></div>
      <nav className="base-nav" aria-label="工作区">
        <button aria-label="作业大厅" aria-current={tab === 'home' ? 'page' : undefined} onClick={() => switchTab('home')}>
          <LayoutGrid size={16} /><span>作业大厅</span></button>
        <button aria-label="机器人训练" aria-current={tab === 'training' ? 'page' : undefined} onClick={() => switchTab('training')}>
          <CircuitBoard size={17} /><span>机器人训练</span></button>
      </nav>
      <WindowControls />
    </header>
    {tab === 'training' ? children : <div className="lobby" data-site={selected} data-theme={category.color}>
      <Viewport key={`preview:${selected}`} site={scene} config={config} snapshot={null} selected={null} showPlan={false}
        preview={{ point: camera.anchor === null ? null : points[camera.anchor], revision: camera.revision,
          poster: still ? asset(`scenarios/${still}.webp`) : undefined }} />
      <div className="lobby-light" aria-hidden="true" />

      <section className="lobby-brief" aria-labelledby="lobby-mission" key={`brief:${selected}`}>
        <header><span className="lobby-emblem"><Icon size={17} strokeWidth={1.8} /></span><h1 id="lobby-mission">{scene.name}</h1></header>
        <p>{scene.description}</p>
        <div className="lobby-fleet" role="group" aria-label={`预设编队 ${describeFleet(fleet)}`}><FleetCount fleet={fleet} names /></div>
        <div className="lobby-actions">
          <button type="button" className="lobby-launch" onClick={() => enter(selected)}>{opened && current === selected ? '继续任务' : '进入场景'}<ArrowRight size={17} /></button>
          {current !== selected && <button type="button" className="lobby-resume" onClick={() => enter()}>
            <ArrowLeft size={15} />{opened ? '继续' : '当前任务'} · {getSite(current).name}
          </button>}
        </div>
      </section>

      <aside className="lobby-map" aria-label="作业地图">
        <header><h2>作业地图</h2><button type="button" aria-label="复位预览视角" title="复位预览视角" onClick={() => focus(null)}>
          <LocateFixed size={16} /></button></header>
        <FieldChart site={scene} points={points} active={camera.anchor} choose={focus} />
      </aside>

      <section className="lobby-dock" aria-label="选择任务">
        <div className="lobby-dock-tools">
          <div className="lobby-categories" role="group" aria-label="任务类型">
            {categories.map(group => <button type="button" key={group.name} aria-pressed={category === group}
              onClick={() => { if (category !== group) choose(group.tasks[0]); }}><group.icon size={15} /><span>{group.name}</span></button>)}
          </div>
          <div className="lobby-arrows">
            <button type="button" onClick={() => cycle(-1)} aria-label="上一个场景" title="上一个场景"><ChevronLeft size={19} /></button>
            <button type="button" onClick={() => cycle(1)} aria-label="下一个场景" title="下一个场景"><ChevronRight size={19} /></button>
          </div>
        </div>
        <div className="lobby-scenes" role="group" aria-label="任务场景" onKeyDown={navigate}>
          {tasks.map(id => {
            const [SceneIcon] = previews[id];
            return <button type="button" key={id} data-scene={id} aria-pressed={selected === id} onClick={() => choose(id)}>
              <SceneIcon size={19} strokeWidth={1.75} /><b>{getSite(id).name}</b></button>;
          })}
        </div>
      </section>
    </div>}
  </main>;
}
