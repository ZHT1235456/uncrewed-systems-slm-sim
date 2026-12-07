import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';

export const number = (value: number | null | undefined, digits = 2) => Number.isFinite(value) ? value!.toFixed(digits) : '—';
export const percent = (value: number | null | undefined) => Number.isFinite(value) ? `${(value! * 100).toFixed(1)}%` : '—';
export const clockText = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${(seconds % 60).toFixed(1).padStart(4, '0')}`;

export function Heading({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{actions && <div className="heading-actions">{actions}</div>}</div>;
}

export function Status({ children, kind = 'quiet' }: { children: ReactNode; kind?: 'quiet' | 'good' | 'amber' | 'bad' }) {
  return <span className={`status ${kind}`}><i />{children}</span>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <p className="notice error" role="alert">{children}</p> : null;
}

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className={`modal${wide ? ' wide' : ''}`} aria-label={title} onCancel={onClose}>
    <header><h2>{title}</h2><button className="plain square" aria-label="关闭" onClick={onClose}><X size={19} /></button></header>
    <div className="modal-content">{children}</div>
  </dialog>;
}

export type ChartSeries = { label: string; color: string; points: { x: number; y: number }[] };

export function Plot({ series, title, xLabel = '时间 / s', yLabel }: { series: ChartSeries[]; title: string; xLabel?: string; yLabel: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const hasData = series.some(trace => trace.points.length > 0);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const ctx = element.getContext('2d');
    if (!ctx) return;
    function draw() {
      if (!ctx || !element) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const w = element.clientWidth, h = element.clientHeight;
      element.width = w * ratio;
      element.height = h * ratio;
      ctx.scale(ratio, ratio);
      const frame = { x: 50, y: 24, w: Math.max(20, w - 68), h: h - 62 };
      const all = series.flatMap(trace => trace.points);
      if (!all.length) return;
      const minX = Math.min(...all.map(point => point.x), 0), maxX = Math.max(...all.map(point => point.x), minX + 1);
      const minY = Math.min(...all.map(point => point.y), 0), maxY = Math.max(...all.map(point => point.y), minY + 0.02);
      const pointOnPlot = (p: { x: number; y: number }) => [frame.x + (p.x - minX) / (maxX - minX) * frame.w,
        frame.y + frame.h - (p.y - minY) / (maxY - minY) * frame.h] as const;
      ctx.font = '11px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#516a78';
      ctx.strokeStyle = '#d5e3e9';
      ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        const [x, y] = pointOnPlot({ x: minX + (maxX - minX) * i / 4, y: minY + (maxY - minY) * i / 4 });
        ctx.beginPath(); ctx.moveTo(frame.x, y); ctx.lineTo(frame.x + frame.w, y); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x, frame.y); ctx.lineTo(x, frame.y + frame.h); ctx.stroke();
        ctx.textAlign = 'right'; ctx.fillText((minY + (maxY - minY) * i / 4).toFixed(maxY < 2 ? 2 : 1), frame.x - 8, y + 3);
        ctx.textAlign = 'center'; ctx.fillText((minX + (maxX - minX) * i / 4).toFixed(maxX < 12 ? 1 : 0), x, frame.y + frame.h + 17);
      }
      ctx.textAlign = 'left'; ctx.fillText(yLabel, 8, 14);
      ctx.textAlign = 'right'; ctx.fillText(xLabel, frame.x + frame.w, h - 5);
      for (const trace of series) {
        ctx.strokeStyle = trace.color;
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        trace.points.forEach((p, i) => i ? ctx.lineTo(...pointOnPlot(p)) : ctx.moveTo(...pointOnPlot(p)));
        ctx.stroke();
      }
    }
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    draw();
    return () => observer.disconnect();
  }, [series, xLabel, yLabel]);
  return <section className="plot panel"><header><h3>{title}</h3><div className="plot-legend">{series.map(trace => <span key={trace.label}><i style={{ background: trace.color }} />{trace.label}</span>)}</div></header>
    {hasData ? <canvas ref={canvas} role="img" aria-label={`${title}，${xLabel} 与 ${yLabel}`} /> : <div className="plot-empty">运行后显示实测序列</div>}</section>;
}
