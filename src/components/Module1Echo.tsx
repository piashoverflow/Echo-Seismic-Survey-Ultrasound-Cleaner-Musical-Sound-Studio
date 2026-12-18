import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  Columns2,
  Droplets,
  Gauge,
  Maximize2,
  Minimize2,
  Mountain,
  Pause,
  Play,
  Radio,
  Repeat,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CarDirection, EchoScenario, Language } from '../types';
import { getText } from '../i18n';
import { RangeSlider } from './RangeSlider';
import { playEchoPing, playMultiEchoSequence, ScheduledEchoEvent } from '../utils/audio';
import { drawRealisticHuman } from '../utils/drawHuman';

interface Module1EchoProps {
  lang: Language;
  resetSignal: number;
}

export interface MultiEchoArrival {
  order: number; // 1..5
  timeSec: number;
  distanceM: number;
  from: 'left' | 'right' | 'both';
  pathFormula: string;
  bounceSeq: string;
  isDistinct: boolean;
}

interface PulseState {
  active: boolean;
  finished: boolean;
  startTimeMs: number;
  elapsedPhysSec: number;
  totalReturnSec: number;
  visualSecPerPhysSec: number;
  snapD1: number;
  snapU: number;
  snapDir: CarDirection;
  snapV: number;
  snapWellAirD: number;
  snapDL: number;
  snapDR: number;
  hitReflector: boolean;
}

function calcSoundSpeed(tempC: number): number {
  return 330 * Math.sqrt((273 + tempC) / 273);
}

/**
 * Exact 1D acoustic ray bounce solver between two parallel obstacles at distances dL (left) and dR (right).
 * Returns the chronological 1st, 2nd, 3rd, 4th, and 5th echoes heard by the observer.
 */
function computeTwinWallEchoes(dL: number, dR: number, v: number): MultiEchoArrival[] {
  interface RawEvent {
    distanceM: number;
    timeSec: number;
    from: 'left' | 'right';
    lCount: number;
    rCount: number;
    seq: string;
  }

  const raw: RawEvent[] = [];

  // Ray A: initially travels LEFT toward Left Wall
  let distA = 0;
  let lA = 0;
  let rA = 0;
  let seqA = '';
  for (let b = 1; b <= 6; b++) {
    if (b % 2 === 1) {
      distA += 2 * dL;
      lA += 1;
      seqA = seqA ? `${seqA}→L` : 'L';
      raw.push({ distanceM: distA, timeSec: distA / v, from: 'left', lCount: lA, rCount: rA, seq: seqA });
    } else {
      distA += 2 * dR;
      rA += 1;
      seqA = `${seqA}→R`;
      raw.push({ distanceM: distA, timeSec: distA / v, from: 'right', lCount: lA, rCount: rA, seq: seqA });
    }
  }

  // Ray B: initially travels RIGHT toward Right Wall
  let distB = 0;
  let lB = 0;
  let rB = 0;
  let seqB = '';
  for (let b = 1; b <= 6; b++) {
    if (b % 2 === 1) {
      distB += 2 * dR;
      rB += 1;
      seqB = seqB ? `${seqB}→R` : 'R';
      raw.push({ distanceM: distB, timeSec: distB / v, from: 'right', lCount: lB, rCount: rB, seq: seqB });
    } else {
      distB += 2 * dL;
      lB += 1;
      seqB = `${seqB}→L`;
      raw.push({ distanceM: distB, timeSec: distB / v, from: 'left', lCount: lB, rCount: rB, seq: seqB });
    }
  }

  raw.sort((a, b) => a.timeSec - b.timeSec);

  // Merge simultaneous arrivals (within 4 ms, e.g., 2(dL+dR) or symmetric walls)
  const merged: Omit<MultiEchoArrival, 'order' | 'isDistinct'>[] = [];
  for (const ev of raw) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(ev.timeSec - prev.timeSec) < 0.004) {
      prev.from = 'both';
      if (!prev.bounceSeq.includes(ev.seq)) {
        prev.bounceSeq = `${prev.bounceSeq} & ${ev.seq}`;
      }
      continue;
    }

    const coefL = ev.lCount * 2;
    const coefR = ev.rCount * 2;
    let formula = '';
    if (coefL > 0 && coefR === 0) formula = `${coefL}d_L`;
    else if (coefR > 0 && coefL === 0) formula = `${coefR}d_R`;
    else if (coefL === coefR) formula = `${coefL}(d_L+d_R)`;
    else formula = `${coefL}d_L+${coefR}d_R`;

    merged.push({
      distanceM: ev.distanceM,
      timeSec: ev.timeSec,
      from: ev.from,
      pathFormula: formula,
      bounceSeq: ev.seq,
    });

    if (merged.length >= 5) break;
  }

  return merged.map((item, idx) => {
    const prevT = idx === 0 ? 0 : merged[idx - 1].timeSec;
    const delta = item.timeSec - prevT;
    return {
      ...item,
      order: idx + 1,
      isDistinct: item.timeSec >= 0.1 && delta >= 0.095,
    };
  });
}

/**
 * Computes the exact physical position (relative to observer at 0, Left Wall at -dL, Right Wall at +dR)
 * and current travel direction (+1 right, -1 left) of an acoustic ray after traveling `distTraveled` meters.
 */
function traceRayPosition(
  distTraveled: number,
  initialDir: -1 | 1,
  dL: number,
  dR: number
): { posM: number; dir: -1 | 1; bounces: number; justHitWall: 'left' | 'right' | null } {
  let rem = distTraveled;
  let pos = 0;
  let dir: -1 | 1 = initialDir;
  let bounces = 0;
  let justHitWall: 'left' | 'right' | null = null;

  for (let step = 0; step < 16; step++) {
    const targetWall = dir === -1 ? -dL : dR;
    const distToWall = Math.abs(targetWall - pos);
    if (rem <= distToWall) {
      pos += dir * rem;
      if (distToWall - rem < 2.2) {
        justHitWall = dir === -1 ? 'left' : 'right';
      }
      break;
    }
    rem -= distToWall;
    pos = targetWall;
    bounces += 1;
    if (rem < 2.2) {
      justHitWall = dir === -1 ? 'left' : 'right';
    }
    dir = dir === -1 ? 1 : -1;
  }

  return { posM: pos, dir, bounces, justHitWall };
}

export const Module1Echo: React.FC<Module1EchoProps> = ({ lang, resetSignal }) => {
  const t = getText(lang);

  const [scenario, setScenario] = useState<EchoScenario>('twinWalls');
  const [tempC, setTempC] = useState<number>(20);
  const [cliffDist, setCliffDist] = useState<number>(26);
  const [leftWallDist, setLeftWallDist] = useState<number>(30);
  const [rightWallDist, setRightWallDist] = useState<number>(50);
  const [wellDepth, setWellDepth] = useState<number>(52);
  const [waterHeight, setWaterHeight] = useState<number>(18);
  const [carDist1, setCarDist1] = useState<number>(85);
  const [carSpeed, setCarSpeed] = useState<number>(16);
  const [carDir, setCarDir] = useState<CarDirection>('toward');
  const [autoRepeat, setAutoRepeat] = useState<boolean>(true);
  const [audioEnabled, setAudioEnabled] = useState<boolean>(true);
  const [stageExpanded, setStageExpanded] = useState<boolean>(false);
  const [heardEchoCount, setHeardEchoCount] = useState<number>(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [isPaused, setIsPaused] = useState<boolean>(false);

  // Canvas & interaction refs
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragTargetRef = useRef<'none' | 'singleCliff' | 'leftWall' | 'rightWall' | 'twinHuman'>('none');
  const hoverTargetRef = useRef<'none' | 'singleCliff' | 'leftWall' | 'rightWall' | 'twinHuman'>('none');

  // Cached canvas geometry for drag hit-testing
  const geomRef = useRef({
    singleCliffX: 460,
    singleMinX: 120,
    singleMaxX: 600,
    twinLeftWallX: 80,
    twinRightWallX: 620,
    twinHumanX: 300,
    twinMinLeftX: 54,
    twinMaxRightX: 660,
    twinPxPerMeter: 5,
  });

  const pulseRef = useRef<PulseState>({
    active: false,
    finished: false,
    startTimeMs: 0,
    elapsedPhysSec: 0,
    totalReturnSec: 0.78,
    visualSecPerPhysSec: 4.5,
    snapD1: 85,
    snapU: 16,
    snapDir: 'toward',
    snapV: 341.87,
    snapWellAirD: 34,
    snapDL: 30,
    snapDR: 50,
    hitReflector: false,
  });

  // Global reset
  useEffect(() => {
    if (resetSignal === 0) return;
    setScenario('twinWalls');
    setTempC(20);
    setCliffDist(26);
    setLeftWallDist(30);
    setRightWallDist(50);
    setWellDepth(52);
    setWaterHeight(18);
    setCarDist1(85);
    setCarSpeed(16);
    setCarDir('toward');
    setAutoRepeat(true);
    setAudioEnabled(true);
    setStageExpanded(false);
    setPlaybackSpeed(1);
    setIsPaused(false);
  }, [resetSignal]);

  // Keep waterHeight within well bounds
  useEffect(() => {
    const maxWater = Math.max(2, wellDepth - 5);
    if (waterHeight > maxWater) {
      setWaterHeight(maxWater);
    }
  }, [wellDepth, waterHeight]);

  // Core Physics Calculations
  const physics = useMemo(() => {
    const v = calcSoundSpeed(tempC);
    const dMin = (v * 0.1) / 2;

    if (scenario === 'twinWalls') {
      const multiEchoes = computeTwinWallEchoes(leftWallDist, rightWallDist, v);
      const fifthTime = multiEchoes[4]?.timeSec ?? (2 * (leftWallDist + rightWallDist)) / v;
      const firstTime = multiEchoes[0]?.timeSec ?? (2 * Math.min(leftWallDist, rightWallDist)) / v;
      return {
        v,
        dMin,
        roundTrip: multiEchoes[4]?.distanceM ?? 2 * (leftWallDist + rightWallDist),
        tReturn: fifthTime,
        firstEchoTime: firstTime,
        isDistinct: firstTime >= 0.1,
        airColumn: leftWallDist,
        waterCalc: 0,
        carShift: 0,
        carD2: leftWallDist,
        multiEchoes,
      };
    }

    if (scenario === 'cliff') {
      const roundTrip = 2 * cliffDist;
      const tReturn = roundTrip / v;
      return {
        v,
        dMin,
        roundTrip,
        tReturn,
        firstEchoTime: tReturn,
        isDistinct: tReturn >= 0.1,
        airColumn: cliffDist,
        waterCalc: 0,
        carShift: 0,
        carD2: cliffDist,
        multiEchoes: [] as MultiEchoArrival[],
      };
    }

    if (scenario === 'well') {
      const airColumn = Math.max(1, wellDepth - waterHeight);
      const roundTrip = 2 * airColumn;
      const tReturn = roundTrip / v;
      return {
        v,
        dMin,
        roundTrip,
        tReturn,
        firstEchoTime: tReturn,
        isDistinct: tReturn >= 0.1,
        airColumn,
        waterCalc: wellDepth - (v * tReturn) / 2,
        carShift: 0,
        carD2: airColumn,
        multiEchoes: [] as MultiEchoArrival[],
      };
    }

    // Moving Car
    const denom = carDir === 'toward' ? v + carSpeed : Math.max(10, v - carSpeed);
    const tReturn = (2 * carDist1) / denom;
    const carShift = carSpeed * tReturn;
    const carD2 = carDir === 'toward' ? Math.max(0, carDist1 - carShift) : carDist1 + carShift;
    const roundTrip = v * tReturn;
    return {
      v,
      dMin,
      roundTrip,
      tReturn,
      firstEchoTime: tReturn,
      isDistinct: tReturn >= 0.1,
      airColumn: carDist1,
      waterCalc: 0,
      carShift,
      carD2,
      multiEchoes: [] as MultiEchoArrival[],
    };
  }, [scenario, tempC, cliffDist, leftWallDist, rightWallDist, wellDepth, waterHeight, carDist1, carSpeed, carDir]);

  const computeVisualDurationRatio = useCallback(
    (scen: EchoScenario, totalSec: number) => {
      if (scen === 'twinWalls') {
        // Stretch 5 echoes cleanly over ~4.2–5.2 visual seconds so each echo is unmistakably visible & audible!
        const targetVisualSec = Math.max(3.6, Math.min(5.6, totalSec * 4.5));
        return targetVisualSec / Math.max(0.05, totalSec);
      }
      const targetVisualSec = totalSec > 0.6 ? 3.0 : 2.15;
      return targetVisualSec / Math.max(0.03, totalSec);
    },
    []
  );

  const emitPulse = useCallback(
    (withSound: boolean = audioEnabled) => {
      const now = performance.now();
      const totalSec = scenario === 'twinWalls' ? physics.tReturn * 1.06 : physics.tReturn;
      const visualSecPerPhysSec = computeVisualDurationRatio(scenario, totalSec);

      pulseRef.current = {
        active: true,
        finished: false,
        startTimeMs: now,
        elapsedPhysSec: 0,
        totalReturnSec: totalSec,
        visualSecPerPhysSec,
        snapD1: carDist1,
        snapU: carSpeed,
        snapDir: carDir,
        snapV: physics.v,
        snapWellAirD: physics.airColumn,
        snapDL: leftWallDist,
        snapDR: rightWallDist,
        hitReflector: false,
      };
      setHeardEchoCount(0);
      setIsPaused(false);

      if (withSound) {
        const audioSpeedFactor = 1 / Math.max(0.1, playbackSpeed);
        if (scenario === 'twinWalls') {
          const events: ScheduledEchoEvent[] = physics.multiEchoes.map((e) => ({
            delaySec: e.timeSec,
            pan: e.from === 'left' ? -0.68 : e.from === 'right' ? 0.68 : 0,
            order: e.order,
          }));
          playMultiEchoSequence(events, visualSecPerPhysSec * audioSpeedFactor);
        } else {
          playEchoPing(physics.tReturn * audioSpeedFactor, physics.isDistinct);
        }
      }
    },
    [
      audioEnabled,
      playbackSpeed,
      scenario,
      physics.tReturn,
      physics.isDistinct,
      physics.v,
      physics.airColumn,
      physics.multiEchoes,
      carDist1,
      carSpeed,
      carDir,
      leftWallDist,
      rightWallDist,
      computeVisualDurationRatio,
    ]
  );

  // Trigger a clean silent visual pulse when switching scenarios
  useEffect(() => {
    const timer = window.setTimeout(() => {
      emitPulse(false);
    }, 120);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenario]);

  // Ref holding latest state for the 60 FPS canvas loop
  const stateRef = useRef({
    scenario,
    tempC,
    cliffDist,
    leftWallDist,
    rightWallDist,
    wellDepth,
    waterHeight,
    carDist1,
    carSpeed,
    carDir,
    autoRepeat,
    playbackSpeed,
    isPaused,
    physics,
    lang,
    t,
  });

  stateRef.current = {
    scenario,
    tempC,
    cliffDist,
    leftWallDist,
    rightWallDist,
    wellDepth,
    waterHeight,
    carDist1,
    carSpeed,
    carDir,
    autoRepeat,
    playbackSpeed,
    isPaused,
    physics,
    lang,
    t,
  };

  // Pointer drag interactions (Single Cliff & Twin Walls + Human)
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const g = geomRef.current;

    if (scenario === 'cliff') {
      if (Math.abs(x - g.singleCliffX) < 42) {
        dragTargetRef.current = 'singleCliff';
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    } else if (scenario === 'twinWalls') {
      if (Math.abs(x - g.twinLeftWallX) < 34) {
        dragTargetRef.current = 'leftWall';
        e.currentTarget.setPointerCapture(e.pointerId);
      } else if (Math.abs(x - g.twinRightWallX) < 34) {
        dragTargetRef.current = 'rightWall';
        e.currentTarget.setPointerCapture(e.pointerId);
      } else if (Math.abs(x - g.twinHumanX) < 34) {
        dragTargetRef.current = 'twinHuman';
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const g = geomRef.current;

    if (scenario === 'cliff') {
      hoverTargetRef.current = Math.abs(x - g.singleCliffX) < 42 ? 'singleCliff' : 'none';
      if (dragTargetRef.current === 'singleCliff') {
        const ratio = (x - g.singleMinX) / Math.max(1, g.singleMaxX - g.singleMinX);
        const newDist = Math.round(Math.min(100, Math.max(5, 5 + ratio * 95)));
        setCliffDist(newDist);
      }
    } else if (scenario === 'twinWalls') {
      if (Math.abs(x - g.twinLeftWallX) < 34) hoverTargetRef.current = 'leftWall';
      else if (Math.abs(x - g.twinRightWallX) < 34) hoverTargetRef.current = 'rightWall';
      else if (Math.abs(x - g.twinHumanX) < 34) hoverTargetRef.current = 'twinHuman';
      else hoverTargetRef.current = 'none';

      if (dragTargetRef.current === 'leftWall') {
        const distM = Math.round(Math.min(80, Math.max(10, (g.twinHumanX - x) / Math.max(1, g.twinPxPerMeter))));
        setLeftWallDist(distM);
      } else if (dragTargetRef.current === 'rightWall') {
        const distM = Math.round(Math.min(80, Math.max(10, (x - g.twinHumanX) / Math.max(1, g.twinPxPerMeter))));
        setRightWallDist(distM);
      } else if (dragTargetRef.current === 'twinHuman') {
        const totalD = leftWallDist + rightWallDist;
        const frac = (x - g.twinLeftWallX) / Math.max(20, g.twinRightWallX - g.twinLeftWallX);
        const newDL = Math.round(Math.min(totalD - 10, Math.max(10, frac * totalD)));
        const newDR = Math.max(10, totalD - newDL);
        setLeftWallDist(Math.min(80, newDL));
        setRightWallDist(Math.min(80, newDR));
      }
    } else {
      hoverTargetRef.current = 'none';
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragTargetRef.current !== 'none') {
      dragTargetRef.current = 'none';
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if not captured
      }
      emitPulse(audioEnabled);
    }
  };

  // 60 FPS Retina Canvas Render Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let width = container.clientWidth || 840;
    let height = container.clientHeight || 600;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      if (!container || !canvas) return;
      width = Math.max(320, container.clientWidth);
      height = Math.max(500, container.clientHeight);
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
    let pauseCounter = 0;
    let lastReportedEchoCount = -1;

    // Helper: draw the 0.1s persistence timer ring
    const drawPersistenceRing = (
      cx: number,
      cy: number,
      elapsedSec: number,
      returnSec: number,
      isDistinct: boolean,
      active: boolean,
      finished: boolean
    ) => {
      const r = 24;
      const progress = Math.min(1, elapsedSec / 0.1);

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#bae6fd';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, r - 1, 0, Math.PI * 2);
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = '#e2e8f0';
      ctx.stroke();

      const ringColor =
        finished || elapsedSec >= returnSec
          ? isDistinct
            ? '#059669'
            : '#d97706'
          : elapsedSec >= 0.1
            ? '#059669'
            : '#0284c7';

      if (active || finished) {
        ctx.beginPath();
        ctx.arc(cx, cy, r - 1, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
        ctx.lineWidth = 4.5;
        ctx.lineCap = 'round';
        ctx.strokeStyle = ringColor;
        ctx.stroke();
      }

      ctx.fillStyle = '#0f172a';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const displayTime = active || finished ? Math.min(elapsedSec, returnSec) : returnSec;
      ctx.fillText(`${displayTime.toFixed(2)}s`, cx, cy - 3);
      ctx.fillStyle = '#64748b';
      ctx.font = '600 8px "JetBrains Mono", monospace';
      ctx.fillText('/0.10s', cx, cy + 8);
      ctx.restore();
    };

    const drawTopStatusBadge = (isDistinct: boolean, labelDistinct: string, labelReverb: string) => {
      const text = isDistinct ? labelDistinct : labelReverb;
      ctx.save();
      ctx.font = '700 13px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
      const metrics = ctx.measureText(text);
      const padX = 18;
      const boxW = Math.min(width - 140, metrics.width + padX * 2 + 22);
      const boxH = 34;
      const bx = (width - boxW) / 2;
      const by = 14;

      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 17);
      ctx.fillStyle = isDistinct ? 'rgba(236, 253, 245, 0.96)' : 'rgba(255, 251, 235, 0.96)';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = isDistinct ? '#10b981' : '#f59e0b';
      ctx.stroke();

      ctx.fillStyle = isDistinct ? '#059669' : '#d97706';
      ctx.font = '700 13px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(isDistinct ? '✓' : '▲', bx + 13, by + boxH / 2 + 0.5);

      ctx.fillStyle = isDistinct ? '#065f46' : '#92400e';
      ctx.font = '700 12.5px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
      ctx.fillText(text, bx + 30, by + boxH / 2 + 0.5, boxW - 42);
      ctx.restore();
    };

    const drawRockCliff = (
      xFace: number,
      side: 'left' | 'right',
      topY: number,
      groundY: number,
      label: string,
      isHighlighted: boolean
    ) => {
      ctx.save();
      const grad =
        side === 'right'
          ? ctx.createLinearGradient(xFace, 0, width, 0)
          : ctx.createLinearGradient(xFace, 0, 0, 0);
      grad.addColorStop(0, '#475569');
      grad.addColorStop(0.3, '#64748b');
      grad.addColorStop(1, '#334155');
      ctx.fillStyle = grad;

      ctx.beginPath();
      if (side === 'right') {
        ctx.moveTo(xFace, groundY);
        ctx.lineTo(xFace, topY + 14);
        ctx.lineTo(xFace + 12, topY);
        ctx.lineTo(width, topY);
        ctx.lineTo(width, groundY);
      } else {
        ctx.moveTo(xFace, groundY);
        ctx.lineTo(xFace, topY + 14);
        ctx.lineTo(xFace - 12, topY);
        ctx.lineTo(0, topY);
        ctx.lineTo(0, groundY);
      }
      ctx.closePath();
      ctx.fill();

      // Reflecting face line
      ctx.strokeStyle = isHighlighted ? '#059669' : '#0f172a';
      ctx.lineWidth = isHighlighted ? 3.5 : 2.5;
      ctx.beginPath();
      ctx.moveTo(xFace, topY + 14);
      ctx.lineTo(xFace, groundY);
      ctx.stroke();

      // Subtle rock strata texture
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1.2;
      for (let ry = topY + 34; ry < groundY - 12; ry += 28) {
        ctx.beginPath();
        if (side === 'right') {
          ctx.moveTo(xFace + 4, ry);
          ctx.lineTo(width - 6, ry + 7);
        } else {
          ctx.moveTo(xFace - 4, ry);
          ctx.lineTo(6, ry + 7);
        }
        ctx.stroke();
      }

      // Drag grip pill
      const handleY = (topY + groundY) / 2;
      ctx.fillStyle = isHighlighted ? '#059669' : '#ffffff';
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(xFace - 10, handleY - 21, 20, 42, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isHighlighted ? '#ffffff' : '#059669';
      for (let dy = -7; dy <= 7; dy += 7) {
        ctx.beginPath();
        ctx.arc(xFace, handleY + dy, 1.9, 0, Math.PI * 2);
        ctx.fill();
      }

      // Label
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 11px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
      ctx.textAlign = side === 'right' ? 'right' : 'left';
      const labelX = side === 'right' ? width - 10 : 10;
      ctx.fillText(label, labelX, topY - 10);
      ctx.restore();
    };

    const render = (now: number) => {
      const dtSec = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      const s = stateRef.current;
      const pulse = pulseRef.current;

      // Advance active pulse (respecting Slow-Down playbackSpeed & Pause state)
      if (!s.isPaused) {
        if (pulse.active) {
          const physIncrement = (dtSec * s.playbackSpeed) / Math.max(0.5, pulse.visualSecPerPhysSec);
          pulse.elapsedPhysSec += physIncrement;
          if (pulse.elapsedPhysSec >= pulse.totalReturnSec) {
            pulse.elapsedPhysSec = pulse.totalReturnSec;
            pulse.active = false;
            pulse.finished = true;
            pauseCounter = 0;
          }
        } else if (s.autoRepeat) {
          pauseCounter += dtSec;
        if (pauseCounter > 1.7) {
          pauseCounter = 0;
          const totalSec = s.scenario === 'twinWalls' ? s.physics.tReturn * 1.06 : s.physics.tReturn;
          const visualRatio =
            s.scenario === 'twinWalls'
              ? Math.max(3.6, Math.min(5.6, totalSec * 4.5)) / Math.max(0.05, totalSec)
              : (totalSec > 0.6 ? 3.0 : 2.15) / Math.max(0.03, totalSec);

          pulseRef.current = {
            active: true,
            finished: false,
            startTimeMs: now,
            elapsedPhysSec: 0,
            totalReturnSec: totalSec,
            visualSecPerPhysSec: visualRatio,
            snapD1: s.carDist1,
            snapU: s.carSpeed,
            snapDir: s.carDir,
            snapV: s.physics.v,
            snapWellAirD: s.physics.airColumn,
            snapDL: s.leftWallDist,
            snapDR: s.rightWallDist,
            hitReflector: false,
          };
        }
      }
      }

      // Track live heard echo count for twinWalls UI highlight
      if (s.scenario === 'twinWalls') {
        let count = 0;
        if (pulse.active || pulse.finished) {
          for (const e of s.physics.multiEchoes) {
            if (pulse.elapsedPhysSec >= e.timeSec) count++;
          }
        }
        if (count !== lastReportedEchoCount) {
          lastReportedEchoCount = count;
          setHeardEchoCount(count);
        }
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Scientific sky backdrop
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, '#e0f2fe');
      bgGrad.addColorStop(0.65, '#f8fafc');
      bgGrad.addColorStop(1, '#e0f2fe');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Crisp engineering grid
      ctx.strokeStyle = 'rgba(14, 165, 233, 0.08)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < width; gx += 36) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, height);
        ctx.stroke();
      }
      for (let gy = 0; gy < height; gy += 36) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(width, gy);
        ctx.stroke();
      }

      // ================================================================
      // SCENARIO A: TWIN OBSTACLES MULTI-ECHO (1st, 2nd, 3rd, 4th, 5th ECHO)
      // ================================================================
      if (s.scenario === 'twinWalls') {
        const groundY = height * 0.69;
        const cliffTop = 104;
        const sideWallPad = Math.max(54, width * 0.075);
        const usableSpan = Math.max(200, width - sideWallPad * 2);

        // Scale total corridor up to 160m nicely across canvas
        const totalGapM = s.leftWallDist + s.rightWallDist;
        const scaleMeters = Math.max(100, totalGapM + 20);
        const pxPerMeter = usableSpan / scaleMeters;
        const corridorPx = totalGapM * pxPerMeter;
        const leftWallX = (width - corridorPx) / 2;
        const rightWallX = leftWallX + corridorPx;
        const humanX = leftWallX + s.leftWallDist * pxPerMeter;

        geomRef.current.twinLeftWallX = leftWallX;
        geomRef.current.twinRightWallX = rightWallX;
        geomRef.current.twinHumanX = humanX;
        geomRef.current.twinPxPerMeter = pxPerMeter;

        // Ground deck
        ctx.fillStyle = '#dbeafe';
        ctx.fillRect(0, groundY, width, height - groundY);
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, groundY);
        ctx.lineTo(width, groundY);
        ctx.stroke();

        // Draw Left & Right Rock Cliffs
        drawRockCliff(
          leftWallX,
          'left',
          cliffTop,
          groundY,
          s.t.leftCliffLabel,
          dragTargetRef.current === 'leftWall' || hoverTargetRef.current === 'leftWall'
        );
        drawRockCliff(
          rightWallX,
          'right',
          cliffTop,
          groundY,
          s.t.rightCliffLabel,
          dragTargetRef.current === 'rightWall' || hoverTargetRef.current === 'rightWall'
        );

        // Check if an echo is actively arriving at the human right now!
        let activeArrival: MultiEchoArrival | null = null;
        let arrivalPulse = 0;
        if (pulse.active || pulse.finished) {
          for (const e of s.physics.multiEchoes) {
            const dtSince = pulse.elapsedPhysSec - e.timeSec;
            if (dtSince >= -0.008 && dtSince <= 0.14) {
              activeArrival = e;
              arrivalPulse = Math.max(0, 1 - Math.abs(dtSince) / 0.14);
            }
          }
        }

        const isSpeaking = pulse.active && pulse.elapsedPhysSec < 0.055;
        const humanScale = Math.min(1.18, Math.max(0.88, height / 520));
        const { mouthY, headTopY } = drawRealisticHuman(ctx, {
          x: humanX,
          groundY,
          scale: humanScale,
          pose: 'twinCenter',
          isSpeaking,
          hearingPulse: arrivalPulse,
          hearingFrom: activeArrival ? activeArrival.from : 'both',
          breathPhase: now * 0.003,
        });

        // Subtle drag cue ring below human feet if hovering
        if (dragTargetRef.current === 'twinHuman' || hoverTargetRef.current === 'twinHuman') {
          ctx.save();
          ctx.strokeStyle = '#059669';
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.ellipse(humanX, groundY + 1, 28, 7, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Render Bouncing Bidirectional Acoustic Wavefronts (Ray Left & Ray Right)
        if (pulse.active || pulse.finished) {
          const distTotal = pulse.elapsedPhysSec * s.physics.v;
          const waveColors = [
            '2, 132, 199',   // Initial outgoing (Sky Blue)
            '5, 150, 105',   // 1st bounce (Emerald)
            '14, 165, 233',  // 2nd bounce (Cyan)
            '217, 119, 6',   // 3rd bounce (Amber)
            '124, 58, 237',  // 4th bounce (Violet)
            '225, 29, 72',   // 5th bounce (Rose)
          ];

          const drawRayWavefront = (initDir: -1 | 1) => {
            // Draw 3 trailing wave crests per ray for rich acoustic texture
            for (let crest = 0; crest < 3; crest++) {
              const d = distTotal - crest * 3.8;
              if (d < 0) continue;
              const traced = traceRayPosition(d, initDir, s.leftWallDist, s.rightWallDist);
              const wx = humanX + traced.posM * pxPerMeter;
              const colorRgb = waveColors[Math.min(waveColors.length - 1, traced.bounces)];
              const energyFade = Math.max(0.28, 1 - traced.bounces * 0.12);
              const crestFade = 1 - crest * 0.28;
              const alpha = energyFade * crestFade;

              const arcRadius = Math.min(46, 20 + traced.bounces * 5);
              ctx.save();
              ctx.strokeStyle = `rgba(${colorRgb}, ${alpha})`;
              ctx.lineWidth = Math.max(1.5, 3.6 - crest * 0.7 - traced.bounces * 0.2);
              ctx.beginPath();
              if (traced.dir === 1) {
                // Moving right -> right-bowing wavefront arc centered behind wx
                ctx.arc(wx - arcRadius * 0.7, mouthY, arcRadius, -Math.PI * 0.34, Math.PI * 0.34);
              } else {
                // Moving left -> left-bowing wavefront arc centered ahead of wx
                ctx.arc(wx + arcRadius * 0.7, mouthY, arcRadius, Math.PI - Math.PI * 0.34, Math.PI + Math.PI * 0.34);
              }
              ctx.stroke();

              // Wall reflection impact flash
              if (crest === 0 && traced.justHitWall) {
                const hitX = traced.justHitWall === 'left' ? leftWallX : rightWallX;
                ctx.fillStyle = `rgba(${colorRgb}, 0.32)`;
                ctx.beginPath();
                if (traced.justHitWall === 'left') {
                  ctx.arc(hitX, mouthY, 26, -Math.PI / 2, Math.PI / 2);
                } else {
                  ctx.arc(hitX, mouthY, 26, Math.PI / 2, (3 * Math.PI) / 2);
                }
                ctx.fill();
              }
              ctx.restore();
            }
          };

          drawRayWavefront(-1);
          drawRayWavefront(1);
        }

        // Floating Callout above human when 1st..5th Echo arrives!
        if (activeArrival && arrivalPulse > 0.08) {
          const orderLabel = s.t.echoOrderLabels[activeArrival.order - 1] ?? `Echo #${activeArrival.order}`;
          const calloutText = `${orderLabel}  (${activeArrival.timeSec.toFixed(3)} s)`;
          ctx.save();
          ctx.globalAlpha = Math.min(1, arrivalPulse * 1.4);
          ctx.font = '800 13px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
          const tw = ctx.measureText(calloutText).width + 24;
          const by = headTopY - 38 - (1 - arrivalPulse) * 14;
          ctx.fillStyle = activeArrival.isDistinct ? '#059669' : '#d97706';
          ctx.beginPath();
          ctx.roundRect(humanX - tw / 2, by, tw, 28, 14);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(calloutText, humanX, by + 14.5);
          ctx.restore();
        }

        // Distance brackets for d_L and d_R below ground
        const drawSpanBracket = (x1: number, x2: number, y: number, text: string, color: string) => {
          if (Math.abs(x2 - x1) < 20) return;
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(x1, y - 5);
          ctx.lineTo(x1, y + 5);
          ctx.moveTo(x2, y - 5);
          ctx.lineTo(x2, y + 5);
          ctx.moveTo(x1, y);
          ctx.lineTo(x2, y);
          ctx.stroke();

          const mx = (x1 + x2) / 2;
          ctx.font = '700 11.5px "JetBrains Mono", monospace';
          const bw = ctx.measureText(text).width + 14;
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(mx - bw / 2, y - 11, bw, 22, 6);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#0f172a';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(text, mx, y);
          ctx.restore();
        };

        drawSpanBracket(leftWallX, humanX, groundY + 26, `d_L = ${s.leftWallDist} m`, '#0284c7');
        drawSpanBracket(humanX, rightWallX, groundY + 26, `d_R = ${s.rightWallDist} m`, '#059669');

        // Bottom Live 1st–5th Echo Arrival Strip right on the canvas!
        const stripY = groundY + 56;
        const stripH = Math.min(82, height - stripY - 12);
        if (stripH >= 52) {
          const pad = 16;
          const cardGap = 8;
          const cardW = (width - pad * 2 - cardGap * 4) / 5;

          s.physics.multiEchoes.forEach((echo, idx) => {
            const cx = pad + idx * (cardW + cardGap);
            const arrived = (pulse.active || pulse.finished) && pulse.elapsedPhysSec >= echo.timeSec;
            const justArrived =
              (pulse.active || pulse.finished) &&
              pulse.elapsedPhysSec >= echo.timeSec &&
              pulse.elapsedPhysSec - echo.timeSec < 0.14;

            ctx.save();
            ctx.beginPath();
            ctx.roundRect(cx, stripY, cardW, stripH, 10);
            ctx.fillStyle = justArrived
              ? '#059669'
              : arrived
                ? '#ecfdf5'
                : 'rgba(255, 255, 255, 0.92)';
            ctx.fill();
            ctx.lineWidth = justArrived ? 2 : 1.2;
            ctx.strokeStyle = justArrived ? '#047857' : arrived ? '#10b981' : '#bae6fd';
            ctx.stroke();

            const ordLabel = s.t.echoOrderLabels[idx] ?? `#${idx + 1}`;
            ctx.fillStyle = justArrived ? '#ffffff' : arrived ? '#065f46' : '#334155';
            ctx.font = '700 11px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(ordLabel, cx + cardW / 2, stripY + 18, cardW - 8);

            ctx.fillStyle = justArrived ? '#ecfdf5' : '#0f172a';
            ctx.font = '700 12.5px "JetBrains Mono", monospace';
            ctx.fillText(`${echo.timeSec.toFixed(3)} s`, cx + cardW / 2, stripY + 37, cardW - 8);

            if (stripH >= 64) {
              ctx.fillStyle = justArrived ? '#d1fae5' : '#64748b';
              ctx.font = '600 9.5px "JetBrains Mono", monospace';
              ctx.fillText(`${echo.pathFormula} (${echo.distanceM}m)`, cx + cardW / 2, stripY + 54, cardW - 8);
            }
            ctx.restore();
          });
        }

        // Top Persistence Ring + Status Badge
        drawPersistenceRing(
          48,
          48,
          pulse.elapsedPhysSec,
          s.physics.firstEchoTime,
          s.physics.isDistinct,
          pulse.active,
          pulse.finished
        );
        drawTopStatusBadge(s.physics.isDistinct, s.t.distinctEcho, s.t.reverberation);
      }

      // ================================================================
      // SCENARIO B: SINGLE CLIFF / WALL ECHO RANGEFINDER
      // ================================================================
      else if (s.scenario === 'cliff') {
        const groundY = height * 0.74;
        const obsX = Math.max(90, width * 0.14);
        const minCliffX = obsX + 75;
        const maxCliffX = width - 92;
        geomRef.current.singleMinX = minCliffX;
        geomRef.current.singleMaxX = maxCliffX;

        const distToX = (dMeters: number) =>
          minCliffX + ((dMeters - 5) / 95) * (maxCliffX - minCliffX);

        const cliffX = distToX(s.cliffDist);
        geomRef.current.singleCliffX = cliffX;
        const dMinX = distToX(Math.max(5, Math.min(100, s.physics.dMin)));

        // Ground & horizon
        ctx.fillStyle = '#dbeafe';
        ctx.fillRect(0, groundY, width, height - groundY);
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, groundY);
        ctx.lineTo(width, groundY);
        ctx.stroke();

        // Ruler ticks along ground
        ctx.fillStyle = '#475569';
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        for (let m = 10; m <= 100; m += 10) {
          const tx = distToX(m);
          if (tx < width - 25) {
            ctx.strokeStyle = '#94a3b8';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(tx, groundY);
            ctx.lineTo(tx, groundY + 7);
            ctx.stroke();
            ctx.fillText(`${m}m`, tx, groundY + 20);
          }
        }

        // Minimum echo distance vertical dashed guide (d_min)
        ctx.save();
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = s.physics.isDistinct ? '#059669' : '#d97706';
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        ctx.moveTo(dMinX, 68);
        ctx.lineTo(dMinX, groundY);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = s.physics.isDistinct ? '#065f46' : '#92400e';
        ctx.font = '700 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`d_min = ${s.physics.dMin.toFixed(1)}m`, dMinX, 62);
        ctx.restore();

        // Draggable vertical cliff
        drawRockCliff(
          cliffX,
          'right',
          82,
          groundY,
          s.t.cliffLabel,
          dragTargetRef.current === 'singleCliff' || hoverTargetRef.current === 'singleCliff'
        );

        // Realistic Human Observer holding acoustic megaphone
        const isSpeaking = pulse.active && pulse.elapsedPhysSec < pulse.totalReturnSec * 0.2;
        const hearingPulse =
          pulse.finished || (pulse.active && pulse.elapsedPhysSec > pulse.totalReturnSec * 0.9)
            ? 0.85
            : 0;
        const humanScale = Math.min(1.22, Math.max(0.92, height / 510));
        const { mouthX, mouthY, headTopY } = drawRealisticHuman(ctx, {
          x: obsX,
          groundY,
          scale: humanScale,
          pose: 'sideRight',
          isSpeaking,
          hearingPulse,
          hearingFrom: 'right',
          breathPhase: now * 0.003,
        });

        ctx.fillStyle = '#0f172a';
        ctx.font = '700 11.5px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(s.t.observerLabel, obsX, groundY + 34);

        // Animated Sound Wavefronts
        if (pulse.active || pulse.finished) {
          const halfT = pulse.totalReturnSec / 2;
          const spanPx = Math.max(10, cliffX - mouthX);
          const waveCount = 3;
          const waveSpacingSec = Math.min(0.018, halfT * 0.22);

          for (let w = 0; w < waveCount; w++) {
            const wt = pulse.elapsedPhysSec - w * waveSpacingSec;
            if (wt < 0) continue;

            if (wt <= halfT) {
              const frac = wt / halfT;
              const radius = frac * spanPx;
              const alpha = Math.max(0.18, 1 - w * 0.25);

              ctx.save();
              ctx.strokeStyle = `rgba(2, 132, 199, ${alpha})`;
              ctx.lineWidth = 3.4 - w * 0.6;
              ctx.beginPath();
              ctx.arc(mouthX, mouthY, radius, -Math.PI * 0.26, Math.PI * 0.26);
              ctx.stroke();
              ctx.restore();
            } else if (wt <= pulse.totalReturnSec) {
              const frac = (wt - halfT) / halfT;
              const radius = frac * spanPx;
              const alpha = Math.max(0.2, 1 - w * 0.25);

              ctx.save();
              ctx.strokeStyle = `rgba(5, 150, 105, ${alpha})`;
              ctx.lineWidth = 3.4 - w * 0.6;
              ctx.beginPath();
              ctx.arc(cliffX, mouthY, radius, Math.PI - Math.PI * 0.26, Math.PI + Math.PI * 0.26);
              ctx.stroke();
              ctx.restore();
            }
          }

          if (Math.abs(pulse.elapsedPhysSec - halfT) < halfT * 0.16) {
            ctx.save();
            ctx.fillStyle = 'rgba(16, 185, 129, 0.35)';
            ctx.beginPath();
            ctx.arc(cliffX, mouthY, 28, Math.PI / 2, (3 * Math.PI) / 2);
            ctx.fill();
            ctx.restore();
          }
        }

        // Distance bracket d
        const bracketY = groundY + 52;
        ctx.save();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(obsX, bracketY - 6);
        ctx.lineTo(obsX, bracketY + 6);
        ctx.moveTo(cliffX, bracketY - 6);
        ctx.lineTo(cliffX, bracketY + 6);
        ctx.moveTo(obsX, bracketY);
        ctx.lineTo(cliffX, bracketY);
        ctx.stroke();

        const midX = (obsX + cliffX) / 2;
        const dLabel = `d = ${s.cliffDist} m`;
        ctx.font = '700 12px "JetBrains Mono", monospace';
        const lw = ctx.measureText(dLabel).width + 16;
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(midX - lw / 2, bracketY - 12, lw, 24, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(dLabel, midX, bracketY);
        ctx.restore();

        // Legend
        ctx.save();
        const ly = height - 20;
        ctx.font = '600 11px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
        ctx.fillStyle = '#0284c7';
        ctx.fillRect(18, ly - 5, 16, 4);
        ctx.fillStyle = '#334155';
        ctx.textAlign = 'left';
        ctx.fillText(s.t.incidentWave, 40, ly);

        ctx.fillStyle = '#059669';
        ctx.fillRect(164, ly - 5, 16, 4);
        ctx.fillStyle = '#334155';
        ctx.fillText(s.t.reflectedWave, 186, ly);
        ctx.restore();

        drawPersistenceRing(
          obsX,
          Math.max(54, headTopY - 38),
          pulse.elapsedPhysSec,
          pulse.totalReturnSec,
          s.physics.isDistinct,
          pulse.active,
          pulse.finished
        );

        drawTopStatusBadge(s.physics.isDistinct, s.t.distinctEcho, s.t.reverberation);
      }

      // ================================================================
      // SCENARIO C: DEEP WELL WATER-LEVEL ECHO SOLVER
      // ================================================================
      else if (s.scenario === 'well') {
        const surfaceY = 148;
        const wellBottomY = height - 42;
        const wellSpanPx = Math.max(220, wellBottomY - surfaceY);
        const cx = width * 0.5;
        const wellW = Math.min(200, width * 0.3);
        const wellLeft = cx - wellW / 2;
        const wellRight = cx + wellW / 2;

        // Soil cross-section
        const soilGrad = ctx.createLinearGradient(0, surfaceY, 0, height);
        soilGrad.addColorStop(0, '#cbd5e1');
        soilGrad.addColorStop(0.3, '#94a3b8');
        soilGrad.addColorStop(1, '#475569');
        ctx.fillStyle = soilGrad;
        ctx.fillRect(0, surfaceY, width, height - surfaceY);

        ctx.fillStyle = '#10b981';
        ctx.fillRect(0, surfaceY - 6, width, 8);

        // Masonry well casing
        const wallThick = 18;
        ctx.fillStyle = '#64748b';
        ctx.fillRect(wellLeft - wallThick, surfaceY - 22, wellW + wallThick * 2, wellSpanPx + 30);

        // Air column interior
        const airGrad = ctx.createLinearGradient(wellLeft, 0, wellRight, 0);
        airGrad.addColorStop(0, '#dbeafe');
        airGrad.addColorStop(0.5, '#f8fafc');
        airGrad.addColorStop(1, '#cbd5e1');
        ctx.fillStyle = airGrad;
        ctx.fillRect(wellLeft, surfaceY - 12, wellW, wellSpanPx + 12);

        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 1;
        for (let by = surfaceY - 10; by < wellBottomY; by += 16) {
          ctx.beginPath();
          ctx.moveTo(wellLeft - wallThick, by);
          ctx.lineTo(wellLeft, by);
          ctx.moveTo(wellRight, by);
          ctx.lineTo(wellRight + wallThick, by);
          ctx.stroke();
        }

        // Animated water body
        const airRatio = Math.max(0.08, Math.min(0.95, s.physics.airColumn / s.wellDepth));
        const waterY = surfaceY + airRatio * wellSpanPx;

        const waterGrad = ctx.createLinearGradient(0, waterY, 0, wellBottomY);
        waterGrad.addColorStop(0, '#0284c7');
        waterGrad.addColorStop(0.5, '#0369a1');
        waterGrad.addColorStop(1, '#0c4a6e');
        ctx.fillStyle = waterGrad;
        ctx.beginPath();
        ctx.moveTo(wellLeft, waterY);
        const phase = now * 0.004;
        for (let wx = wellLeft; wx <= wellRight; wx += 8) {
          const wy = waterY + Math.sin((wx - wellLeft) * 0.08 + phase) * 2.5;
          ctx.lineTo(wx, wy);
        }
        ctx.lineTo(wellRight, wellBottomY);
        ctx.lineTo(wellLeft, wellBottomY);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        for (let wx = wellLeft + 2; wx <= wellRight - 2; wx += 6) {
          const wy = waterY + Math.sin((wx - wellLeft) * 0.08 + phase) * 2.5;
          if (wx === wellLeft + 2) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        }
        ctx.stroke();

        // Realistic Human leaning at left well rim
        drawRealisticHuman(ctx, {
          x: wellLeft - 4,
          groundY: surfaceY - 2,
          scale: 1.05,
          pose: 'wellRim',
          isSpeaking: pulse.active && pulse.elapsedPhysSec < pulse.totalReturnSec * 0.2,
          breathPhase: now * 0.003,
        });

        // Downward & upward wavefronts inside well
        if (pulse.active || pulse.finished) {
          const halfT = pulse.totalReturnSec / 2;
          const travelSpan = Math.max(12, waterY - surfaceY);
          const waveCount = 3;
          const spacing = Math.min(0.016, halfT * 0.22);

          for (let w = 0; w < waveCount; w++) {
            const wt = pulse.elapsedPhysSec - w * spacing;
            if (wt < 0) continue;

            if (wt <= halfT) {
              const frac = wt / halfT;
              const wy = surfaceY + frac * travelSpan;
              const alpha = Math.max(0.2, 1 - w * 0.26);
              ctx.save();
              ctx.strokeStyle = `rgba(2, 132, 199, ${alpha})`;
              ctx.lineWidth = 3.4 - w * 0.6;
              ctx.beginPath();
              ctx.moveTo(wellLeft + 10, wy - 7);
              ctx.quadraticCurveTo(cx, wy + 13, wellRight - 10, wy - 7);
              ctx.stroke();
              ctx.restore();
            } else if (wt <= pulse.totalReturnSec) {
              const frac = (wt - halfT) / halfT;
              const wy = waterY - frac * travelSpan;
              const alpha = Math.max(0.22, 1 - w * 0.26);
              ctx.save();
              ctx.strokeStyle = `rgba(5, 150, 105, ${alpha})`;
              ctx.lineWidth = 3.4 - w * 0.6;
              ctx.beginPath();
              ctx.moveTo(wellLeft + 10, wy + 7);
              ctx.quadraticCurveTo(cx, wy - 13, wellRight - 10, wy + 7);
              ctx.stroke();
              ctx.restore();
            }
          }

          if (Math.abs(pulse.elapsedPhysSec - halfT) < halfT * 0.22) {
            ctx.save();
            ctx.strokeStyle = 'rgba(16, 185, 129, 0.85)';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.ellipse(cx, waterY, wellW * 0.36, 7, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }

        const drawVBracket = (
          x: number,
          y1: number,
          y2: number,
          label: string,
          color: string,
          align: 'left' | 'right'
        ) => {
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(x - 6, y1);
          ctx.lineTo(x + 6, y1);
          ctx.moveTo(x - 6, y2);
          ctx.lineTo(x + 6, y2);
          ctx.moveTo(x, y1);
          ctx.lineTo(x, y2);
          ctx.stroke();

          const midY = (y1 + y2) / 2;
          ctx.font = '700 11.5px "JetBrains Mono", monospace';
          const tw = ctx.measureText(label).width + 14;
          const bx = align === 'left' ? x - tw - 10 : x + 10;
          ctx.fillStyle = 'rgba(255,255,255,0.95)';
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(bx, midY - 12, tw, 24, 6);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#0f172a';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, bx + tw / 2, midY);
          ctx.restore();
        };

        drawVBracket(wellLeft - 42, surfaceY, wellBottomY, `H = ${s.wellDepth}m`, '#0f172a', 'left');
        drawVBracket(wellRight + 42, surfaceY, waterY, `d = ${s.physics.airColumn}m`, '#0284c7', 'right');
        drawVBracket(wellRight + 42, waterY, wellBottomY, `h = ${s.waterHeight}m`, '#059669', 'right');

        drawPersistenceRing(
          cx + wellW / 2 + 54,
          surfaceY - 46,
          pulse.elapsedPhysSec,
          pulse.totalReturnSec,
          s.physics.isDistinct,
          pulse.active,
          pulse.finished
        );

        drawTopStatusBadge(s.physics.isDistinct, s.t.distinctEcho, s.t.reverberation);
      }

      // ================================================================
      // SCENARIO D: MOVING CAR / OBSERVER ECHO PROBLEM
      // ================================================================
      else {
        const roadY = height * 0.72;
        const cliffX = width - 88;
        const leftMargin = 62;
        const maxScaleMeters = Math.max(165, s.carDist1 + 35);
        const pxPerMeter = (cliffX - leftMargin) / maxScaleMeters;

        const distToX = (distFromCliff: number) => cliffX - distFromCliff * pxPerMeter;

        ctx.fillStyle = '#334155';
        ctx.fillRect(0, roadY, width, 42);
        ctx.fillStyle = '#dbeafe';
        ctx.fillRect(0, roadY + 42, width, height - (roadY + 42));

        ctx.save();
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([16, 14]);
        ctx.beginPath();
        ctx.moveTo(0, roadY + 21);
        ctx.lineTo(cliffX, roadY + 21);
        ctx.stroke();
        ctx.restore();

        drawRockCliff(cliffX, 'right', 78, roadY + 42, s.t.cliffLabel, false);

        const activeD1 = pulse.active || pulse.finished ? pulse.snapD1 : s.carDist1;
        const activeU = pulse.active || pulse.finished ? pulse.snapU : s.carSpeed;
        const activeDir = pulse.active || pulse.finished ? pulse.snapDir : s.carDir;
        const activeV = pulse.active || pulse.finished ? pulse.snapV : s.physics.v;

        const tElap = pulse.active || pulse.finished ? pulse.elapsedPhysSec : 0;
        const currentShift = activeU * tElap;
        const currentCarDist =
          activeDir === 'toward'
            ? Math.max(4, activeD1 - currentShift)
            : Math.min(maxScaleMeters - 5, activeD1 + currentShift);

        const hornX = distToX(activeD1);
        const carX = distToX(currentCarDist);
        const carY = roadY - 2;

        // Horn emission marker (d1)
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(hornX, 92);
        ctx.lineTo(hornX, roadY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#0369a1';
        ctx.font = '700 11px "Plus Jakarta Sans", "Hind Siliguri", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(s.t.hornPoint, hornX, 84);
        ctx.restore();

        // Wavefronts
        if (pulse.active || pulse.finished) {
          const tHitCliff = activeD1 / activeV;
          const waveY = carY - 24;
          const waveCount = 3;
          const spacing = Math.min(0.018, tHitCliff * 0.2);

          for (let w = 0; w < waveCount; w++) {
            const wt = tElap - w * spacing;
            if (wt < 0) continue;

            if (wt <= tHitCliff) {
              const rPx = wt * activeV * pxPerMeter;
              const alpha = Math.max(0.2, 1 - w * 0.25);
              ctx.save();
              ctx.strokeStyle = `rgba(2, 132, 199, ${alpha})`;
              ctx.lineWidth = 3.4 - w * 0.6;
              ctx.beginPath();
              ctx.arc(hornX + 26, waveY, rPx, -Math.PI * 0.24, Math.PI * 0.24);
              ctx.stroke();
              ctx.restore();
            } else if (wt <= pulse.totalReturnSec) {
              const rPx = (wt - tHitCliff) * activeV * pxPerMeter;
              const alpha = Math.max(0.22, 1 - w * 0.25);
              ctx.save();
              ctx.strokeStyle = `rgba(5, 150, 105, ${alpha})`;
              ctx.lineWidth = 3.4 - w * 0.6;
              ctx.beginPath();
              ctx.arc(cliffX, waveY, rPx, Math.PI - Math.PI * 0.24, Math.PI + Math.PI * 0.24);
              ctx.stroke();
              ctx.restore();
            }
          }
        }

        // Sleek illustrated car with driver silhouette inside window
        ctx.save();
        const dirSign = activeDir === 'toward' ? 1 : -1;
        ctx.translate(carX, carY);
        ctx.scale(dirSign, 1);

        ctx.fillStyle = '#0284c7';
        ctx.beginPath();
        ctx.roundRect(-34, -26, 68, 20, 7);
        ctx.fill();
        ctx.fillStyle = '#0369a1';
        ctx.beginPath();
        ctx.moveTo(-20, -26);
        ctx.lineTo(-11, -40);
        ctx.lineTo(14, -40);
        ctx.lineTo(25, -26);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#bae6fd';
        ctx.beginPath();
        ctx.moveTo(-15, -27);
        ctx.lineTo(-8, -37);
        ctx.lineTo(12, -37);
        ctx.lineTo(20, -27);
        ctx.closePath();
        ctx.fill();
        // Driver head inside cabin
        ctx.fillStyle = '#eab38c';
        ctx.beginPath();
        ctx.arc(3, -31, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(2.5, -32.5, 4.5, Math.PI * 0.9, Math.PI * 2.1);
        ctx.fill();

        ctx.fillStyle = '#fef08a';
        ctx.fillRect(30, -22, 4, 6);
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(-19, -6, 7.5, 0, Math.PI * 2);
        ctx.arc(19, -6, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.arc(-19, -6, 3.2, 0, Math.PI * 2);
        ctx.arc(19, -6, 3.2, 0, Math.PI * 2);
        ctx.fill();

        if (activeU > 0) {
          ctx.strokeStyle = '#059669';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(-14, -50);
          ctx.lineTo(22, -50);
          ctx.lineTo(16, -55);
          ctx.moveTo(22, -50);
          ctx.lineTo(16, -45);
          ctx.stroke();
        }
        ctx.restore();

        ctx.save();
        ctx.fillStyle = '#065f46';
        ctx.font = '700 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`u = ${activeU} m/s`, carX, carY - 60);
        ctx.restore();

        const drawHBracket = (x1: number, x2: number, y: number, label: string, color: string) => {
          if (Math.abs(x2 - x1) < 12) return;
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x1, y - 5);
          ctx.lineTo(x1, y + 5);
          ctx.moveTo(x2, y - 5);
          ctx.lineTo(x2, y + 5);
          ctx.moveTo(x1, y);
          ctx.lineTo(x2, y);
          ctx.stroke();

          const mx = (x1 + x2) / 2;
          ctx.font = '700 11px "JetBrains Mono", monospace';
          const tw = ctx.measureText(label).width + 12;
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.roundRect(mx - tw / 2, y - 10, tw, 20, 5);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#0f172a';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, mx, y);
          ctx.restore();
        };

        drawHBracket(hornX, cliffX, roadY + 60, `d₁ = ${activeD1.toFixed(1)} m`, '#0284c7');
        const finalD2X = distToX(s.physics.carD2);
        drawHBracket(
          finalD2X,
          cliffX,
          roadY + 88,
          `d₂ = ${s.physics.carD2.toFixed(1)} m`,
          '#059669'
        );

        drawPersistenceRing(
          64,
          96,
          pulse.elapsedPhysSec,
          pulse.totalReturnSec,
          s.physics.isDistinct,
          pulse.active,
          pulse.finished
        );

        drawTopStatusBadge(s.physics.isDistinct, s.t.distinctEcho, s.t.reverberation);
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

  const tempSamples = [0, 20, 30];

  return (
    <div className="flex flex-col lg:flex-row gap-3.5 w-full items-stretch">
      {/* LEFT VERTICAL SIDEBAR (Hidden when Stage Expanded for panoramic view) */}
      {!stageExpanded && (
        <aside className="w-full lg:w-[288px] xl:w-[300px] shrink-0 bg-white/95 border border-sky-200 shadow-sm rounded-2xl p-3.5 flex flex-col gap-3.5">
          <div className="border-b border-sky-100 pb-2.5">
            <h2 className="text-sm font-bold text-slate-950">{t.m1ControlsTitle}</h2>
            <p className="text-xs text-slate-500 mt-0.5">{t.persistenceCaption}</p>
          </div>

          {/* Scenario Switcher */}
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-slate-700 block">{t.scenarioLabel}</span>
            <div className="grid grid-cols-1 gap-1.5">
              {(
                [
                  { id: 'twinWalls' as EchoScenario, label: t.scTwinWalls, icon: Columns2 },
                  { id: 'cliff' as EchoScenario, label: t.scCliff, icon: Mountain },
                  { id: 'well' as EchoScenario, label: t.scWell, icon: Droplets },
                  { id: 'car' as EchoScenario, label: t.scCar, icon: Car },
                ] as const
              ).map(({ id, label, icon: Icon }) => {
                const active = scenario === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setScenario(id)}
                    className={`flex items-center gap-2 px-3 py-2 rounded-xl text-left text-xs font-semibold transition-all border cursor-pointer ${
                      active
                        ? 'bg-sky-50 border-sky-400 text-slate-950 shadow-xs'
                        : 'bg-white border-sky-100 text-slate-700 hover:bg-sky-50/50 hover:border-sky-200'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-emerald-600' : 'text-sky-600'}`} />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Primary Action Trigger */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => emitPulse(audioEnabled)}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-bold text-sm shadow-sm transition-all cursor-pointer"
            >
              <Radio className="w-4 h-4" />
              <span>{t.emitPulse}</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAutoRepeat((v) => !v)}
                className={`flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                  autoRepeat
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
                <span className="truncate">{t.autoRepeat}</span>
              </button>
              <button
                type="button"
                onClick={() => setAudioEnabled((v) => !v)}
                className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                  audioEnabled
                    ? 'bg-sky-50 border-sky-300 text-sky-900'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
                title={t.soundCue}
              >
                {audioEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                <span>{t.soundCue}</span>
              </button>
            </div>

            {/* Slow-Down Mode Speed & Pause Controls */}
            <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                  <Gauge className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="truncate">{t.slowDownLabel}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setIsPaused((p) => !p)}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border transition-colors cursor-pointer shrink-0 ${
                    isPaused
                      ? 'bg-amber-100 border-amber-300 text-amber-900'
                      : 'bg-white border-sky-200 text-slate-700 hover:bg-sky-50'
                  }`}
                >
                  {isPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                  <span>{isPaused ? t.resumeSim : t.pauseSim}</span>
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {[
                  { speed: 1, label: '1×' },
                  { speed: 0.5, label: '0.5×' },
                  { speed: 0.25, label: '0.25×' },
                  { speed: 0.1, label: '0.1×' },
                ].map((opt) => {
                  const active = playbackSpeed === opt.speed;
                  return (
                    <button
                      key={opt.speed}
                      type="button"
                      onClick={() => setPlaybackSpeed(opt.speed)}
                      className={`py-1.5 rounded-lg font-mono tabular-nums text-xs font-bold transition-all cursor-pointer border ${
                        active
                          ? 'bg-emerald-600 border-emerald-700 text-white shadow-xs'
                          : 'bg-white border-sky-200 text-slate-700 hover:bg-sky-100/60'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Scenario Sliders */}
          <div className="space-y-3.5 pt-2 border-t border-sky-100">
            {scenario === 'twinWalls' && (
              <>
                <RangeSlider
                  label={t.leftWallDist}
                  value={leftWallDist}
                  min={10}
                  max={80}
                  step={1}
                  unit="m"
                  onChange={setLeftWallDist}
                />
                <RangeSlider
                  label={t.rightWallDist}
                  value={rightWallDist}
                  min={10}
                  max={80}
                  step={1}
                  unit="m"
                  onChange={setRightWallDist}
                />
                <p className="text-[11px] text-sky-900 bg-sky-50 border border-sky-200 rounded-xl px-3 py-2 leading-relaxed">
                  {t.twinDragHint}
                </p>
              </>
            )}

            {scenario === 'cliff' && (
              <>
                <RangeSlider
                  label={t.cliffDistance}
                  value={cliffDist}
                  min={5}
                  max={100}
                  step={0.5}
                  decimals={1}
                  unit="m"
                  onChange={setCliffDist}
                />
                <p className="text-[11px] text-sky-900 bg-sky-50 border border-sky-200 rounded-xl px-3 py-2 leading-relaxed">
                  {t.dragHint}
                </p>
              </>
            )}

            {scenario === 'well' && (
              <>
                <RangeSlider
                  label={t.wellTotalDepth}
                  value={wellDepth}
                  min={15}
                  max={100}
                  step={1}
                  unit="m"
                  onChange={setWellDepth}
                />
                <RangeSlider
                  label={t.waterLevel}
                  value={waterHeight}
                  min={2}
                  max={Math.max(3, wellDepth - 5)}
                  step={1}
                  unit="m"
                  onChange={setWaterHeight}
                />
              </>
            )}

            {scenario === 'car' && (
              <>
                <RangeSlider
                  label={t.carInitDist}
                  value={carDist1}
                  min={20}
                  max={150}
                  step={1}
                  unit="m"
                  onChange={setCarDist1}
                />
                <RangeSlider
                  label={t.carSpeed}
                  value={carSpeed}
                  min={0}
                  max={30}
                  step={1}
                  unit="m/s"
                  onChange={setCarSpeed}
                />
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-slate-800 block">{t.carDirection}</span>
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-sky-50 border border-sky-200 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setCarDir('toward')}
                      className={`px-2 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        carDir === 'toward'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-700 hover:bg-white/60'
                      }`}
                    >
                      {t.dirToward}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCarDir('away')}
                      className={`px-2 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        carDir === 'away'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-700 hover:bg-white/60'
                      }`}
                    >
                      {t.dirAway}
                    </button>
                  </div>
                </div>
              </>
            )}

            <RangeSlider
              label={t.airTemp}
              value={tempC}
              min={0}
              max={45}
              step={1}
              unit="°C"
              onChange={setTempC}
            />
          </div>
        </aside>
      )}

      {/* CENTER CANVAS STAGE (Enlarged dominant viewport!) */}
      <section className="flex-1 min-w-0 bg-white/95 border border-sky-200 shadow-sm rounded-2xl p-2.5 flex flex-col">
        <div
          ref={containerRef}
          className={`relative flex-1 w-full rounded-xl overflow-hidden border border-sky-100 ${
            stageExpanded
              ? 'min-h-[620px] lg:h-[calc(100vh-108px)]'
              : 'min-h-[540px] lg:min-h-[640px] xl:h-[calc(100vh-116px)]'
          }`}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`block w-full h-full touch-none ${
              scenario === 'cliff' || scenario === 'twinWalls' ? 'cursor-ew-resize' : 'cursor-default'
            }`}
          />

          {/* Floating Quick Controls on Top-Right of Canvas (Slow-Mo Quick Toggle, Pause, Expand Stage) */}
          <div className="absolute top-3 right-3 flex items-center gap-1.5 z-10">
            {stageExpanded && (
              <button
                type="button"
                onClick={() => emitPulse(audioEnabled)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
              >
                <Radio className="w-3.5 h-3.5" />
                <span>{t.emitPulse}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const cycle = [1, 0.5, 0.25, 0.1];
                const nextIdx = (cycle.indexOf(playbackSpeed) + 1) % cycle.length;
                setPlaybackSpeed(cycle[nextIdx]);
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold shadow-xs transition-colors cursor-pointer font-mono tabular-nums ${
                playbackSpeed < 1
                  ? 'bg-emerald-600 border-emerald-700 text-white'
                  : 'bg-white/95 hover:bg-sky-50 border-sky-200 text-slate-800'
              }`}
              title={t.slowDownLabel}
            >
              <Gauge className={`w-3.5 h-3.5 ${playbackSpeed < 1 ? 'text-emerald-100' : 'text-emerald-600'}`} />
              <span>
                {playbackSpeed}×{playbackSpeed < 1 ? ` ${t.slowMoTag}` : ''}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setIsPaused((p) => !p)}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold shadow-xs transition-colors cursor-pointer ${
                isPaused
                  ? 'bg-amber-100 border-amber-400 text-amber-950'
                  : 'bg-white/95 hover:bg-sky-50 border-sky-200 text-slate-800'
              }`}
              title={isPaused ? t.resumeSim : t.pauseSim}
            >
              {isPaused ? (
                <Play className="w-3.5 h-3.5 text-amber-700" />
              ) : (
                <Pause className="w-3.5 h-3.5 text-slate-700" />
              )}
              {isPaused && <span className="hidden sm:inline">{t.pausedTag}</span>}
            </button>
            <button
              type="button"
              onClick={() => setStageExpanded((v) => !v)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/95 hover:bg-sky-50 border border-sky-200 text-slate-800 text-xs font-bold shadow-xs transition-colors cursor-pointer"
              title={stageExpanded ? t.collapseStage : t.expandStage}
            >
              {stageExpanded ? (
                <Minimize2 className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5 text-emerald-600" />
              )}
              <span className="hidden sm:inline">
                {stageExpanded ? t.collapseStage : t.expandStage}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* RIGHT TELEMETRY PANEL (Hidden when Stage Expanded) */}
      {!stageExpanded && (
        <aside className="w-full lg:w-[288px] xl:w-[304px] shrink-0 bg-white/95 border border-sky-200 shadow-sm rounded-2xl p-3.5 flex flex-col gap-3">
          <div className="border-b border-sky-100 pb-2">
            <h2 className="text-sm font-bold text-slate-950">{t.m1TelemetryTitle}</h2>
          </div>

          {/* Distinct Echo / Reverberation Status Banner */}
          <div
            className={`rounded-xl border p-2.5 flex items-start gap-2 ${
              physics.isDistinct
                ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                : 'bg-amber-50 border-amber-300 text-amber-950'
            }`}
          >
            {physics.isDistinct ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            )}
            <div>
              <p className="text-xs font-bold leading-snug">
                {physics.isDistinct ? t.distinctEcho : t.reverberation}
              </p>
              <p className="font-mono tabular-nums text-[11px] mt-0.5 opacity-85">
                t₁ = {physics.firstEchoTime.toFixed(3)} s {physics.isDistinct ? '≥' : '<'} 0.100 s
              </p>
            </div>
          </div>

          {/* Primary Metric Readouts */}
          <div className="grid grid-cols-2 gap-2">
            <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-2.5">
              <div className="text-[11px] font-medium text-slate-600">{t.soundSpeed}</div>
              <div className="font-mono tabular-nums text-base font-bold text-slate-950 mt-0.5">
                {physics.v.toFixed(1)}
                <span className="text-[10.5px] font-medium text-slate-500 ml-1">m/s</span>
              </div>
            </div>

            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2.5">
              <div className="text-[11px] font-medium text-slate-600">{t.minEchoDist}</div>
              <div className="font-mono tabular-nums text-base font-bold text-emerald-800 mt-0.5">
                {physics.dMin.toFixed(2)}
                <span className="text-[10.5px] font-medium text-emerald-700 ml-1">m</span>
              </div>
            </div>

            {scenario === 'twinWalls' ? (
              <div className="col-span-2 bg-sky-50/70 border border-sky-200 rounded-xl p-2.5 flex items-baseline justify-between">
                <span className="text-[11px] font-medium text-slate-600">{t.totalGapLabel}</span>
                <span className="font-mono tabular-nums text-sm font-bold text-slate-950">
                  D = {leftWallDist} + {rightWallDist} = {leftWallDist + rightWallDist} m
                </span>
              </div>
            ) : (
              <>
                <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-2.5">
                  <div className="text-[11px] font-medium text-slate-600">{t.roundTripDist}</div>
                  <div className="font-mono tabular-nums text-base font-bold text-slate-950 mt-0.5">
                    {physics.roundTrip.toFixed(1)}
                    <span className="text-[10.5px] font-medium text-slate-500 ml-1">m</span>
                  </div>
                </div>

                <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-2.5">
                  <div className="text-[11px] font-medium text-slate-600">{t.echoReturnTime}</div>
                  <div className="font-mono tabular-nums text-base font-bold text-sky-900 mt-0.5">
                    {physics.tReturn.toFixed(3)}
                    <span className="text-[10.5px] font-medium text-slate-500 ml-1">s</span>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* 1st to 5th Echo Schedule Table (Twin Obstacles Mode) */}
          {scenario === 'twinWalls' ? (
            <div className="bg-slate-50 border border-sky-200 rounded-xl p-2.5 space-y-1.5">
              <div className="text-xs font-bold text-slate-900">{t.multiEchoTableTitle}</div>
              <div className="space-y-1.5">
                {physics.multiEchoes.map((ev, idx) => {
                  const isHeard = heardEchoCount >= ev.order;
                  return (
                    <div
                      key={ev.order}
                      className={`rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-2 transition-colors ${
                        isHeard
                          ? 'bg-emerald-50 border-emerald-300'
                          : 'bg-white border-sky-100'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[11.5px] font-bold text-slate-900 flex items-center gap-1.5">
                          <span>{t.echoOrderLabels[idx]}</span>
                          <span className="font-mono text-[10px] text-sky-700">({ev.bounceSeq})</span>
                        </div>
                        <div className="font-mono tabular-nums text-[10.5px] text-slate-600">
                          s = {ev.pathFormula} = {ev.distanceM} m
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono tabular-nums text-xs font-bold text-emerald-700">
                          {ev.timeSec.toFixed(3)} s
                        </div>
                        <div
                          className={`text-[10px] font-bold ${
                            ev.isDistinct ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {ev.isDistinct ? t.audibleTag : t.mergedTag}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Live Equation Substitution Card for single-obstacle modes */
            <div className="bg-slate-50 border border-sky-200 rounded-xl p-3 space-y-2">
              <div className="text-xs font-bold text-slate-900">{t.eqCardTitle}</div>
              <div className="font-mono tabular-nums text-[11.5px] text-slate-800 space-y-1.5 leading-relaxed">
                <div>
                  v = 330 · √((273 + {tempC}) / 273) ={' '}
                  <strong className="text-slate-950">{physics.v.toFixed(2)} m/s</strong>
                </div>
                <div>
                  d_min = 0.05 · v = <strong className="text-emerald-700">{physics.dMin.toFixed(2)} m</strong>
                </div>

                {scenario === 'cliff' && (
                  <div className="pt-1 border-t border-sky-100">
                    t = 2d / v = (2 × {cliffDist.toFixed(1)}) / {physics.v.toFixed(1)} ={' '}
                    <strong className="text-sky-800">{physics.tReturn.toFixed(3)} s</strong>
                  </div>
                )}

                {scenario === 'well' && (
                  <div className="pt-1 border-t border-sky-100 space-y-1">
                    <div>
                      d = v·t / 2 = ({physics.v.toFixed(1)} × {physics.tReturn.toFixed(3)}) / 2 ={' '}
                      <strong className="text-sky-800">{physics.airColumn.toFixed(1)} m</strong>
                    </div>
                    <div>
                      h_water = H − d = {wellDepth} − {physics.airColumn.toFixed(1)} ={' '}
                      <strong className="text-emerald-700">{physics.waterCalc.toFixed(1)} m</strong>
                    </div>
                  </div>
                )}

                {scenario === 'car' && (
                  <div className="pt-1 border-t border-sky-100 space-y-1">
                    <div>
                      2d₁ {carDir === 'toward' ? '−' : '+'} u·t = v·t ⇒ t = 2d₁ / (v{' '}
                      {carDir === 'toward' ? '+' : '−'} u)
                    </div>
                    <div>
                      u·t = {carSpeed} × {physics.tReturn.toFixed(3)} ={' '}
                      <strong className="text-slate-950">{physics.carShift.toFixed(2)} m</strong>
                    </div>
                    <div>
                      d₂ = d₁ {carDir === 'toward' ? '−' : '+'} u·t ={' '}
                      <strong className="text-emerald-700">{physics.carD2.toFixed(2)} m</strong>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Temperature Comparison Reference */}
          <div className="bg-white border border-sky-200 rounded-xl p-2.5 space-y-1.5 mt-auto">
            <div className="text-xs font-bold text-slate-900">{t.tempRefTitle}</div>
            <div className="grid grid-cols-3 gap-1.5 text-center font-mono tabular-nums">
              {tempSamples.map((sampleT) => {
                const sv = calcSoundSpeed(sampleT);
                const sd = (sv * 0.1) / 2;
                const isCurrent = Math.abs(tempC - sampleT) < 1;
                return (
                  <button
                    key={sampleT}
                    type="button"
                    onClick={() => setTempC(sampleT)}
                    className={`rounded-lg py-1.5 px-1 border text-[11px] transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-bold'
                        : 'bg-sky-50/40 border-sky-100 text-slate-700 hover:bg-sky-50'
                    }`}
                  >
                    <div>{sampleT}°C</div>
                    <div className="text-emerald-700 font-bold">{sd.toFixed(1)}m</div>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
};
