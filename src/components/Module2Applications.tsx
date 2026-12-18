import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Cog,
  Eye,
  Layers,
  Pause,
  Play,
  RefreshCw,
  Scissors,
  Sparkles,
  Waves,
} from 'lucide-react';
import { AppViewMode, CleanerObject, Language } from '../types';
import { getText } from '../i18n';
import { RangeSlider } from './RangeSlider';
import { playSeismicThump } from '../utils/audio';

interface Module2ApplicationsProps {
  lang: Language;
  resetSignal: number;
}

interface GrimeParticle {
  // Normalized coordinates relative to object center (-1..1)
  nx: number;
  ny: number;
  radius: number;
  adhesion: number; // 0..1 remaining cling strength
  detached: boolean;
  vx: number;
  vy: number;
  alpha: number;
}

interface CavitationBubble {
  x: number;
  y: number;
  r: number;
  maxR: number;
  vy: number;
  age: number;
  life: number;
  imploded: boolean;
  shockAge: number;
}

interface SeismicPulse {
  active: boolean;
  completed: boolean;
  elapsedSec: number; // physical seconds
  maxTimeSec: number;
}

const LIQUID_SPEED = 1480; // m/s in water-based ultrasonic bath

function generateGrimeParticles(obj: CleanerObject): GrimeParticle[] {
  const particles: GrimeParticle[] = [];
  const total = 150;

  if (obj === 'gear') {
    for (let i = 0; i < total; i++) {
      // Distribute across teeth rim, gear web, and spokes
      const band = i % 3;
      const angle = (i / total) * Math.PI * 2 + (Math.sin(i * 12.7) * 0.12);
      const dist =
        band === 0
          ? 0.78 + (Math.abs(Math.sin(i * 4.3)) * 0.22) // teeth & outer rim
          : band === 1
            ? 0.42 + (Math.abs(Math.cos(i * 7.1)) * 0.34) // mid web
            : 0.16 + (Math.abs(Math.sin(i * 9.3)) * 0.24); // inner hub
      particles.push({
        nx: Math.cos(angle) * dist,
        ny: Math.sin(angle) * dist,
        radius: 1.9 + (i % 4) * 0.7,
        adhesion: 0.45 + ((i * 19) % 55) / 100,
        detached: false,
        vx: 0,
        vy: 0,
        alpha: 0.92,
      });
    }
  } else {
    // Surgical scalpel / forceps elongated silhouette
    for (let i = 0; i < total; i++) {
      const t = (i / total) * 2 - 1; // -1..1 along length
      const spreadY = Math.abs(t) > 0.55 ? 0.12 : 0.18;
      const ny = (Math.sin(i * 17.3) * spreadY);
      particles.push({
        nx: t * 0.95,
        ny,
        radius: 1.8 + (i % 4) * 0.65,
        adhesion: 0.45 + ((i * 23) % 55) / 100,
        detached: false,
        vx: 0,
        vy: 0,
        alpha: 0.92,
      });
    }
  }
  return particles;
}

export const Module2Applications: React.FC<Module2ApplicationsProps> = ({ lang, resetSignal }) => {
  const t = getText(lang);

  const [mode, setMode] = useState<AppViewMode>('seismic');

  // Seismic Survey states
  const [reservoirDepth, setReservoirDepth] = useState<number>(1250);
  const [rockVelocity, setRockVelocity] = useState<number>(3000);
  const [showMapOverlay, setShowMapOverlay] = useState<boolean>(true);
  const [seismicPhase, setSeismicPhase] = useState<'ready' | 'active' | 'done'>('ready');

  // Ultrasound Cleaner states
  const [ultraFreqKHz, setUltraFreqKHz] = useState<number>(40);
  const [ultraPower, setUltraPower] = useState<number>(78);
  const [cleanerRunning, setCleanerRunning] = useState<boolean>(true);
  const [cleanerObject, setCleanerObject] = useState<CleanerObject>('gear');
  const [cleaningPct, setCleaningPct] = useState<number>(0);
  const [bubbleCount, setBubbleCount] = useState<number>(0);

  // Canvas & simulation refs
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const seismicPulseRef = useRef<SeismicPulse>({
    active: false,
    completed: false,
    elapsedSec: 0,
    maxTimeSec: 1.5,
  });

  const grimeRef = useRef<GrimeParticle[]>(generateGrimeParticles('gear'));
  const bubblesRef = useRef<CavitationBubble[]>([]);

  // Reset on global reset
  useEffect(() => {
    if (resetSignal === 0) return;
    setMode('seismic');
    setReservoirDepth(1250);
    setRockVelocity(3000);
    setShowMapOverlay(true);
    setUltraFreqKHz(40);
    setUltraPower(78);
    setCleanerRunning(true);
    setCleanerObject('gear');
    grimeRef.current = generateGrimeParticles('gear');
    bubblesRef.current = [];
    setCleaningPct(0);
    seismicPulseRef.current = { active: false, completed: false, elapsedSec: 0, maxTimeSec: 1.5 };
    setSeismicPhase('ready');
  }, [resetSignal]);

  // Physics calculations for Seismic & Ultrasound
  const seismicCalc = useMemo(() => {
    const d1 = Math.round(reservoirDepth * 0.52); // Shale caprock top
    const d2 = reservoirDepth; // Gas/Oil reservoir top
    const d3 = Math.round(reservoirDepth * 1.48); // Bedrock top
    const v1 = rockVelocity * 0.85;
    const v2 = rockVelocity;
    const v3 = rockVelocity * 1.12;

    const t1 = (2 * d1) / v1;
    const t2 = (2 * d2) / v2;
    const t3 = (2 * d3) / v3;
    const computedDepth = (v2 * t2) / 2;

    return { d1, d2, d3, v1, v2, v3, t1, t2, t3, computedDepth };
  }, [reservoirDepth, rockVelocity]);

  const ultraCalc = useMemo(() => {
    const freqHz = ultraFreqKHz * 1000;
    const wavelengthMm = (LIQUID_SPEED / freqHz) * 1000;
    return { freqHz, wavelengthMm };
  }, [ultraFreqKHz]);

  const triggerSeismicPulse = useCallback(() => {
    playSeismicThump();
    seismicPulseRef.current = {
      active: true,
      completed: false,
      elapsedSec: 0,
      maxTimeSec: seismicCalc.t3 * 1.22,
    };
    setSeismicPhase('active');
  }, [seismicCalc.t3]);

  const handleResoil = useCallback(
    (objOverride?: CleanerObject) => {
      const target = objOverride ?? cleanerObject;
      grimeRef.current = generateGrimeParticles(target);
      setCleaningPct(0);
    },
    [cleanerObject]
  );

  // Auto-trigger seismic pulse briefly on entering Seismic mode
  useEffect(() => {
    if (mode === 'seismic') {
      const timer = window.setTimeout(() => {
        seismicPulseRef.current = {
          active: true,
          completed: false,
          elapsedSec: 0,
          maxTimeSec: seismicCalc.t3 * 1.22,
        };
        setSeismicPhase('active');
      }, 180);
      return () => window.clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Ref for latest props inside 60 FPS loop
  const stateRef = useRef({
    mode,
    reservoirDepth,
    rockVelocity,
    showMapOverlay,
    seismicCalc,
    ultraFreqKHz,
    ultraPower,
    cleanerRunning,
    cleanerObject,
    t,
  });

  stateRef.current = {
    mode,
    reservoirDepth,
    rockVelocity,
    showMapOverlay,
    seismicCalc,
    ultraFreqKHz,
    ultraPower,
    cleanerRunning,
    cleanerObject,
    t,
  };

  // 60 FPS Retina Canvas Render Loop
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
      height = Math.max(460, container.clientHeight);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let lastTs = performance.now();
    let uiSyncAccum = 0;

    // Helper: draw precision mechanical watch gear
    const drawWatchGear = (cx: number, cy: number, outerR: number, rotAngle: number, shineFactor: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rotAngle);

      const teeth = 16;
      const rootR = outerR * 0.84;
      const innerRimR = outerR * 0.66;
      const hubR = outerR * 0.28;

      // Metallic gradient gets brighter & cleaner as grime is removed
      const brassGrad = ctx.createLinearGradient(-outerR, -outerR, outerR, outerR);
      brassGrad.addColorStop(0, shineFactor > 0.7 ? '#fde68a' : '#d6c79c');
      brassGrad.addColorStop(0.45, shineFactor > 0.7 ? '#f59e0b' : '#b59a5b');
      brassGrad.addColorStop(1, shineFactor > 0.7 ? '#b45309' : '#78663d');

      ctx.beginPath();
      for (let i = 0; i < teeth; i++) {
        const a0 = (i / teeth) * Math.PI * 2;
        const a1 = a0 + (0.22 / teeth) * Math.PI * 2;
        const a2 = a0 + (0.48 / teeth) * Math.PI * 2;
        const a3 = a0 + (0.72 / teeth) * Math.PI * 2;
        if (i === 0) ctx.moveTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
        else ctx.lineTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
        ctx.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
        ctx.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
        ctx.lineTo(Math.cos(a3) * rootR, Math.sin(a3) * rootR);
      }
      ctx.closePath();
      ctx.fillStyle = brassGrad;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#78350f';
      ctx.stroke();

      // Cut out 5 radial spoke windows using tank water color
      ctx.fillStyle = 'rgba(224, 242, 254, 0.9)';
      const spokes = 5;
      for (let s = 0; s < spokes; s++) {
        const sa1 = (s / spokes) * Math.PI * 2 + 0.16;
        const sa2 = ((s + 1) / spokes) * Math.PI * 2 - 0.16;
        ctx.beginPath();
        ctx.arc(0, 0, innerRimR, sa1, sa2);
        ctx.arc(0, 0, hubR + 5, sa2, sa1, true);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(120, 53, 15, 0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Inner jewel & arbor hole
      ctx.beginPath();
      ctx.arc(0, 0, hubR * 0.42, 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fef3c7';
      ctx.stroke();

      ctx.restore();
    };

    // Helper: draw surgical instrument
    const drawSurgicalTool = (cx: number, cy: number, halfLen: number, shineFactor: number) => {
      ctx.save();
      ctx.translate(cx, cy);

      const steelGrad = ctx.createLinearGradient(-halfLen, -22, halfLen, 22);
      steelGrad.addColorStop(0, shineFactor > 0.7 ? '#f8fafc' : '#cbd5e1');
      steelGrad.addColorStop(0.5, shineFactor > 0.7 ? '#cbd5e1' : '#94a3b8');
      steelGrad.addColorStop(1, shineFactor > 0.7 ? '#94a3b8' : '#64748b');

      // Precision scalpel handle + fluted grip + tapered blade
      ctx.beginPath();
      ctx.moveTo(-halfLen, -14);
      ctx.lineTo(halfLen * 0.28, -12);
      ctx.lineTo(halfLen * 0.36, -18);
      ctx.quadraticCurveTo(halfLen * 0.84, -14, halfLen, 4);
      ctx.lineTo(halfLen * 0.36, 10);
      ctx.lineTo(halfLen * 0.28, 12);
      ctx.lineTo(-halfLen, 14);
      ctx.quadraticCurveTo(-halfLen - 12, 0, -halfLen, -14);
      ctx.closePath();
      ctx.fillStyle = steelGrad;
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Grip grooves
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.45)';
      ctx.lineWidth = 1.4;
      for (let gx = -halfLen * 0.78; gx < halfLen * 0.14; gx += 12) {
        ctx.beginPath();
        ctx.moveTo(gx, -9);
        ctx.lineTo(gx, 9);
        ctx.stroke();
      }
      ctx.restore();
    };

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      const s = stateRef.current;

      ctx.save();
      ctx.scale(dpr, dpr);

      // ================================================================
      // VIEW A: 3D SEISMIC SURVEY CROSS-SECTION + LIVE SEISMOGRAM
      // ================================================================
      if (s.mode === 'seismic') {
        const pulse = seismicPulseRef.current;
        if (pulse.active) {
          // Smooth visual progression (1 real second ≈ 0.36 physical seismic seconds)
          pulse.elapsedSec += dt * Math.max(0.28, pulse.maxTimeSec / 4.2);
          if (pulse.elapsedSec >= pulse.maxTimeSec) {
            pulse.elapsedSec = pulse.maxTimeSec;
            pulse.active = false;
            pulse.completed = true;
            setSeismicPhase('done');
          }
        }

        const seismoH = 104;
        const skyH = 98;
        const earthTop = skyH;
        const earthBottom = height - seismoH;
        const earthH = Math.max(210, earthBottom - earthTop);
        const side3DW = 26;
        const mainW = width - side3DW;

        // Sky backdrop
        const skyGrad = ctx.createLinearGradient(0, 0, 0, skyH);
        skyGrad.addColorStop(0, '#e0f2fe');
        skyGrad.addColorStop(1, '#f8fafc');
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, width, skyH);

        // Title watermark-free clean header pill on top-left
        ctx.fillStyle = '#0f172a';
        ctx.font = '700 12.5px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(s.t.seismicTitle, 16, 24);

        // Compute normalized Y positions for layers based on reservoirDepth (400..2400)
        const depthRatio = (s.reservoirDepth - 400) / 2000; // 0..1
        const yTopsoil = earthTop + earthH * 0.11;
        const yShale = earthTop + earthH * (0.24 + depthRatio * 0.16);
        const yReservoirTop = earthTop + earthH * (0.42 + depthRatio * 0.24);
        const yBedrock = Math.min(earthBottom - 26, earthTop + earthH * (0.68 + depthRatio * 0.18));

        // Helper for subtle anticlinal dome curve at reservoir trap
        const domeOffset = (x: number, amp: number) => {
          const norm = (x - mainW * 0.52) / (mainW * 0.24);
          return -amp * Math.exp(-norm * norm);
        };

        // 1. Topsoil
        ctx.fillStyle = '#d6d3d1';
        ctx.fillRect(0, earthTop, mainW, yTopsoil - earthTop);
        ctx.fillStyle = '#a8a29e';
        ctx.fillRect(mainW, earthTop, side3DW, yTopsoil - earthTop);

        // 2. Sandstone
        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.moveTo(0, yTopsoil);
        ctx.lineTo(mainW, yTopsoil);
        ctx.lineTo(mainW, yShale);
        for (let x = mainW; x >= 0; x -= 16) {
          ctx.lineTo(x, yShale + domeOffset(x, 18));
        }
        ctx.closePath();
        ctx.fill();

        // Sandstone 3D side
        ctx.fillStyle = '#d97706';
        ctx.globalAlpha = 0.4;
        ctx.fillRect(mainW, yTopsoil, side3DW, yShale - yTopsoil);
        ctx.globalAlpha = 1;

        // 3. Shale Caprock (impermeable dome)
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        for (let x = 0; x <= mainW; x += 16) {
          const y = yShale + domeOffset(x, 18);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        for (let x = mainW; x >= 0; x -= 16) {
          ctx.lineTo(x, yReservoirTop + domeOffset(x, 28));
        }
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#475569';
        ctx.fillRect(mainW, yShale, side3DW, yReservoirTop - yShale);

        // 4. Lower Sedimentary Matrix holding Gas & Oil
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        for (let x = 0; x <= mainW; x += 16) {
          const y = yReservoirTop + domeOffset(x, 28);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.lineTo(mainW, yBedrock);
        ctx.lineTo(0, yBedrock);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(mainW, yReservoirTop, side3DW, yBedrock - yReservoirTop);

        // 4a. Natural Gas Trap Pocket (Amber/Gold Dome)
        const domeCenterX = mainW * 0.52;
        const gasBaseY = yReservoirTop - 4;
        ctx.save();
        ctx.beginPath();
        for (let x = domeCenterX - mainW * 0.22; x <= domeCenterX + mainW * 0.22; x += 8) {
          const y = yReservoirTop + domeOffset(x, 28);
          if (x === domeCenterX - mainW * 0.22) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.lineTo(domeCenterX + mainW * 0.22, gasBaseY + 2);
        ctx.lineTo(domeCenterX - mainW * 0.22, gasBaseY + 2);
        ctx.closePath();
        const gasGrad = ctx.createLinearGradient(0, yReservoirTop - 30, 0, gasBaseY + 4);
        gasGrad.addColorStop(0, '#fbbf24');
        gasGrad.addColorStop(1, '#f59e0b');
        ctx.fillStyle = gasGrad;
        ctx.fill();
        ctx.restore();

        // 4b. Crude Oil Reservoir Lens directly beneath Gas Cap
        const oilBottomY = Math.min(yBedrock - 10, gasBaseY + 28);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(domeCenterX - mainW * 0.26, gasBaseY + 2);
        ctx.lineTo(domeCenterX + mainW * 0.26, gasBaseY + 2);
        ctx.quadraticCurveTo(domeCenterX, oilBottomY + 14, domeCenterX - mainW * 0.26, gasBaseY + 2);
        ctx.closePath();
        ctx.fillStyle = '#1e293b';
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();

        // 5. Deep Crystalline Bedrock
        ctx.fillStyle = '#334155';
        ctx.fillRect(0, yBedrock, mainW, earthBottom - yBedrock);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(mainW, yBedrock, side3DW, earthBottom - yBedrock);

        // Layer Boundary Lines
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, earthTop);
        ctx.lineTo(width, earthTop);
        ctx.moveTo(0, yBedrock);
        ctx.lineTo(width, yBedrock);
        ctx.stroke();

        // Reconstructed Map Highlight Overlay (when enabled and wave has reached/mapped)
        if (s.showMapOverlay && (pulse.completed || pulse.elapsedSec >= s.seismicCalc.t2 * 0.5)) {
          ctx.save();
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = '#10b981';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.ellipse(domeCenterX, gasBaseY + 4, mainW * 0.25, 28, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Layer Labels (left aligned, high contrast)
        const drawLayerTag = (x: number, y: number, label: string, darkBg: boolean) => {
          ctx.save();
          ctx.font = '600 10.5px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
          ctx.fillStyle = darkBg ? '#f8fafc' : '#0f172a';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, x, y);
          ctx.restore();
        };

        drawLayerTag(12, (earthTop + yTopsoil) / 2, s.t.layerTopsoil, false);
        drawLayerTag(12, (yTopsoil + yShale) / 2, s.t.layerSandstone, false);
        drawLayerTag(12, (yShale + yReservoirTop) / 2, s.t.layerShale, true);
        drawLayerTag(12, (yBedrock + earthBottom) / 2, s.t.layerBedrock, true);

        // Gas & Oil badges right on trap
        ctx.save();
        ctx.font = '700 10.5px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#78350f';
        ctx.fillText(s.t.layerGas, domeCenterX, gasBaseY - 9);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(s.t.layerOil, domeCenterX, gasBaseY + 15);
        ctx.restore();

        // Surface Equipment: Seismic Thumper Truck + 6 Geophones
        const truckX = mainW * 0.2;
        const truckY = earthTop;
        ctx.save();
        // Vibroseis truck body
        ctx.fillStyle = '#0284c7';
        ctx.beginPath();
        ctx.roundRect(truckX - 30, truckY - 28, 44, 19, 4);
        ctx.fill();
        ctx.fillStyle = '#0369a1';
        ctx.beginPath();
        ctx.roundRect(truckX + 14, truckY - 22, 16, 13, 3);
        ctx.fill();
        // Thumper plate under truck
        const thumping = pulse.active && pulse.elapsedSec < 0.14;
        ctx.fillStyle = thumping ? '#059669' : '#0f172a';
        ctx.fillRect(truckX - 16, truckY - (thumping ? 3 : 6), 24, 5);
        // Wheels
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(truckX - 20, truckY - 6, 6, 0, Math.PI * 2);
        ctx.arc(truckX + 18, truckY - 6, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Surface Geophones Array (G1..G6)
        const geoCount = 6;
        const geoXs: number[] = [];
        for (let g = 0; g < geoCount; g++) {
          const gx = mainW * (0.36 + g * 0.11);
          geoXs.push(gx);
        }
        // Telemetry wire connecting geophones
        ctx.strokeStyle = '#059669';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(truckX + 30, earthTop - 3);
        ctx.lineTo(geoXs[geoXs.length - 1], earthTop - 3);
        ctx.stroke();

        // Check if any reflected wave is currently hitting the surface
        const hit1 = Math.abs(pulse.elapsedSec - s.seismicCalc.t1) < 0.08;
        const hit2 = Math.abs(pulse.elapsedSec - s.seismicCalc.t2) < 0.08;
        const hit3 = Math.abs(pulse.elapsedSec - s.seismicCalc.t3) < 0.08;
        const geoLit = pulse.active && (hit1 || hit2 || hit3);

        geoXs.forEach((gx, idx) => {
          ctx.fillStyle = geoLit ? '#10b981' : '#0f172a';
          ctx.beginPath();
          ctx.moveTo(gx - 5, earthTop - 10);
          ctx.lineTo(gx + 5, earthTop - 10);
          ctx.lineTo(gx, earthTop + 2);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#475569';
          ctx.font = '700 9px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`G${idx + 1}`, gx, earthTop - 15);
        });

        // Animate Expanding Downward P-Wave & Upward Reflected Wavefronts
        if (pulse.active || pulse.completed) {
          const { t1, t2, t3 } = s.seismicCalc;
          const el = pulse.elapsedSec;
          const sourceX = truckX;
          const sourceY = earthTop;

          // Downward incident compressional front (Sky Blue)
          const halfT3 = t3 / 2;
          if (el <= halfT3 * 1.15) {
            const frac = el / halfT3;
            const radius = frac * (yBedrock - earthTop + 20);
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, earthTop, mainW, earthBottom - earthTop);
            ctx.clip();
            for (let k = 0; k < 2; k++) {
              const r = radius - k * 12;
              if (r > 0) {
                ctx.strokeStyle = k === 0 ? 'rgba(2, 132, 199, 0.92)' : 'rgba(14, 165, 233, 0.45)';
                ctx.lineWidth = k === 0 ? 3 : 1.8;
                ctx.beginPath();
                ctx.arc(sourceX, sourceY, r, 0.08, Math.PI - 0.08);
                ctx.stroke();
              }
            }
            ctx.restore();
          }

          // Helper for upward reflected wavefront from a subsurface reflector
          const drawReflectedWave = (
            tArriveSurface: number,
            reflectY: number,
            colorRgb: string
          ) => {
            const tHit = tArriveSurface / 2;
            if (el < tHit) return;
            const upProgress = (el - tHit) / (tArriveSurface - tHit);
            if (upProgress > 1.35) return;

            const span = reflectY - earthTop;
            const r = upProgress * span * 1.25;
            const alpha = Math.max(0, 1 - Math.max(0, upProgress - 0.85) * 2);

            ctx.save();
            ctx.beginPath();
            ctx.rect(0, earthTop, mainW, earthBottom - earthTop);
            ctx.clip();
            ctx.strokeStyle = `rgba(${colorRgb}, ${alpha * 0.92})`;
            ctx.lineWidth = 2.8;
            ctx.beginPath();
            ctx.arc(domeCenterX, reflectY, r, Math.PI + 0.12, Math.PI * 2 - 0.12);
            ctx.stroke();
            ctx.restore();
          };

          drawReflectedWave(t1, yShale - 12, '14, 165, 233'); // Shale reflection (Cyan)
          drawReflectedWave(t2, yReservoirTop - 16, '5, 150, 105'); // Gas/Oil reflection (Emerald)
          drawReflectedWave(t3, yBedrock, '245, 158, 11'); // Bedrock reflection (Amber)
        }

        // ============================================================
        // BOTTOM STRIP: LIVE GEOPHONE ARRAY SEISMOGRAM
        // ============================================================
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, earthBottom, width, seismoH);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, earthBottom);
        ctx.lineTo(width, earthBottom);
        ctx.stroke();

        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 10.5px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(s.t.geophoneStrip, 14, earthBottom + 16);

        const traceTop = earthBottom + 26;
        const traceH = seismoH - 36;
        const traceMid = traceTop + traceH / 2;
        const traceLeft = 18;
        const traceRight = width - 18;
        const traceW = traceRight - traceLeft;
        const maxT = pulse.maxTimeSec;

        // Baseline grid
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
        ctx.beginPath();
        ctx.moveTo(traceLeft, traceMid);
        ctx.lineTo(traceRight, traceMid);
        ctx.stroke();

        // Plot live seismogram waveform up to current pulse.elapsedSec
        const drawnFrac = pulse.active || pulse.completed ? Math.min(1, pulse.elapsedSec / maxT) : 0;
        const maxDrawX = traceLeft + drawnFrac * traceW;

        if (drawnFrac > 0) {
          ctx.strokeStyle = '#10b981';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          const steps = 260;
          for (let i = 0; i <= steps; i++) {
            const frac = (i / steps) * drawnFrac;
            const timeAtPt = frac * maxT;
            const px = traceLeft + frac * traceW;

            // Compute Ricker wavelet bursts at t1, t2, t3
            const wavelet = (centerT: number, amp: number, widthSec: number) => {
              const dtW = (timeAtPt - centerT) / widthSec;
              return amp * (1 - 2 * dtW * dtW) * Math.exp(-dtW * dtW);
            };

            const yVal =
              wavelet(0.03, 10, 0.018) + // direct surface wave
              wavelet(s.seismicCalc.t1, 14, 0.024) +
              wavelet(s.seismicCalc.t2, 26, 0.026) + // strong oil/gas impedance contrast
              wavelet(s.seismicCalc.t3, 18, 0.028);

            const py = traceMid - yVal;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();

          // Live scanhead
          if (pulse.active) {
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(maxDrawX, traceTop);
            ctx.lineTo(maxDrawX, traceTop + traceH);
            ctx.stroke();
          }

          // Mark spike arrival labels t1, t2, t3 once recorded
          const markSpike = (tVal: number, label: string, color: string) => {
            if (pulse.elapsedSec < tVal) return;
            const sx = traceLeft + (tVal / maxT) * traceW;
            ctx.fillStyle = color;
            ctx.font = '700 10px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText(label, sx, traceTop + traceH + 6);
          };
          markSpike(s.seismicCalc.t1, `t₁=${s.seismicCalc.t1.toFixed(2)}s`, '#38bdf8');
          markSpike(s.seismicCalc.t2, `t₂=${s.seismicCalc.t2.toFixed(2)}s`, '#34d399');
          markSpike(s.seismicCalc.t3, `t₃=${s.seismicCalc.t3.toFixed(2)}s`, '#fbbf24');
        }
      }

      // ================================================================
      // VIEW B: ULTRASONIC CAVITATION CLEANING TANK
      // ================================================================
      else {
        // Clean lab background
        const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
        bgGrad.addColorStop(0, '#f0f9ff');
        bgGrad.addColorStop(1, '#e0f2fe');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, width, height);

        // Stage title
        ctx.fillStyle = '#0f172a';
        ctx.font = '700 13px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(s.t.ultraStageTitle, 18, 28);

        // Stainless steel ultrasonic bath geometry
        const tankPadX = Math.max(36, width * 0.1);
        const tankTop = 58;
        const tankBottom = height - 42;
        const tankW = width - tankPadX * 2;
        const tankH = tankBottom - tankTop;
        const liquidTop = tankTop + 36;
        const transBaseY = tankBottom - 26;

        // Outer stainless steel tank shell
        const steelGrad = ctx.createLinearGradient(tankPadX, 0, tankPadX + tankW, 0);
        steelGrad.addColorStop(0, '#94a3b8');
        steelGrad.addColorStop(0.12, '#e2e8f0');
        steelGrad.addColorStop(0.88, '#e2e8f0');
        steelGrad.addColorStop(1, '#64748b');

        ctx.fillStyle = steelGrad;
        ctx.beginPath();
        ctx.roundRect(tankPadX - 10, tankTop, tankW + 20, tankH + 14, 14);
        ctx.fill();
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Tank interior cavity
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.roundRect(tankPadX, tankTop + 6, tankW, tankH - 6, 8);
        ctx.fill();

        // Cleaning bath liquid
        const liqGrad = ctx.createLinearGradient(0, liquidTop, 0, transBaseY);
        liqGrad.addColorStop(0, 'rgba(186, 230, 253, 0.72)');
        liqGrad.addColorStop(0.6, 'rgba(125, 211, 252, 0.58)');
        liqGrad.addColorStop(1, 'rgba(56, 189, 248, 0.48)');

        const shimmerAmp = s.cleanerRunning ? 1.5 + (s.ultraPower / 100) * 3.5 : 0.4;
        const shimmerFreq = 0.04 + (s.ultraFreqKHz / 80) * 0.08;
        ctx.fillStyle = liqGrad;
        ctx.beginPath();
        ctx.moveTo(tankPadX, liquidTop);
        for (let lx = tankPadX; lx <= tankPadX + tankW; lx += 8) {
          const ly = liquidTop + Math.sin(lx * shimmerFreq + now * 0.014) * shimmerAmp;
          ctx.lineTo(lx, ly);
        }
        ctx.lineTo(tankPadX + tankW, transBaseY);
        ctx.lineTo(tankPadX, transBaseY);
        ctx.closePath();
        ctx.fill();

        // Bottom Piezoelectric Transducer Array (4 vibrating modules)
        ctx.fillStyle = '#334155';
        ctx.fillRect(tankPadX, transBaseY, tankW, tankBottom - transBaseY);
        const transCount = 4;
        for (let tr = 0; tr < transCount; tr++) {
          const tx = tankPadX + ((tr + 0.5) / transCount) * tankW;
          const vibY = s.cleanerRunning ? Math.sin(now * 0.05 + tr) * 1.5 : 0;
          ctx.fillStyle = s.cleanerRunning ? '#10b981' : '#64748b';
          ctx.beginPath();
          ctx.roundRect(tx - 24, transBaseY - 4 + vibY, 48, 12, 3);
          ctx.fill();
        }

        // Upward Ultrasonic Pressure Wavefront Lines (spacing scales inversely with frequency)
        if (s.cleanerRunning && s.ultraPower > 0) {
          const waveSpacingPx = Math.max(14, 48 - ((s.ultraFreqKHz - 20) / 60) * 30);
          const scrollOffset = ((now * 0.09) % waveSpacingPx);
          ctx.save();
          ctx.beginPath();
          ctx.rect(tankPadX + 4, liquidTop, tankW - 8, transBaseY - liquidTop);
          ctx.clip();
          for (let wy = transBaseY - scrollOffset; wy > liquidTop + 6; wy -= waveSpacingPx) {
            const alpha = ((wy - liquidTop) / (transBaseY - liquidTop)) * (s.ultraPower / 100) * 0.42;
            ctx.strokeStyle = `rgba(2, 132, 199, ${alpha})`;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            for (let wx = tankPadX + 8; wx <= tankPadX + tankW - 8; wx += 14) {
              const offset = Math.sin(wx * 0.05 + now * 0.01) * 3;
              if (wx === tankPadX + 8) ctx.moveTo(wx, wy + offset);
              else ctx.lineTo(wx, wy + offset);
            }
            ctx.stroke();
          }
          ctx.restore();
        }

        // Fine wire immersion basket
        const objCx = tankPadX + tankW / 2;
        const objCy = liquidTop + (transBaseY - liquidTop) * 0.48;
        const basketW = Math.min(tankW * 0.72, 320);
        const basketH = Math.min((transBaseY - liquidTop) * 0.66, 210);

        ctx.save();
        ctx.strokeStyle = 'rgba(71, 85, 105, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        // Basket hangers to tank rim
        ctx.moveTo(objCx - basketW / 2, tankTop + 4);
        ctx.lineTo(objCx - basketW / 2, objCy + basketH / 2);
        ctx.lineTo(objCx + basketW / 2, objCy + basketH / 2);
        ctx.lineTo(objCx + basketW / 2, tankTop + 4);
        ctx.stroke();
        ctx.restore();

        // Compute current grime cleanliness ratio
        const grime = grimeRef.current;
        let cleanCount = 0;
        for (let i = 0; i < grime.length; i++) {
          if (grime[i].detached) cleanCount++;
        }
        const shineFactor = grime.length > 0 ? cleanCount / grime.length : 1;

        // Draw target precision object (Watch Gear or Surgical Instrument)
        const objScale = Math.min(basketW * 0.34, basketH * 0.42, 86);
        if (s.cleanerObject === 'gear') {
          const gentleRot = s.cleanerRunning ? Math.sin(now * 0.002) * 0.06 : 0;
          drawWatchGear(objCx, objCy, objScale, gentleRot, shineFactor);
        } else {
          drawSurgicalTool(objCx, objCy, objScale * 1.45, shineFactor);
        }

        // Spawn & update microscopic cavitation bubbles
        const bubbles = bubblesRef.current;
        if (s.cleanerRunning && s.ultraPower > 0) {
          const spawnRate = Math.round((s.ultraPower / 100) * (3 + (s.ultraFreqKHz / 80) * 5));
          for (let b = 0; b < spawnRate; b++) {
            if (bubbles.length < 220) {
              // Concentrate 65% of cavitation bubbles around the object for effective scrubbing
              const nearObj = Math.random() < 0.68;
              const bx = nearObj
                ? objCx + (Math.random() * 2 - 1) * objScale * 1.45
                : tankPadX + 14 + Math.random() * (tankW - 28);
              const by = nearObj
                ? objCy + (Math.random() * 2 - 1) * objScale * 1.1
                : transBaseY - 6 - Math.random() * 40;
              bubbles.push({
                x: bx,
                y: by,
                r: 1.2,
                maxR: Math.max(2.2, 5.4 - ((s.ultraFreqKHz - 20) / 60) * 2.5),
                vy: -(24 + Math.random() * 38),
                age: 0,
                life: 0.32 + Math.random() * 0.5,
                imploded: false,
                shockAge: 0,
              });
            }
          }
        }

        // Update & draw bubbles + cavitation implosions dislodging grime!
        const scrubRate =
          s.cleanerRunning ? (s.ultraPower / 100) * (0.65 + (s.ultraFreqKHz / 80) * 0.85) : 0;

        for (let i = bubbles.length - 1; i >= 0; i--) {
          const b = bubbles[i];
          b.age += dt;
          if (!b.imploded) {
            b.y += b.vy * dt;
            b.x += Math.sin(now * 0.03 + i) * 0.6;
            b.r = Math.min(b.maxR, 1 + (b.age / b.life) * b.maxR);

            // Draw glowing micro cavitation bubble
            ctx.beginPath();
            ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(5, 150, 105, 0.75)';
            ctx.lineWidth = 0.9;
            ctx.stroke();

            if (b.age >= b.life || b.y < liquidTop + 6) {
              b.imploded = true;
              b.shockAge = 0;

              // Check proximity to adhered grime particles and scrub them!
              if (scrubRate > 0) {
                const radX = s.cleanerObject === 'gear' ? objScale : objScale * 1.45;
                const radY = objScale;
                for (let g = 0; g < grime.length; g++) {
                  const p = grime[g];
                  if (p.detached) continue;
                  const gx = objCx + p.nx * radX;
                  const gy = objCy + p.ny * radY;
                  const dx = gx - b.x;
                  const dy = gy - b.y;
                  if (dx * dx + dy * dy < 34 * 34) {
                    p.adhesion -= 0.28 * scrubRate;
                    if (p.adhesion <= 0) {
                      p.detached = true;
                      p.vx = (Math.random() - 0.5) * 32;
                      p.vy = -(16 + Math.random() * 28);
                    }
                  }
                }
              }
            }
          } else {
            b.shockAge += dt;
            const shockFrac = b.shockAge / 0.16;
            if (shockFrac >= 1) {
              bubbles.splice(i, 1);
            } else {
              // Cavitation implosion micro-shock ring
              ctx.beginPath();
              ctx.arc(b.x, b.y, b.maxR * (1 + shockFrac * 2.1), 0, Math.PI * 2);
              ctx.strokeStyle = `rgba(16, 185, 129, ${(1 - shockFrac) * 0.85})`;
              ctx.lineWidth = 1.4;
              ctx.stroke();
            }
          }
        }

        // Render grime particles (attached + drifting detached)
        const radX = s.cleanerObject === 'gear' ? objScale : objScale * 1.45;
        const radY = objScale;
        for (let g = 0; g < grime.length; g++) {
          const p = grime[g];
          if (p.detached) {
            p.nx += (p.vx * dt) / Math.max(40, radX);
            p.ny += (p.vy * dt) / Math.max(40, radY);
            p.alpha = Math.max(0, p.alpha - dt * 0.72);
          }
          if (p.alpha <= 0.02) continue;

          const gx = objCx + p.nx * radX;
          const gy = objCy + p.ny * radY;
          ctx.fillStyle = p.detached
            ? `rgba(71, 85, 105, ${p.alpha * 0.7})`
            : `rgba(30, 41, 59, ${p.alpha})`;
          ctx.beginPath();
          ctx.arc(gx, gy, p.radius, 0, Math.PI * 2);
          ctx.fill();
        }

        // Sparkle glints when gear/tool reaches > 92% cleanliness
        if (shineFactor > 0.92) {
          const sparkleAlpha = 0.55 + Math.sin(now * 0.008) * 0.4;
          const drawStar = (sx: number, sy: number, r: number) => {
            ctx.save();
            ctx.translate(sx, sy);
            ctx.fillStyle = `rgba(255, 255, 255, ${sparkleAlpha})`;
            ctx.beginPath();
            ctx.moveTo(0, -r);
            ctx.lineTo(r * 0.28, -r * 0.28);
            ctx.lineTo(r, 0);
            ctx.lineTo(r * 0.28, r * 0.28);
            ctx.lineTo(0, r);
            ctx.lineTo(-r * 0.28, r * 0.28);
            ctx.lineTo(-r, 0);
            ctx.lineTo(-r * 0.28, -r * 0.28);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          };
          drawStar(objCx - objScale * 0.5, objCy - objScale * 0.45, 9);
          drawStar(objCx + objScale * 0.55, objCy - objScale * 0.2, 7);
          drawStar(objCx + objScale * 0.2, objCy + objScale * 0.52, 8);
        }

        // Sync telemetry metrics at ~8 Hz to keep React ultra-fast
        uiSyncAccum += dt;
        if (uiSyncAccum >= 0.12) {
          uiSyncAccum = 0;
          setCleaningPct(Math.round(shineFactor * 100));
          setBubbleCount(bubbles.length);
        }
      }

      ctx.restore();
      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(animId);
      ro.disconnect();
    };
  }, []);

  return (
    <div className="flex flex-col lg:flex-row gap-3.5 w-full items-stretch">
      {/* LEFT VERTICAL SIDEBAR */}
      <aside className="w-full lg:w-[288px] xl:w-[300px] shrink-0 bg-white/95 border border-sky-200 shadow-sm rounded-2xl p-3.5 flex flex-col gap-3.5">
        <div className="border-b border-sky-100 pb-3">
          <h2 className="text-sm font-bold text-slate-950">{t.m2ControlsTitle}</h2>
        </div>

        {/* Application Mode Switcher */}
        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-slate-700 block">{t.appModeLabel}</span>
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-sky-50 border border-sky-200 rounded-xl">
            <button
              type="button"
              onClick={() => setMode('seismic')}
              className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                mode === 'seismic'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-white/70'
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.modeSeismic}</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('ultrasound')}
              className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                mode === 'ultrasound'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-white/70'
              }`}
            >
              <Waves className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.modeUltrasound}</span>
            </button>
          </div>
        </div>

        {/* SEISMIC CONTROLS */}
        {mode === 'seismic' ? (
          <div className="space-y-4">
            <button
              type="button"
              onClick={triggerSeismicPulse}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-bold text-sm shadow-sm transition-all cursor-pointer"
            >
              <Activity className="w-4 h-4" />
              <span>{t.triggerSeismic}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowMapOverlay((v) => !v)}
              className={`w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                showMapOverlay
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{t.showMapOverlay}</span>
            </button>

            <div className="space-y-4 pt-2 border-t border-sky-100">
              <RangeSlider
                label={t.reservoirDepth}
                value={reservoirDepth}
                min={400}
                max={2400}
                step={50}
                unit="m"
                onChange={setReservoirDepth}
              />
              <RangeSlider
                label={t.rockVelocity}
                value={rockVelocity}
                min={1800}
                max={4500}
                step={50}
                unit="m/s"
                onChange={setRockVelocity}
              />
            </div>

            {/* Geological legend */}
            <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-3 space-y-1.5 text-xs">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-sm bg-amber-400 border border-amber-600 shrink-0" />
                <span className="font-medium text-slate-800">{t.layerGas}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-sm bg-slate-800 border border-slate-950 shrink-0" />
                <span className="font-medium text-slate-800">{t.layerOil}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-sm bg-slate-500 border border-slate-700 shrink-0" />
                <span className="font-medium text-slate-800">{t.layerShale}</span>
              </div>
            </div>
          </div>
        ) : (
          /* ULTRASOUND CLEANER CONTROLS */
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => setCleanerRunning((v) => !v)}
                className={`w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-bold text-sm shadow-sm transition-all cursor-pointer ${
                  cleanerRunning
                    ? 'bg-slate-900 hover:bg-slate-800 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {cleanerRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>{cleanerRunning ? t.ultraPowerBtnOn : t.ultraPowerBtnOff}</span>
              </button>

              <button
                type="button"
                onClick={() => handleResoil()}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-950 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{t.resoilBtn}</span>
              </button>
            </div>

            {/* Object Selector */}
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-slate-800 block">{t.targetObject}</span>
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-sky-50 border border-sky-200 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setCleanerObject('gear');
                    handleResoil('gear');
                  }}
                  className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    cleanerObject === 'gear'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white/70'
                  }`}
                >
                  <Cog className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{t.objGear}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCleanerObject('scalpel');
                    handleResoil('scalpel');
                  }}
                  className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    cleanerObject === 'scalpel'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white/70'
                  }`}
                >
                  <Scissors className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{t.objScalpel}</span>
                </button>
              </div>
            </div>

            <div className="space-y-4 pt-2 border-t border-sky-100">
              <RangeSlider
                label={t.ultraFreq}
                value={ultraFreqKHz}
                min={20}
                max={80}
                step={1}
                unit="kHz"
                onChange={setUltraFreqKHz}
              />
              <RangeSlider
                label={t.ultraPower}
                value={ultraPower}
                min={10}
                max={100}
                step={1}
                unit="%"
                onChange={setUltraPower}
              />
            </div>

            <p className="text-[11.5px] text-slate-700 bg-sky-50 border border-sky-200 rounded-xl p-3 leading-relaxed">
              {t.cavitationNote}
            </p>
          </div>
        )}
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
          <h2 className="text-sm font-bold text-slate-950">{t.m2TelemetryTitle}</h2>
        </div>

        {mode === 'seismic' ? (
          <>
            {/* Pulse Status Card */}
            <div
              className={`rounded-xl border p-3 text-xs font-bold ${
                seismicPhase === 'done'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                  : seismicPhase === 'active'
                    ? 'bg-sky-50 border-sky-300 text-sky-950'
                    : 'bg-slate-50 border-slate-200 text-slate-800'
              }`}
            >
              {seismicPhase === 'done'
                ? t.pulseStatusDone
                : seismicPhase === 'active'
                  ? t.pulseStatusActive
                  : t.pulseStatusReady}
            </div>

            {/* Geophone Arrival Times */}
            <div className="space-y-2">
              <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-2.5 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">{t.arrivalT1}</span>
                <span className="font-mono tabular-nums text-sm font-bold text-sky-800">
                  {seismicCalc.t1.toFixed(3)} s
                </span>
              </div>
              <div className="bg-emerald-50/80 border border-emerald-300 rounded-xl p-2.5 flex items-center justify-between">
                <span className="text-xs font-semibold text-emerald-950">{t.arrivalT2}</span>
                <span className="font-mono tabular-nums text-sm font-bold text-emerald-700">
                  {seismicCalc.t2.toFixed(3)} s
                </span>
              </div>
              <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-2.5 flex items-center justify-between">
                <span className="text-xs font-semibold text-amber-950">{t.arrivalT3}</span>
                <span className="font-mono tabular-nums text-sm font-bold text-amber-800">
                  {seismicCalc.t3.toFixed(3)} s
                </span>
              </div>
            </div>

            {/* Reservoir Depth Calculation */}
            <div className="bg-slate-50 border border-sky-200 rounded-xl p-3 space-y-2">
              <div className="text-xs font-bold text-slate-900">{t.calcResDepth}</div>
              <div className="font-mono tabular-nums text-2xl font-bold text-emerald-700">
                {seismicCalc.computedDepth.toFixed(0)}
                <span className="text-xs font-medium text-slate-500 ml-1">m</span>
              </div>
              <div className="font-mono tabular-nums text-[11.5px] text-slate-700 pt-1.5 border-t border-sky-100 space-y-1">
                <div>
                  d₂ = (v · t₂) / 2 = ({rockVelocity} × {seismicCalc.t2.toFixed(3)}) / 2
                </div>
                <div>
                  d₁ = {seismicCalc.d1} m · d₃ = {seismicCalc.d3} m
                </div>
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Cleaning Status Banner */}
            <div
              className={`rounded-xl border p-3 flex items-center gap-2.5 ${
                cleaningPct >= 95
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                  : cleanerRunning
                    ? 'bg-sky-50 border-sky-300 text-sky-950'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <Sparkles
                className={`w-4 h-4 shrink-0 ${
                  cleaningPct >= 95 ? 'text-emerald-600' : 'text-sky-600'
                }`}
              />
              <span className="text-xs font-bold">
                {cleaningPct >= 95
                  ? t.cleanComplete
                  : cleanerRunning
                    ? t.cleaningInProgress
                    : t.cleanerPaused}
              </span>
            </div>

            {/* Cleaning Efficiency Meter */}
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 space-y-2">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-bold text-slate-900">{t.cleaningEff}</span>
                <span className="font-mono tabular-nums text-xl font-bold text-emerald-700">
                  {cleaningPct}%
                </span>
              </div>
              <div className="w-full h-3 bg-emerald-100 rounded-full overflow-hidden border border-emerald-200">
                <div
                  className="h-full bg-emerald-600 rounded-full transition-all duration-150"
                  style={{ width: `${cleaningPct}%` }}
                />
              </div>
            </div>

            {/* Ultrasonic Physics Readouts */}
            <div className="grid grid-cols-1 gap-2.5">
              <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-2.5 flex items-baseline justify-between">
                <span className="text-xs font-medium text-slate-600">{t.ultraFreq}</span>
                <span className="font-mono tabular-nums text-base font-bold text-slate-950">
                  {ultraFreqKHz} <span className="text-xs text-slate-500">kHz</span>
                </span>
              </div>

              <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-2.5 flex items-baseline justify-between">
                <span className="text-xs font-medium text-slate-600">{t.liquidSpeedLabel}</span>
                <span className="font-mono tabular-nums text-base font-bold text-slate-950">
                  {LIQUID_SPEED} <span className="text-xs text-slate-500">m/s</span>
                </span>
              </div>

              <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-2.5 flex items-baseline justify-between">
                <span className="text-xs font-medium text-slate-600">{t.wavelengthLabel}</span>
                <span className="font-mono tabular-nums text-base font-bold text-emerald-700">
                  {ultraCalc.wavelengthMm.toFixed(2)} <span className="text-xs text-emerald-600">mm</span>
                </span>
              </div>

              <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-2.5 flex items-baseline justify-between">
                <span className="text-xs font-medium text-slate-600">{t.activeBubbles}</span>
                <span className="font-mono tabular-nums text-base font-bold text-sky-900">
                  {bubbleCount}
                </span>
              </div>
            </div>

            <div className="bg-slate-50 border border-sky-200 rounded-xl p-3 font-mono tabular-nums text-[11.5px] text-slate-800 space-y-1">
              <div>λ = v_liquid / f</div>
              <div>
                λ = {LIQUID_SPEED} / ({ultraFreqKHz} × 10³) ={' '}
                <strong className="text-emerald-700">{ultraCalc.wavelengthMm.toFixed(2)} mm</strong>
              </div>
            </div>
          </>
        )}
      </aside>
    </div>
  );
};
