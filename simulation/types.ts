export type EcoTask = 'orchard' | 'grazing' | 'woodland' | 'ricefish' | 'mulberry';
export type LandTask = 'farm' | 'mountain' | 'windfarm' | 'pasture' | EcoTask;
export type EcoPolicy = 'habitat' | 'quick';
export type TaskId = 'survey' | 'sample' | 'inspect' | 'ecology' | 'debris' | 'flow' | 'energy' | 'recovery' | 'airmail' | 'freight' | LandTask;
export type WaterPlatform = 'uav' | 'usv';
export type LandPlatform = 'uav' | 'ugv' | 'dog';
export type Platform = WaterPlatform | LandPlatform;
export type MissionPlatform = Platform | 'both' | 'airCar' | 'airDog' | 'ground' | 'land';
export type Fleet = Record<WaterPlatform, number> & Partial<Record<'ugv' | 'dog', number>>;
export type Priority = 'low' | 'normal' | 'high';
export type Diagnosis = 'nominal' | 'energy' | 'link' | 'sensor';
export type Controller = 'feedback' | 'lqr';
export type Planner = 'astar' | 'direct';
export type RunState = 'ready' | 'running' | 'paused' | 'completed' | 'failed';
export type Phase = 'transit' | 'observe' | 'work' | 'search' | 'intercept' | 'load' | 'deliver' | 'wait' | 'hold' | 'return' | 'complete' | 'abort';

export interface Point { x: number; z: number }
export interface Island extends Point { radius: number; height: number; built?: boolean }
export interface Environment {
  wind: number;
  wave: number;
  current: number;
  direction: number;
  light: number;
  weather: 'clear' | 'fog' | 'rain';
  communication: 'ok' | 'intermittent' | 'lost';
  noise: number;
}
export interface Mission {
  task: TaskId;
  platform: MissionPlatform;
  count: number;
  priority: Priority;
  returnHome: boolean;
  diagnosis: Diagnosis;
}
export interface LanguageState { battery: number; link: 'ok' | 'lost'; sensor: 'ok' | 'degraded'; wind: 'calm' | 'windy' }

export interface MissionInterpretation {
  instruction: string;
  contextSite?: TaskId;
  state: LanguageState;
  proposed: Mission;
  elapsedMs: number;
  source: { kind: 'model'; version: string; parameters: number } | { kind: 'rules' };
  confidence?: Partial<Record<keyof Mission, number>>;
}
export interface Site {
  id: TaskId;
  code: string;
  name: string;
  location: string;
  category: string;
  description: string;
  method: string;
  metric: string;
  islands: Island[];
  anchors: Point[];
  home: Record<WaterPlatform, Point>;
  environment: Environment;
  mission: Mission;
}
export interface RunConfig {
  site: TaskId;
  title: string;
  seed: number;
  environment: Environment;
  mission: Mission;
  planner: Planner;
  controller: Controller;
  controllerGain: number;
  customTargets?: Point[];
  interpretation?: MissionInterpretation;
  fleet?: Fleet;
  ecoPolicy?: EcoPolicy;
  spray?: 'selective' | 'off';
}
export interface Reading {
  t: number;
  platform: Platform;
  vehicleId?: string;
  x: number;
  z: number;
  height: number;
  speed: number;
  energyWh: number;
  battery: number;
  error: number;
  control: number;
  controlMs: number;
  linked: boolean;
  phase?: Phase;
  spraying?: boolean;
}
export interface Vehicle<P extends Platform = Platform> {
  id: string;
  platform: P;
  x: number; z: number; y: number;
  yaw: number; pitch: number; roll: number;
  vx: number; vz: number; vy: number;
  surge: number; sway: number; yawRate: number;
  speed: number; battery: number; energyWh: number;
  phase: Phase;
  linked: boolean;
  error: number;
  control: number;
  distance: number;
  completed: number;
  total: number;
  path: Point[];
  trail: Point[];
  spraying?: boolean;
}
export interface LogEntry { t: number; level: 'info' | 'warn' | 'error'; text: string }

export type FloatKind = 'bottle' | 'float' | 'crate' | 'timber';
export interface FloatingObject extends Point {
  id: number;
  kind: FloatKind;
  yaw: number;
  status: 'unseen' | 'located' | 'verified';
}
export interface FloatingFrame { t: number; objects: FloatingObject[] }

export interface Cargo {
  id: number;
  pickup: Point;
  destination: Point;
  status: 'waiting' | 'loaded' | 'delivered';
  carrier: string | null;
  loadedAt?: number;
}

export interface SurveyLine {
  id: number;
  start: Point;
  end: Point;
  kind: 'air-survey' | 'sounding' | 'current';
}

export interface MissionObservation extends Point {
  t: number;
  target: number;
  platform: Platform;
  vehicleId?: string;
  kind: SurveyLine['kind'] | 'water-sample' | 'surface-photo' | 'inspection' | 'wetland' | 'detection' | 'verification' | 'reserve' | 'recovery' | 'pickup' | 'delivery' |
    'crop-scan' | 'row-seeding' | 'forest-photo' | 'trail-check' | 'blade-check' | 'tower-check' | 'land-delivery' |
    'crop-spray' | 'forest-delivery' | 'feed-delivery' | 'forage-delivery' | 'ridge-carry' |
    'flower-seed' | 'orchard-watch' | 'orchard-spray' | 'orchard-cargo' |
    'clover-seed' | 'pasture-feed' | 'rest-paddock' |
    'woodland-cargo' | 'tree-plant' |
    'fish-feed' | 'open-sluice' |
    'carry-leaves' | 'return-silt' | 'pond-supply';
  value?: number;
  samples?: number;
}
export interface Metrics {
  completed: number;
  targets: number;
  distance: number;
  rmse: number;
  maxError: number;
  finalError: number;
  controlVariation: number;
  energyWh: number;
  controlMs: number;
  planningMs: number;
  plannedDistance: number;
  recoverySeconds: number;
  collisions: number;
  constraintRatio: number;
  minReserve: number;
  domainValue: number | null;
  fleetSeparation?: number;
}
export interface Snapshot {
  status: RunState;
  time: number;
  step: number;
  vehicles: Vehicle[];
  logs: LogEntry[];
  metrics: Metrics;
  goals: Point[];
  flow: Point;
  lines: SurveyLine[];
  floating: FloatingObject[];
  cargo: Cargo[];
  observations: MissionObservation[];
  landPlan?: LandPlanSummary;
  ecology?: EcoFrame;
}
export interface EcoIndicator {
  name: string;
  unit: '%' | 'kg';
  value: number;
}
export interface EcoFrame {
  t: number;
  day: number;
  days: number;
  score: number;
  targetScore: number;
  indicators: EcoIndicator[];
  habitats: number[];
  activePlot: number;
}
export interface LandPlanSummary {
  jobs: { id: number; point: Point; kind: MissionObservation['kind']; vehicleId: string }[];
  scheduledSeconds: number;
  baselineSeconds: number;
  routeMeters: number;
  rows?: number;
  headlandTurns?: number;
  baselineTurns?: number;
  steepestGrade?: number;
  ecologyComparison?: { policy: EcoPolicy; seconds: number; score: number; indicators: EcoIndicator[] }[];
}
export interface Experiment {
  id: string;
  config: RunConfig;
  state: 'completed' | 'failed';
  time: number;
  recordedAt: string;
  metrics: Metrics;
  readings: Reading[];
  logs: LogEntry[];
  engineVersion?: string;
  floatingFrames?: FloatingFrame[];
  observations?: MissionObservation[];
  landPlan?: LandPlanSummary;
  landCargo?: Cargo[];
  ecologyFrames?: EcoFrame[];
}
