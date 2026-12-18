import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  AudioWaveform,
  CheckCircle2,
  Music,
  ShieldAlert,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { InstrumentPreset, Language, SoundMode } from '../types';
import { DECIBEL_PRESETS, getText } from '../i18n';
import { RangeSlider } from './RangeSlider';
import { StudioSoundSynth } from '../utils/audio';

interface Module3MusicalSoundProps {
  lang: Language;
  resetSignal: number;
}

function formatScientificIntensity(db: number): string {
  // I = 10^(-12) * 10^(db/10) = 10^(db/10 - 12)
  const expFloat = db / 10 - 12;
  const exponent = Math.floor(expFloat);
  const mantissa = Math.pow(10, expFloat - exponent);
  return `${mantissa.toFixed(2)} × 10^${exponent}`;
}

export const Module3MusicalSound: React.FC<Module3MusicalSoundProps> = ({ lang, resetSignal }) => {
  const t = getText(lang);

  const [soundMode, setSoundMode] = useState<SoundMode>('musical');
  const [preset, setPreset] = useState<InstrumentPreset>('flute');
  const [decibels, setDecibels] = useState<number>(62);
  const [f0, setF0] = useState<number>(262); // Middle C (Hz)
  const [h2, setH2] = useState<number>(38); // %
  const [h3, setH3] = useState<number>(14); // %
  const [isAudioPlaying, setIsAudioPlaying] = useState<boolean>(false);

  const synthRef = useRef<StudioSoundSynth | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Normalized amplitude (0.12 .. 1.0) derived from decibel range (20..135 dB)
  const amplitudeNorm = useMemo(() => {
    return Math.min(1, Math.max(0.12, (decibels - 15) / 120));
  }, [decibels]);

  // Global reset
  useEffect(() => {
    if (resetSignal === 0) return;
    setSoundMode('musical');
    setPreset('flute');
    setDecibels(62);
    setF0(262);
    setH2(38);
    setH3(14);
    setIsAudioPlaying(false);
    synthRef.current?.stop();
  }, [resetSignal]);

  // Ensure Web Audio stops cleanly on unmount
  useEffect(() => {
    synthRef.current = new StudioSoundSynth();
    return () => {
      synthRef.current?.stop();
    };
  }, []);

  // Live-update synth parameters while audio preview is playing
  useEffect(() => {
    if (!synthRef.current) return;
    if (isAudioPlaying) {
      synthRef.current.start({
        mode: soundMode,
        f0,
        amplitude: amplitudeNorm,
        h2: h2 / 100,
        h3: h3 / 100,
      });
    } else {
      synthRef.current.stop();
    }
  }, [isAudioPlaying, soundMode, f0, amplitudeNorm, h2, h3]);

  const applyInstrumentPreset = (p: InstrumentPreset) => {
    setSoundMode('musical');
    setPreset(p);
    if (p === 'tuningFork') {
      setH2(0);
      setH3(0);
      setF0(440);
    } else if (p === 'flute') {
      setH2(38);
      setH3(14);
      setF0(523);
    } else {
      // Violin / Guitar rich harmonics
      setH2(75);
      setH3(55);
      setF0(294);
    }
  };

  // Safety classification
  const safety = useMemo(() => {
    if (decibels <= 60) {
      return {
        tier: 'safe' as const,
        title: t.safetySafeTitle,
        desc: t.safetySafeDesc,
        boxClass: 'bg-emerald-50 border-emerald-300 text-emerald-950',
        iconColor: 'text-emerald-600',
        Icon: CheckCircle2,
      };
    }
    if (decibels <= 85) {
      return {
        tier: 'caution' as const,
        title: t.safetyCautionTitle,
        desc: t.safetyCautionDesc,
        boxClass: 'bg-amber-50 border-amber-300 text-amber-950',
        iconColor: 'text-amber-600',
        Icon: AlertTriangle,
      };
    }
    if (decibels < 120) {
      return {
        tier: 'harmful' as const,
        title: t.safetyHarmfulTitle,
        desc: t.safetyHarmfulDesc,
        boxClass: 'bg-rose-50 border-rose-300 text-rose-950',
        iconColor: 'text-rose-600',
        Icon: ShieldAlert,
      };
    }
    return {
      tier: 'pain' as const,
      title: t.safetyPainTitle,
      desc: t.safetyPainDesc,
      boxClass: 'bg-rose-100 border-rose-400 text-rose-950',
      iconColor: 'text-rose-700',
      Icon: AlertOctagon,
    };
  }, [decibels, t]);

  // Ref for 60 FPS canvas loop
  const stateRef = useRef({
    soundMode,
    decibels,
    amplitudeNorm,
    f0,
    h2,
    h3,
    t,
  });

  stateRef.current = {
    soundMode,
    decibels,
    amplitudeNorm,
    f0,
    h2,
    h3,
    t,
  };

  // 60 FPS Split Oscilloscope + Calibrated Decibel Meter Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let width = container.clientWidth || 720;
    let height = container.clientHeight || 540;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      if (!container || !canvas) return;
      width = Math.max(320, container.clientWidth);
      height = Math.max(470, container.clientHeight);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    // Pre-generate deterministic chaotic noise ring buffer for smooth 60 FPS scrolling
    const noiseLen = 512;
    const noiseBuf = new Float32Array(noiseLen);
    for (let i = 0; i < noiseLen; i++) {
      // Mix jagged impulses & inharmonic interference
      const raw =
        Math.sin(i * 0.73) * 0.35 +
        Math.cos(i * 1.91) * 0.28 +
        Math.sin(i * 4.37) * 0.25 +
        (Math.random() * 2 - 1) * 0.78;
      noiseBuf[i] = Math.max(-1.25, Math.min(1.25, raw));
    }

    let animatedDb = stateRef.current.decibels;

    const render = (now: number) => {
      const s = stateRef.current;
      const timeSec = now * 0.001;

      // Smoothly track target dB + slight live acoustic jitter
      const jitter =
        s.soundMode === 'noise'
          ? Math.sin(timeSec * 19) * 2.1 + Math.cos(timeSec * 31) * 1.4
          : Math.sin(timeSec * 5.2) * 0.45;
      animatedDb += (s.decibels + jitter - animatedDb) * 0.14;
      const clampedDisplayDb = Math.max(0, Math.min(140, animatedDb));

      ctx.save();
      ctx.scale(dpr, dpr);

      // Clear background
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, width, height);

      // ================================================================
      // TOP HALF: REAL-TIME HARMONIC WAVEFORM OSCILLOSCOPE (~56% height)
      // ================================================================
      const oscPad = 14;
      const oscTop = oscPad;
      const oscH = Math.round(height * 0.54);
      const oscW = width - oscPad * 2;
      const oscMidY = oscTop + oscH * 0.54;

      // Precision dark navy lab oscilloscope viewport
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(oscPad, oscTop, oscW, oscH, 12);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#1e293b';
      ctx.stroke();
      ctx.clip();

      // Subtle phosphor engineering grid
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
      ctx.lineWidth = 1;
      const vDivs = 10;
      const hDivs = 6;
      for (let i = 1; i < vDivs; i++) {
        const gx = oscPad + (i / vDivs) * oscW;
        ctx.beginPath();
        ctx.moveTo(gx, oscTop);
        ctx.lineTo(gx, oscTop + oscH);
        ctx.stroke();
      }
      for (let j = 1; j < hDivs; j++) {
        const gy = oscTop + (j / hDivs) * oscH;
        ctx.beginPath();
        ctx.moveTo(oscPad, gy);
        ctx.lineTo(oscPad + oscW, gy);
        ctx.stroke();
      }

      // Zero equilibrium axis
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(oscPad, oscMidY);
      ctx.lineTo(oscPad + oscW, oscMidY);
      ctx.stroke();

      // Oscilloscope header inside screen
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 12px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(s.t.oscTitle, oscPad + 14, oscTop + 22);

      // Mode badge right side of oscilloscope header
      const modeTag = s.soundMode === 'musical' ? s.t.typeMusical : s.t.typeNoise;
      ctx.font = '700 11px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
      const tagW = ctx.measureText(modeTag).width + 18;
      ctx.fillStyle = s.soundMode === 'musical' ? 'rgba(16, 185, 129, 0.18)' : 'rgba(244, 63, 94, 0.22)';
      ctx.strokeStyle = s.soundMode === 'musical' ? '#10b981' : '#f43f5e';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(oscPad + oscW - tagW - 12, oscTop + 9, tagW, 22, 11);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = s.soundMode === 'musical' ? '#6ee7b7' : '#fda4af';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(modeTag, oscPad + oscW - tagW / 2 - 12, oscTop + 20);

      const maxAmpPx = oscH * 0.34 * s.amplitudeNorm;
      const plotLeft = oscPad + 16;
      const plotRight = oscPad + oscW - 16;
      const plotW = plotRight - plotLeft;

      if (s.soundMode === 'musical') {
        // Window displays 12 milliseconds across the oscilloscope width
        const windowMs = 12;
        const h2Ratio = s.h2 / 100;
        const h3Ratio = s.h3 / 100;
        const normDiv = 1 + h2Ratio * 0.65 + h3Ratio * 0.45;
        const phaseShift = timeSec * 5.5;

        // Optional faint component overtone traces (2f0 & 3f0)
        if (h2Ratio > 0.04) {
          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          for (let px = 0; px <= plotW; px += 3) {
            const tMs = (px / plotW) * windowMs;
            const rad = 2 * Math.PI * (s.f0 * 2) * (tMs / 1000) - phaseShift * 2;
            const y = oscMidY - (Math.sin(rad) * h2Ratio * 0.65 * maxAmpPx) / normDiv;
            if (px === 0) ctx.moveTo(plotLeft + px, y);
            else ctx.lineTo(plotLeft + px, y);
          }
          ctx.stroke();
          ctx.restore();
        }

        if (h3Ratio > 0.04) {
          ctx.save();
          ctx.setLineDash([3, 4]);
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.42)';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          for (let px = 0; px <= plotW; px += 3) {
            const tMs = (px / plotW) * windowMs;
            const rad = 2 * Math.PI * (s.f0 * 3) * (tMs / 1000) - phaseShift * 3;
            const y = oscMidY - (Math.sin(rad) * h3Ratio * 0.45 * maxAmpPx) / normDiv;
            if (px === 0) ctx.moveTo(plotLeft + px, y);
            else ctx.lineTo(plotLeft + px, y);
          }
          ctx.stroke();
          ctx.restore();
        }

        // Primary Composite Musical Waveform (Crisp Emerald)
        ctx.save();
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 2.8;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let px = 0; px <= plotW; px += 2) {
          const tMs = (px / plotW) * windowMs;
          const tSecPlot = tMs / 1000;
          const y1 = Math.sin(2 * Math.PI * s.f0 * tSecPlot - phaseShift);
          const y2 = h2Ratio * 0.65 * Math.sin(2 * Math.PI * (s.f0 * 2) * tSecPlot - phaseShift * 2);
          const y3 = h3Ratio * 0.45 * Math.sin(2 * Math.PI * (s.f0 * 3) * tSecPlot - phaseShift * 3);
          const composite = (y1 + y2 + y3) / normDiv;
          const py = oscMidY - composite * maxAmpPx;
          if (px === 0) ctx.moveTo(plotLeft + px, py);
          else ctx.lineTo(plotLeft + px, py);
        }
        ctx.stroke();
        ctx.restore();

        // Amplitude indicator bracket on left
        ctx.save();
        const ax = plotLeft + 10;
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(ax, oscMidY);
        ctx.lineTo(ax, oscMidY - maxAmpPx);
        ctx.moveTo(ax - 4, oscMidY - maxAmpPx);
        ctx.lineTo(ax + 4, oscMidY - maxAmpPx);
        ctx.stroke();
        ctx.fillStyle = '#7dd3fc';
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`A (${s.decibels} dB)`, ax + 7, oscMidY - maxAmpPx + 4);
        ctx.restore();

        // Time axis scale footer inside oscilloscope
        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText('0 ms', plotLeft, oscTop + oscH - 10);
        ctx.textAlign = 'center';
        ctx.fillText(`f₀ = ${s.f0} Hz · T = ${(1000 / s.f0).toFixed(2)} ms`, oscPad + oscW / 2, oscTop + oscH - 10);
        ctx.textAlign = 'right';
        ctx.fillText('12 ms', plotRight, oscTop + oscH - 10);
      } else {
        // NOISE MODE: Jagged, Chaotic, Non-Periodic Spikes
        ctx.save();
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 2.1;
        ctx.lineJoin = 'miter';
        ctx.beginPath();
        const scrollIdx = Math.floor(timeSec * 95);
        const stepPx = 3;
        for (let px = 0; px <= plotW; px += stepPx) {
          const sampleIdx = (Math.floor(px / stepPx) + scrollIdx) % noiseLen;
          const spike =
            noiseBuf[sampleIdx] * 0.72 +
            Math.sin(px * 0.37 + timeSec * 41) * 0.28 +
            (sampleIdx % 17 === 0 ? (sampleIdx % 34 === 0 ? 0.45 : -0.45) : 0);
          const py = oscMidY - spike * maxAmpPx * 0.96;
          if (px === 0) ctx.moveTo(plotLeft + px, py);
          else ctx.lineTo(plotLeft + px, py);
        }
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = '#fda4af';
        ctx.font = '600 10.5px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(s.t.noiseSummary, oscPad + oscW / 2, oscTop + oscH - 12);
      }

      ctx.restore(); // end oscilloscope clip

      // ================================================================
      // BOTTOM HALF: CALIBRATED DECIBEL (dB) SOUND POLLUTION GAUGE
      // ================================================================
      const gaugeTop = oscTop + oscH + 14;
      const gaugeH = height - gaugeTop - oscPad;

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(oscPad, gaugeTop, oscW, gaugeH, 12);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#bae6fd';
      ctx.stroke();

      // Gauge Header & Large Live dB Readout
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 12.5px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(s.t.dbGaugeTitle, oscPad + 16, gaugeTop + 26);

      const dbColor =
        clampedDisplayDb <= 60 ? '#059669' : clampedDisplayDb <= 85 ? '#d97706' : '#e11d48';
      ctx.fillStyle = dbColor;
      ctx.font = '700 22px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(clampedDisplayDb)} dB`, oscPad + oscW - 18, gaugeTop + 28);

      // Calibrated Bar Coordinates (0 dB -> 140 dB)
      const barLeft = oscPad + 22;
      const barRight = oscPad + oscW - 22;
      const barW = barRight - barLeft;
      const barY = gaugeTop + Math.max(54, gaugeH * 0.34);
      const barH = 30;
      const dbToX = (dbVal: number) => barLeft + (dbVal / 140) * barW;

      // Zone background segments (Safe 0-60, Caution 60-85, Harmful 85-140)
      const x60 = dbToX(60);
      const x85 = dbToX(85);
      const x120 = dbToX(120);

      // Soft tinted zone tracks
      ctx.fillStyle = '#d1fae5';
      ctx.fillRect(barLeft, barY, x60 - barLeft, barH);
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(x60, barY, x85 - x60, barH);
      ctx.fillStyle = '#ffe4e6';
      ctx.fillRect(x85, barY, barRight - x85, barH);

      // Active Filled Bar with Segmented LED/Scientific Gradient
      const activeX = dbToX(clampedDisplayDb);
      const fillGrad = ctx.createLinearGradient(barLeft, 0, barRight, 0);
      fillGrad.addColorStop(0, '#10b981');
      fillGrad.addColorStop(60 / 140, '#059669');
      fillGrad.addColorStop(61 / 140, '#0ea5e9');
      fillGrad.addColorStop(85 / 140, '#f59e0b');
      fillGrad.addColorStop(86 / 140, '#f43f5e');
      fillGrad.addColorStop(1, '#be123c');

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(barLeft, barY, barW, barH, 8);
      ctx.clip();
      ctx.fillStyle = fillGrad;
      ctx.fillRect(barLeft, barY, Math.max(0, activeX - barLeft), barH);

      // Subtle vertical segment dividers for precision instrument feel
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 1.5;
      for (let d = 5; d < 140; d += 5) {
        const sx = dbToX(d);
        ctx.beginPath();
        ctx.moveTo(sx, barY);
        ctx.lineTo(sx, barY + barH);
        ctx.stroke();
      }
      ctx.restore();

      // Bar outer frame
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(barLeft, barY, barW, barH, 8);
      ctx.stroke();

      // Animated Indicator Needle Pointer
      ctx.save();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.moveTo(activeX, barY - 2);
      ctx.lineTo(activeX - 6, barY - 11);
      ctx.lineTo(activeX + 6, barY - 11);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(activeX, barY - 2);
      ctx.lineTo(activeX, barY + barH + 3);
      ctx.stroke();
      ctx.restore();

      // Pain threshold 120 dB marker line
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = '#be123c';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x120, barY - 6);
      ctx.lineTo(x120, barY + barH + 14);
      ctx.stroke();
      ctx.restore();

      // Tick labels every 20 dB (0, 20, 40, 60, 80, 100, 120, 140)
      ctx.fillStyle = '#475569';
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      for (let d = 0; d <= 140; d += 20) {
        const tx = dbToX(d);
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(tx, barY + barH);
        ctx.lineTo(tx, barY + barH + 5);
        ctx.stroke();
        ctx.fillText(`${d}`, tx, barY + barH + 17);
      }

      // Zone Labels neatly placed below tick axis
      const zoneLabelY = barY + barH + 38;
      ctx.font = '700 10.5px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';

      ctx.fillStyle = '#047857';
      ctx.textAlign = 'center';
      ctx.fillText(s.t.zoneSafe, (barLeft + x60) / 2, zoneLabelY);

      ctx.fillStyle = '#b45309';
      ctx.fillText(s.t.zoneCaution, (x60 + x85) / 2, zoneLabelY);

      ctx.fillStyle = '#be123c';
      ctx.fillText(s.t.zoneHarmful, (x85 + barRight) / 2, zoneLabelY);

      // Pain Threshold callout near 120 dB
      if (gaugeH > 135) {
        ctx.fillStyle = '#9f1239';
        ctx.font = '600 10px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`▲ ${s.t.painThreshold}`, barRight, zoneLabelY + 18);
      }

      ctx.restore();

      ctx.restore();
      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(animId);
      ro.disconnect();
    };
  }, []);

  const SafetyIcon = safety.Icon;

  return (
    <div className="flex flex-col lg:flex-row gap-3.5 w-full items-stretch">
      {/* LEFT VERTICAL SIDEBAR */}
      <aside className="w-full lg:w-[288px] xl:w-[300px] shrink-0 bg-white/95 border border-sky-200 shadow-sm rounded-2xl p-3.5 flex flex-col gap-3.5">
        <div className="border-b border-sky-100 pb-2.5">
          <h2 className="text-sm font-bold text-slate-950">{t.m3ControlsTitle}</h2>
        </div>

        {/* Sound Type Switcher (Musical vs Noise) */}
        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-slate-700 block">{t.soundTypeLabel}</span>
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-sky-50 border border-sky-200 rounded-xl">
            <button
              type="button"
              onClick={() => setSoundMode('musical')}
              className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                soundMode === 'musical'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-white/70'
              }`}
            >
              <Music className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.typeMusical}</span>
            </button>
            <button
              type="button"
              onClick={() => setSoundMode('noise')}
              className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                soundMode === 'noise'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-white/70'
              }`}
            >
              <AudioWaveform className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.typeNoise}</span>
            </button>
          </div>
        </div>

        {/* Instrument Timbre Preset Selector */}
        {soundMode === 'musical' && (
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-slate-700 block">{t.timbrePresetLabel}</span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'tuningFork' as InstrumentPreset, label: t.presetFork },
                  { id: 'flute' as InstrumentPreset, label: t.presetFlute },
                  { id: 'violin' as InstrumentPreset, label: t.presetViolin },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => applyInstrumentPreset(item.id)}
                  className={`px-2 py-2 rounded-xl text-[11px] font-semibold border transition-colors cursor-pointer truncate ${
                    preset === item.id
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                      : 'bg-white border-sky-200 text-slate-700 hover:bg-sky-50'
                  }`}
                  title={item.label}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Volume-Safe Web Audio Preview Button */}
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => setIsAudioPlaying((v) => !v)}
            className={`w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-bold text-sm shadow-sm transition-all cursor-pointer ${
              isAudioPlaying
                ? 'bg-slate-900 hover:bg-slate-800 text-white'
                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
            }`}
          >
            {isAudioPlaying ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            <span>{isAudioPlaying ? t.stopAudio : t.playAudio}</span>
          </button>
          <p className="text-[10.5px] text-slate-500 text-center">{t.audioSafeNote}</p>
        </div>

        {/* Sliders */}
        <div className="space-y-3.5 pt-2 border-t border-sky-100">
          <RangeSlider
            label={t.loudnessAmp}
            value={decibels}
            min={20}
            max={135}
            step={1}
            unit="dB"
            onChange={setDecibels}
          />
          <RangeSlider
            label={t.pitchFreq}
            value={f0}
            min={110}
            max={880}
            step={2}
            unit="Hz"
            onChange={setF0}
          />
          <RangeSlider
            label={t.harmonic2}
            value={h2}
            min={0}
            max={100}
            step={1}
            unit="%"
            disabled={soundMode === 'noise'}
            onChange={setH2}
          />
          <RangeSlider
            label={t.harmonic3}
            value={h3}
            min={0}
            max={100}
            step={1}
            unit="%"
            disabled={soundMode === 'noise'}
            onChange={setH3}
          />
        </div>

        {/* Environment Decibel Presets */}
        <div className="space-y-1.5 pt-2 border-t border-sky-100">
          <span className="text-xs font-semibold text-slate-800 block">{t.envPresetsLabel}</span>
          <div className="grid grid-cols-1 gap-1.5">
            {DECIBEL_PRESETS.map((p) => {
              const isSelected = Math.abs(decibels - p.db) <= 2 && soundMode === p.mode;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setDecibels(p.db);
                    setSoundMode(p.mode);
                  }}
                  className={`flex items-center justify-between px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                      : 'bg-sky-50/40 border-sky-100 text-slate-700 hover:bg-sky-50 hover:border-sky-200'
                  }`}
                >
                  <span className="truncate">{lang === 'bn' ? p.labelBn : p.labelEn}</span>
                  <span
                    className={`font-mono tabular-nums text-[11px] font-bold ml-2 shrink-0 ${
                      p.db <= 60 ? 'text-emerald-700' : p.db <= 85 ? 'text-amber-700' : 'text-rose-600'
                    }`}
                  >
                    {p.db} dB
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      {/* CENTER CANVAS STAGE (Enlarged viewport) */}
      <section className="flex-1 min-w-0 bg-white/95 border border-sky-200 shadow-sm rounded-2xl p-2.5 flex flex-col">
        <div
          ref={containerRef}
          className="relative flex-1 min-h-[540px] lg:min-h-[640px] xl:h-[calc(100vh-116px)] w-full rounded-xl overflow-hidden border border-sky-100"
        >
          <canvas ref={canvasRef} className="block w-full h-full" />
        </div>
      </section>

      {/* RIGHT TELEMETRY PANEL */}
      <aside className="w-full lg:w-[288px] xl:w-[304px] shrink-0 bg-white/95 border border-sky-200 shadow-sm rounded-2xl p-3.5 flex flex-col gap-3.5">
        <div className="border-b border-sky-100 pb-2.5">
          <h2 className="text-sm font-bold text-slate-950">{t.m3TelemetryTitle}</h2>
        </div>

        {/* Hearing Safety Status Badge */}
        <div className={`rounded-xl border p-3 flex items-start gap-2.5 ${safety.boxClass}`}>
          <SafetyIcon className={`w-5 h-5 shrink-0 mt-0.5 ${safety.iconColor}`} />
          <div>
            <div className="text-[11px] font-semibold opacity-75">{t.hearingSafety}</div>
            <p className="text-xs font-bold mt-0.5">{safety.title}</p>
            <p className="text-[11.5px] mt-1 leading-relaxed opacity-90">{safety.desc}</p>
          </div>
        </div>

        {/* Decibel & Sound Intensity Telemetry */}
        <div className="grid grid-cols-1 gap-2.5">
          <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-3 flex items-baseline justify-between">
            <span className="text-xs font-semibold text-slate-700">{t.decibelLevel}</span>
            <span
              className={`font-mono tabular-nums text-xl font-bold ${
                decibels <= 60 ? 'text-emerald-700' : decibels <= 85 ? 'text-amber-700' : 'text-rose-600'
              }`}
            >
              {decibels} <span className="text-xs">dB</span>
            </span>
          </div>

          <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-3">
            <div className="text-xs font-semibold text-slate-700">{t.soundIntensity}</div>
            <div className="font-mono tabular-nums text-base font-bold text-slate-950 mt-1">
              {formatScientificIntensity(decibels)}{' '}
              <span className="text-xs font-medium text-slate-500">W/m²</span>
            </div>
            <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-1">
              β = 10 · log₁₀(I / 10⁻¹²)
            </div>
          </div>
        </div>

        {/* Harmonic Frequency Breakdown */}
        <div className="bg-slate-50 border border-sky-200 rounded-xl p-3 space-y-2">
          <div className="flex items-baseline justify-between text-xs">
            <span className="font-semibold text-slate-700">{t.fundamentalFreq}</span>
            <span className="font-mono tabular-nums font-bold text-emerald-700">{f0} Hz</span>
          </div>
          <div className="flex items-baseline justify-between text-xs">
            <span className="font-semibold text-slate-700">{t.overtonesFreq}</span>
            <span className="font-mono tabular-nums font-bold text-sky-900">
              {f0 * 2} Hz, {f0 * 3} Hz
            </span>
          </div>
          <div className="flex items-baseline justify-between text-xs">
            <span className="font-semibold text-slate-700">{t.wavePeriod}</span>
            <span className="font-mono tabular-nums font-bold text-slate-900">
              {(1000 / f0).toFixed(2)} ms
            </span>
          </div>
        </div>

        {/* 3 Characteristics of Musical Sound Summary */}
        <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-3 space-y-1.5 mt-auto">
          <div className="text-xs font-bold text-emerald-950">{t.musicalCharacteristics}</div>
          <ul className="space-y-1 text-xs text-slate-800">
            <li className="font-medium">{t.charLoudness}</li>
            <li className="font-medium">{t.charPitch}</li>
            <li className="font-medium">{t.charTimbre}</li>
          </ul>
        </div>
      </aside>
    </div>
  );
};
