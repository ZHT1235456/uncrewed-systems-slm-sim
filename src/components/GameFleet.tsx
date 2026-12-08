import { Anchor, Navigation2, PawPrint, Truck } from 'lucide-react';
import { fleetEntries } from '../../simulation/fleet';
import type { Fleet } from '../../simulation/types';

const equipment = {
  uav: { icon: Navigation2, unit: '架', name: '无人机' },
  usv: { icon: Anchor, unit: '艘', name: '无人艇' },
  ugv: { icon: Truck, unit: '辆', name: '无人车' },
  dog: { icon: PawPrint, unit: '只', name: '机器狗' },
};

export function FleetCount({ fleet, compact = false, names = false }: { fleet: Fleet; compact?: boolean; names?: boolean }) {
  return fleetEntries(fleet).map(({ platform, count }) => {
    const { icon: Icon, unit, name } = equipment[platform];
    return <span key={platform} aria-label={`${count}${unit}${name}`} title={name}>
      <Icon size={compact ? 13 : 16} /><b>{count}</b>{!compact && <small>{names ? unit + name : unit}</small>}
    </span>;
  });
}

export function describeFleet(fleet: Fleet) {
  return fleetEntries(fleet).map(({ platform, count }) => {
    const { unit, name } = equipment[platform];
    return `${count}${unit}${name}`;
  }).join('、');
}
