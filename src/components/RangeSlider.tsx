import React from 'react';

interface RangeSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  decimals?: number;
  onChange: (value: number) => void;
  helperText?: string;
  disabled?: boolean;
}

export const RangeSlider: React.FC<RangeSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  decimals = 0,
  onChange,
  helperText,
  disabled = false,
}) => {
  const clamped = Math.min(max, Math.max(min, value));
  const percent = max > min ? ((clamped - min) / (max - min)) * 100 : 0;

  return (
    <div className={`space-y-1.5 ${disabled ? 'opacity-50 pointer-events-none' : ''}`}>
      <div className="flex items-baseline justify-between gap-2">
        <label className="text-xs font-semibold text-slate-800 leading-snug">
          {label}
        </label>
        <span className="font-mono tabular-nums text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md whitespace-nowrap shrink-0">
          {clamped.toFixed(decimals)}
          {unit ? ` ${unit}` : ''}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={clamped}
        disabled={disabled}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="sci-slider"
        style={{
          background: `linear-gradient(to right, #059669 0%, #059669 ${percent}%, #d1fae5 ${percent}%, #d1fae5 100%)`,
        }}
        aria-label={label}
      />
      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
        <span>
          {min}
          {unit ? ` ${unit}` : ''}
        </span>
        {helperText && <span className="font-sans text-[11px] text-slate-500 truncate px-1">{helperText}</span>}
        <span>
          {max}
          {unit ? ` ${unit}` : ''}
        </span>
      </div>
    </div>
  );
};
