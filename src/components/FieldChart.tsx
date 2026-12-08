import { useEffect, useRef } from 'react';
import { airmailGround } from '../../simulation/airmail';
import { isLandTask, landMap, terrainHeight } from '../../simulation/land';
import { X_LIMIT, Z_LIMIT } from '../../simulation/sites';
import type { Point, Site } from '../../simulation/types';

const chartWidth = 270;
const chartHeight = 146;

export function chartPoints(site: Site): Point[] {
  return site.anchors.filter((point, i, anchors) => anchors.findIndex(p => p.x === point.x && p.z === point.z) === i);
}

function drawChart(ctx: CanvasRenderingContext2D, site: Site, scale: number) {
  const land = isLandTask(site.id) ? landMap(site.id) : null;
  const project = (p: Point) => [chartWidth / 2 + p.x * scale, chartHeight / 2 + p.z * scale] as const;
  const relief = new Float32Array(chartWidth * chartHeight);
  let low = Infinity;
  let high = -Infinity;
  for (let y = 0; y < chartHeight; y++) for (let x = 0; x < chartWidth; x++) {
    const p = { x: (x - chartWidth / 2) / scale, z: (y - chartHeight / 2) / scale };
    const value = land ? terrainHeight(land.id, p) : site.id === 'airmail' ? airmailGround(p) :
      site.islands.reduce((h, island) => Math.max(h, island.height * (1 - Math.hypot(island.x - p.x, island.z - p.z) / island.radius)), 0);
    relief[y * chartWidth + x] = value;
    low = Math.min(low, value);
    high = Math.max(high, value);
  }

  const image = ctx.createImageData(chartWidth, chartHeight);
  const range = Math.max(10, high - low);
  for (let y = 0; y < chartHeight; y++) for (let x = 0; x < chartWidth; x++) {
    const i = y * chartWidth + x;
    const z = relief[i];
    const elevation = Math.max(0, (z - low) / range);
    const line = Math.floor(9 * elevation) !== Math.floor(9 * (relief[i - (x ? 1 : 0)] - low) / range) ||
      Math.floor(9 * elevation) !== Math.floor(9 * (relief[i - (y ? chartWidth : 0)] - low) / range);
    const tint = Math.min(1, elevation * .67 + (line ? .29 : 0));
    image.data.set(!land && z <= 0 ? [186, 214, 213, 255] :
      [224 - tint * 102, 233 - tint * 75, 206 - tint * 99, 255], i * 4);
  }
  ctx.putImageData(image, 0, 0);

  if (land) {
    for (const plot of land.plots) {
      const [x, y] = project({ x: plot.x - plot.width / 2, z: plot.z - plot.depth / 2 });
      ctx.fillStyle = '#a5b870a0';
      ctx.fillRect(x, y, plot.width * scale, plot.depth * scale);
      ctx.strokeStyle = '#66825483';
      ctx.strokeRect(x, y, plot.width * scale, plot.depth * scale);
    }
    for (const pool of land.pools ?? []) {
      const [x, y] = project({ x: pool.x - pool.width / 2, z: pool.z - pool.depth / 2 });
      ctx.fillStyle = site.id === 'ricefish' ? '#9ab869' : '#84b8ba';
      ctx.fillRect(x, y, pool.width * scale, pool.depth * scale);
      if (site.id === 'ricefish') {
        ctx.fillStyle = '#81b3b3';
        ctx.fillRect(x + (pool.width - 16) * scale, y, 16 * scale, pool.depth * scale);
      }
      ctx.strokeStyle = '#547f69';
      ctx.strokeRect(x, y, pool.width * scale, pool.depth * scale);
    }
    for (const road of land.roads) {
      ctx.beginPath();
      road.forEach((point, i) => {
        const [x, y] = project(point);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.strokeStyle = '#fbf9d8d9';
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
  }

  ctx.strokeStyle = '#355e581f';
  ctx.lineWidth = 1;
  for (let x = 18.5; x < chartWidth; x += 25) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, chartHeight); ctx.stroke();
  }
  for (let y = 12.5; y < chartHeight; y += 25) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(chartWidth, y); ctx.stroke();
  }
}

export function FieldChart({ site, points, active, choose }: { site: Site; points: Point[]; active: number | null; choose: (index: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const land = isLandTask(site.id) ? landMap(site.id) : null;
  const scale = Math.min((chartWidth - 18) / (land?.width ?? X_LIMIT * 2.45), (chartHeight - 15) / (land?.depth ?? Z_LIMIT * 2.45));

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (ctx) drawChart(ctx, site, scale);
  }, [site, scale]);

  const meters = [500, 200, 100, 50, 20].find(distance => distance * scale < 57) ?? 10;
  return <div className="field-chart" role="group" aria-label="定位作业点">
    <canvas ref={canvas} width={chartWidth} height={chartHeight} aria-hidden="true" />
    <div className="field-chart-north" aria-hidden="true"><b>北</b><span /></div>
    {points.map((point, i) => <button type="button" key={i} title={`定位作业点 ${i + 1}`} aria-label={`定位作业点 ${i + 1}`}
      aria-pressed={i === active} onClick={() => choose(i)} style={{ left: `${50 + 100 * point.x * scale / chartWidth}%`,
        top: `${50 + 100 * point.z * scale / chartHeight}%` }}>{i + 1}</button>)}
    <div className="field-chart-scale" aria-hidden="true" style={{ width: `${100 * meters * scale / chartWidth}%` }}>
      <span />{meters} m
    </div>
  </div>;
}
