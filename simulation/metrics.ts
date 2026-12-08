import type { Metrics } from './types';

export const ENGINE_VERSION = '4.0';
export const initialMetrics = (): Metrics => ({
  completed: 0, targets: 0, distance: 0, rmse: 0, maxError: 0, finalError: 0,
  controlVariation: 0, energyWh: 0, controlMs: 0, planningMs: 0, plannedDistance: 0, recoverySeconds: 0,
  collisions: 0, constraintRatio: 1, minReserve: 100, domainValue: null,
});
