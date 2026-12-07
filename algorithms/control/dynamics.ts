import type { Controller, Environment, Point, Vehicle } from '../../simulation/types';
import { clamp, wrap } from '../planning/routes';

export interface Command {
  target: Point;
  maxSpeed: number;
  stop: boolean;
  height: number;
}

export interface Disturbance {
  flow: Point;
  wind: Point;
  wave: number;
  waveSlope: number;
  measure: Point;
}

export function disturbance(e: Environment, t: number, phase: number, noiseX = 0, noiseZ = 0): Disturbance {
  const direction = e.direction * Math.PI / 180;
  const strength = e.current * (1 + 0.16 * Math.sin(t * 0.12 + phase));
  return { flow: { x: Math.sin(direction) * strength, z: Math.cos(direction) * strength },
    wind: { x: e.wind * (0.06 + 0.025 * Math.sin(t * 0.8 + phase)), z: e.wind * 0.03 * Math.cos(t * 0.43 + phase) },
    wave: e.wave * Math.sin(t * 1.8 + phase), waveSlope: e.wave * Math.cos(t * 1.8 + phase),
    measure: { x: noiseX * e.noise, z: noiseZ * e.noise } };
}

export function integrate(v: Vehicle, u: Command, d: Disturbance, dt: number, controller: Controller, gain: number) {
  const dx = u.target.x - v.x - d.measure.x;
  const dz = u.target.z - v.z - d.measure.z;
  const remaining = Math.hypot(dx, dz);
  const range = Math.max(remaining, 1e-6);
  if (v.platform === 'uav') {
    const positionGain = controller === 'lqr' ? Math.sqrt(1.6) : 0.84;
    const velocityGain = controller === 'lqr' ? Math.sqrt(1.15 + 2 * positionGain) : 1.38;
    const horizontalLimit = u.maxSpeed * velocityGain / positionGain;
    const scale = Math.min(1, horizontalLimit / range);
    const ax = clamp(gain * (positionGain * dx * scale - velocityGain * v.vx), -4.5, 4.5);
    const az = clamp(gain * (positionGain * dz * scale - velocityGain * v.vz), -4.5, 4.5);
    const ay = clamp(1.5 * (u.height - v.y) - 1.8 * v.vy, -3.8, 3.8);
    v.vx += (ax + d.wind.x - 0.12 * v.vx) * dt;
    v.vz += (az + d.wind.z - 0.12 * v.vz) * dt;
    v.vy += ay * dt;
    v.y = Math.max(2, v.y + v.vy * dt);
    if (remaining > 2) v.yaw = wrap(v.yaw + clamp(wrap(Math.atan2(dx, dz) - v.yaw) * 2, -2, 2) * dt);
    v.roll = (ax * Math.cos(v.yaw) - az * Math.sin(v.yaw)) * 0.076;
    v.pitch = (ax * Math.sin(v.yaw) + az * Math.cos(v.yaw)) * 0.076;
    v.control = clamp(Math.hypot(ax, az, ay) / 7.5, 0, 1);
  } else {
    const speed = Math.min(u.maxSpeed, u.stop ? remaining * 0.60 : Math.max(1.7, remaining * 0.75));
    const desiredX = dx / range * speed - d.flow.x * 0.82;
    const desiredZ = dz / range * speed - d.flow.z * 0.82;
    const angle = wrap(Math.atan2(desiredX, desiredZ) - v.yaw);
    const desiredSpeed = Math.min(u.maxSpeed, Math.hypot(desiredX, desiredZ)) * Math.max(0, Math.cos(angle));
    const thrust = clamp((desiredSpeed - v.surge) * 1.48 + 0.22 * desiredSpeed + 0.075 * desiredSpeed ** 2, -2.2, 3.1);
    const kp = controller === 'lqr' ? 2.35 : 1.52;
    const kd = controller === 'lqr' ? 1.8 : 1.12;
    const turn = clamp(gain * (kp * angle - kd * v.yawRate), -1.55, 1.55);
    v.yawRate = clamp(v.yawRate + (turn - 0.82 * v.yawRate) * dt, -1.10, 1.10);
    v.yaw = wrap(v.yaw + v.yawRate * dt);
    v.surge += (thrust - 0.22 * v.surge - 0.075 * Math.abs(v.surge) * v.surge) * dt;
    v.sway += (-0.34 * v.yawRate * v.surge - 1.15 * v.sway + 0.10 * d.waveSlope) * dt;
    v.vx = v.surge * Math.sin(v.yaw) + v.sway * Math.cos(v.yaw) + d.flow.x;
    v.vz = v.surge * Math.cos(v.yaw) - v.sway * Math.sin(v.yaw) + d.flow.z;
    v.y = Math.max(-0.12, d.wave * 0.19);
    v.pitch = d.waveSlope * 0.09;
    v.roll = d.wave * 0.12 + v.yawRate * v.surge * 0.02;
    v.control = clamp(Math.hypot(thrust / 3.1, turn / 1.55) / Math.SQRT2, 0, 1);
  }
  v.x += v.vx * dt;
  v.z += v.vz * dt;
  v.speed = Math.hypot(v.vx, v.vz);
  v.distance += v.speed * dt;
  const powerWatts = v.platform === 'uav' ? 140 + 85 * v.control ** 2 : 26 + 74 * v.control ** 2;
  const wh = powerWatts * dt / 3600;
  v.energyWh += wh;
  v.battery = Math.max(0, v.battery - wh / (v.platform === 'uav' ? 34 : 10) * 100);
}
