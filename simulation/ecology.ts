import type { EcoFrame, EcoIndicator, EcoTask, Environment, MissionObservation, RunConfig, TaskId } from './types';

export const ecoTasks = ['orchard', 'grazing', 'woodland', 'ricefish', 'mulberry'] as const;
const ecoIds = new Set<TaskId>(ecoTasks);
export const isEcoTask = (id: TaskId): id is EcoTask => ecoIds.has(id);

const stages: Record<EcoTask, { days: number; target: number }> = {
  orchard: { days: 14, target: 65 }, grazing: { days: 18, target: 65 },
  woodland: { days: 90, target: 75 }, ricefish: { days: 12, target: 69 }, mulberry: { days: 16, target: 81 },
};

type Orchard = { flowers: number; bees: number; pests: number; fruit: number; drift: number };
type Grazing = { grass: number; clover: number; nitrogen: number; feed: number; restUntil: number };
type Woodland = { cover: number; roots: number; alive: number; planted: number; nursery: number };
type RiceFish = { shade: number; oxygen: number; fish: number; pests: number; feed: number; gate: number };
type Mulberry = { leaves: number; litter: number; compost: number; reused: number; pond: number; surplus: number };
type World =
  | { kind: 'orchard'; plots: Orchard[] }
  | { kind: 'grazing'; plots: Grazing[] }
  | { kind: 'woodland'; plots: Woodland[] }
  | { kind: 'ricefish'; plots: RiceFish[] }
  | { kind: 'mulberry'; plots: Mulberry[] };

const unit = (n: number) => Math.max(0, Math.min(1, n));
const mean = <T>(plots: T[], value: (plot: T) => number) => plots.reduce((sum, p) => sum + value(p), 0) / plots.length;
const percent = (name: string, value: number): EcoIndicator => ({ name, unit: '%', value: Math.round(unit(value) * 100) });
const kilos = (name: string, value: number): EcoIndicator => ({ name, unit: 'kg', value: Math.round(value * 10) / 10 });

function noise(seed: number, n: number) {
  let value = (seed ^ Math.imul(n + 1, 0x45d9f3b)) >>> 0;
  value = Math.imul(value ^ value >>> 16, 0x45d9f3b) >>> 0;
  return (value ^ value >>> 16) >>> 0;
}

export function orchardPests(seed: number, plot: number) {
  return .29 + .52 * (noise(seed, plot + 25) / 4294967295);
}

function initialize(kind: EcoTask, seed: number, size: number): World {
  const make = <T>(item: (index: number, variation: number) => T) =>
    Array.from({ length: size }, (_, index) => item(index, noise(seed, index) / 4294967295));
  switch (kind) {
    case 'orchard': return { kind, plots: make((i, n) => ({ flowers: .38 + n * .26, bees: .48 + n * .2,
      pests: orchardPests(seed, i), fruit: .25 + .15 * n, drift: 0 })) };
    case 'grazing': return { kind, plots: make((i, n) => ({ grass: .38 + n * .47, clover: .2 + .12 * n,
      nitrogen: .29 + .16 * n, feed: .26, restUntil: i === 3 ? 4 : 0 })) };
    case 'woodland': return { kind, plots: make((_, n) => ({ cover: .44 + n * .28, roots: .27 + .17 * n, alive: .75, planted: 0, nursery: 0 })) };
    case 'ricefish': return { kind, plots: make((_, n) => ({ shade: .41 + n * .21, oxygen: .50 + .16 * n, fish: .60 + n * .15,
      pests: .46 + .14 * n, feed: .19, gate: .16 + .12 * n })) };
    case 'mulberry': return { kind, plots: make((_, n) => ({ leaves: 11 + 7 * n, litter: 3 + 3 * n, compost: 5 + 2 * n,
      reused: 0, pond: .69 + .1 * n, surplus: 0 })) };
  }
}

export function ecoWind(environment: Environment, seconds: number) {
  const gust = .43 + .11 * Math.sin(seconds * .078) + .64 * (.5 + .5 * Math.cos(seconds * Math.PI / 29));
  return environment.wind * gust;
}

export function ecoWindHeading(environment: Environment, seconds: number) {
  return (environment.direction + 25 * Math.sin(seconds * .025) + 360) % 360;
}

export function orchardCrosswind(environment: Environment, seconds: number) {
  return ecoWind(environment, seconds) * Math.abs(Math.sin(ecoWindHeading(environment, seconds) * Math.PI / 180));
}

export function orchardStart(environment: Environment, seconds: number) {
  let wait = 0;
  const limit = Math.max(1.1, environment.wind * .54);
  while (wait < 52 && orchardCrosswind(environment, seconds + wait) > limit) wait += 2;
  return seconds + wait;
}

export function ecologyHorizon(workSeconds: number) {
  return workSeconds + Math.max(18, Math.min(80, workSeconds * .16));
}

export class Ecology {
  private readonly world: World;
  private readonly habitat: boolean;
  private readonly seed: number;
  private readonly environment: Environment;
  private lastDay = 0;
  private activePlot = 0;
  changed = true;

  constructor(kind: EcoTask, config: RunConfig, plotCount: number) {
    this.world = initialize(kind, config.seed, plotCount);
    this.seed = config.seed;
    this.environment = config.environment;
    this.habitat = config.ecoPolicy !== 'quick';
  }

  private update() {
    const day = this.lastDay;
    const season = noise(this.seed, day + 405) / 4294967295;
    const wet = this.environment.weather === 'rain';
    const world = this.world;
    switch (world.kind) {
      case 'orchard':
        world.plots.forEach(p => {
          p.drift *= .83;
          p.flowers = unit(p.flowers + .022 * (1 - p.flowers) - .06 * p.drift);
          p.bees = unit(p.bees + (p.flowers - p.bees) * .17 - p.drift * .09);
          p.pests = unit(p.pests + (.021 + season * .028) * (1 - p.pests));
          p.fruit = unit(p.fruit + .115 * p.bees * (1 - p.pests * .73) * (1 - p.fruit));
        });
        break;
      case 'grazing': {
        const available = world.plots.map((p, index) => ({ ...p, index })).filter(p => p.restUntil <= day);
        const picked = (this.habitat ? available.toSorted((a, b) => (b.grass - b.feed * .03) - (a.grass - a.feed * .03)) :
          available.toSorted((a, b) => (a.index - day + world.plots.length * 4) % world.plots.length -
            (b.index - day + world.plots.length * 4) % world.plots.length)).at(0);
        this.activePlot = picked?.index ?? -1;
        world.plots.forEach((p, i) => {
          const bite = i === this.activePlot ? Math.max(.02, .15 - .26 * p.feed) : 0;
          p.feed = Math.max(0, p.feed - (bite ? .032 : .012));
          p.clover = unit(p.clover + .016 * (1 - p.clover) - .40 * bite * Math.max(0, .7 - p.grass));
          p.nitrogen = unit(p.nitrogen + p.clover * .041 - .016 * p.grass + bite * .067);
          p.grass = unit(p.grass + (.045 + .061 * p.nitrogen + (wet ? .014 : 0)) * (1 - p.grass) - bite);
        });
        break;
      }
      case 'woodland':
        world.plots.forEach(p => {
          const rain = wet ? .72 : .21 + .36 * season;
          p.cover = unit(p.cover + .013 * p.planted * p.alive - rain * .007 * (1 - p.cover));
          p.roots = unit(p.roots + .032 * (p.cover + p.nursery * .22 - p.roots));
          p.alive = unit(p.alive + .007 * p.nursery - .017 * (1 - p.roots) * (1.18 - p.cover));
          p.nursery *= .985;
        });
        break;
      case 'ricefish':
        world.plots.forEach(p => {
          const heat = .39 + .46 * season + (wet ? -.24 : .07);
          const demand = .042 * heat * (1 - .63 * p.shade) + .11 * Math.max(0, p.feed - .21);
          p.oxygen = unit(p.oxygen + .082 * p.gate * (1 - p.oxygen) - demand);
          p.fish = unit(p.fish + .037 * p.oxygen * Math.min(1, p.feed / .14) - .057 * Math.max(0, .58 - p.oxygen));
          p.pests = unit(p.pests + .034 * (1 - p.pests) - p.fish * .042 * p.pests);
          p.shade = unit(p.shade + .038 * (1 - p.shade) - .017 * p.pests);
          p.feed = Math.max(0, p.feed - .025);
        });
        break;
      case 'mulberry':
        world.plots.forEach(p => {
          p.leaves = Math.min(27, p.leaves + .43 + .29 * p.compost);
          p.compost *= .86;
          p.pond = unit(p.pond + .046 * (1 - p.pond) - .014 * p.surplus);
          p.surplus *= .71;
        });
        break;
    }
  }

  advance(elapsed: number, horizon: number) {
    const days = stages[this.world.kind].days;
    const through = Math.min(days, Math.floor(elapsed / Math.max(1, horizon) * days + 1e-7));
    while (this.lastDay < through) {
      this.lastDay++;
      this.update();
      this.changed = true;
    }
  }

  apply(kind: MissionObservation['kind'], index: number, amount = 1) {
    const world = this.world;
    switch (world.kind) {
      case 'orchard': {
        const p = world.plots[index];
        if (kind === 'flower-seed') p.flowers = unit(p.flowers + .31);
        if (kind === 'orchard-spray') {
          p.pests *= .39;
          p.drift += amount;
          p.bees = unit(p.bees - .51 * amount);
          for (const adjacent of [world.plots[index - 1], world.plots[index + 1]]) {
            if (adjacent) adjacent.drift += amount * .39;
          }
        }
        break;
      }
      case 'grazing': {
        const p = world.plots[index];
        if (kind === 'clover-seed') { p.clover = unit(p.clover + .21); p.nitrogen = unit(p.nitrogen + .09); }
        if (kind === 'pasture-feed') p.feed = unit(p.feed + .54);
        if (kind === 'rest-paddock') p.restUntil = this.lastDay + (this.habitat ? 11 : 4);
        break;
      }
      case 'woodland': {
        const p = world.plots[index];
        if (kind === 'woodland-cargo') p.nursery = unit(p.nursery + .64);
        if (kind === 'tree-plant') {
          p.planted = 1;
          p.alive = unit(.86 + .12 * p.nursery);
          p.cover = unit(p.cover - (this.habitat ? .045 : .16));
          p.roots = unit(p.roots + .20 * p.nursery);
        }
        break;
      }
      case 'ricefish': {
        const p = world.plots[index];
        if (kind === 'fish-feed') p.feed = unit(p.feed + (this.habitat ? .19 : .38));
        if (kind === 'open-sluice') { p.gate = 1; p.oxygen = unit(p.oxygen + .16); }
        break;
      }
      case 'mulberry': {
        const p = world.plots[index];
        if (kind === 'carry-leaves') {
          const mass = Math.min(p.leaves, 9);
          p.leaves -= mass;
          p.litter += mass * .38;
        }
        if (kind === 'pond-supply') {
          const mass = Math.min(p.litter, this.habitat ? 4.1 : 7.9);
          p.litter -= mass;
          p.reused += mass;
          p.surplus += Math.max(0, mass - 3.5);
          p.pond = unit(p.pond - .035 * Math.max(0, mass - 3.5));
          p.compost += mass * .43;
        }
        if (kind === 'return-silt') {
          const mass = Math.min(7.5, p.compost);
          p.compost -= mass;
          p.leaves = Math.min(27, p.leaves + .8 * mass);
          p.reused += mass;
          p.pond = unit(p.pond + .066);
        }
        break;
      }
    }
    this.changed = true;
  }

  frame(t: number): EcoFrame {
    const world = this.world;
    const { days, target } = stages[world.kind];
    let indicators: EcoIndicator[], quality: number, habitats: number[];
    switch (world.kind) {
      case 'orchard': {
        const bees = mean(world.plots, p => p.bees), fruit = mean(world.plots, p => p.fruit), pests = mean(world.plots, p => p.pests);
        const drift = mean(world.plots, p => p.drift);
        indicators = [percent('访花活跃', bees), percent('坐果进度', fruit), percent('虫害压力', pests), percent('花带受扰', drift)];
        quality = .44 * bees + .30 * fruit + .16 * (1 - pests) + .10 * (1 - drift);
        habitats = world.plots.map(p => p.flowers * (.6 + .4 * p.bees));
        break;
      }
      case 'grazing': {
        const grass = mean(world.plots, p => p.grass), clover = mean(world.plots, p => p.clover);
        const bare = mean(world.plots, p => Math.max(0, .59 - p.grass));
        indicators = [percent('牧草覆盖', grass), percent('白三叶比例', clover), percent('裸地', bare),
          percent('饲草余量', mean(world.plots, p => p.feed))];
        quality = .55 * grass + .22 * clover + .23 * (1 - bare);
        habitats = world.plots.map(p => p.grass);
        break;
      }
      case 'woodland': {
        const cover = mean(world.plots, p => p.cover), roots = mean(world.plots, p => p.roots);
        const replanted = world.plots.filter(p => p.planted > 0);
        const survival = replanted.length ? mean(replanted, p => p.alive) : 0;
        indicators = [percent('补植存活', survival), percent('林地覆盖', cover), percent('根系建立', roots)];
        quality = .39 * survival + .33 * cover + .28 * roots;
        habitats = world.plots.map(p => p.planted ? p.alive : .13 * p.cover);
        break;
      }
      case 'ricefish': {
        const oxygen = mean(world.plots, p => p.oxygen), fish = mean(world.plots, p => p.fish);
        const shade = mean(world.plots, p => p.shade), pests = mean(world.plots, p => p.pests);
        indicators = [percent('溶氧指数', oxygen), percent('鱼群活力', fish), percent('稻株遮阴', shade), percent('虫害压力', pests)];
        quality = .32 * oxygen + .38 * fish + .2 * shade + .10 * (1 - pests);
        habitats = world.plots.map(p => p.fish);
        break;
      }
      case 'mulberry': {
        const reused = mean(world.plots, p => p.reused), pond = mean(world.plots, p => p.pond);
        const leaves = mean(world.plots, p => p.leaves);
        indicators = [kilos('已回用物料', reused * world.plots.length), percent('塘水状态', pond), kilos('桑叶储备', leaves * world.plots.length)];
        quality = .65 * pond + .18 * unit(reused / 8) + .17 * unit(leaves / 19);
        habitats = world.plots.map(p => p.pond);
        break;
      }
    }
    this.changed = false;
    return { t, day: this.lastDay, days, indicators, score: Math.round(unit(quality) * 100), targetScore: target,
      habitats, activePlot: world.kind === 'grazing' ? this.activePlot : -1 };
  }
}
