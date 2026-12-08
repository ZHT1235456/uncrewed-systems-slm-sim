import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
  badge?: string;
}

interface Props<T extends string | number> {
  ariaLabel: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  direction?: 'up' | 'down';
  align?: 'left' | 'right';
  mono?: boolean;
}

export function GlassSelect<T extends string | number>({
  ariaLabel, value, options, onChange, direction = 'up', align = 'left', mono = true,
}: Props<T>) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const current = options.find(opt => opt.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  return <div ref={root} className={`glass-select${open ? ' open' : ''}`} data-dir={direction} data-align={align}>
    <button type="button" className={`glass-select-trigger${mono ? ' mono' : ''}`}
      role="combobox" aria-label={ariaLabel} aria-expanded={open} aria-haspopup="listbox"
      onClick={() => setOpen(v => !v)}>
      <span>{current?.label ?? ''}</span>
      <ChevronDown size={13} strokeWidth={2.2} />
    </button>
    {open && <div className="glass-select-menu overlay-card" role="listbox" aria-label={ariaLabel}>
      {options.map(opt => {
        const active = opt.value === value;
        return <button type="button" key={String(opt.value)} role="option" aria-selected={active}
          className={`glass-select-option${active ? ' selected' : ''}${mono ? ' mono' : ''}`}
          onClick={() => { onChange(opt.value); setOpen(false); }}>
          <span className="glass-select-label">{opt.label}</span>
          {opt.badge && <small className="glass-select-badge">{opt.badge}</small>}
          {active && <Check size={13} strokeWidth={2.4} className="glass-select-check" />}
        </button>;
      })}
    </div>}
  </div>;
}
