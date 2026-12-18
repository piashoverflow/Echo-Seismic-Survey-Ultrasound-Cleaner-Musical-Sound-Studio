export interface RealisticHumanOptions {
  x: number;
  groundY: number;
  scale?: number;
  pose: 'sideRight' | 'twinCenter' | 'wellRim';
  isSpeaking?: boolean;
  hearingPulse?: number; // 0..1 intensity when an echo is currently arriving
  hearingFrom?: 'left' | 'right' | 'both' | 'down';
  breathPhase?: number;
}

/**
 * Draws a finely proportioned, editorial-grade realistic human observer on HTML5 Canvas.
 * Anchored at feet `(x, groundY)`. Returns the approximate mouth coordinates for wave emission.
 */
export function drawRealisticHuman(
  ctx: CanvasRenderingContext2D,
  opts: RealisticHumanOptions
): { mouthX: number; mouthY: number; headTopY: number } {
  const {
    x,
    groundY,
    scale = 1,
    pose,
    isSpeaking = false,
    hearingPulse = 0,
    hearingFrom = 'right',
    breathPhase = 0,
  } = opts;

  const breath = Math.sin(breathPhase) * 1.1;

  ctx.save();
  ctx.translate(x, groundY);
  ctx.scale(scale, scale);

  // Soft ambient ground shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
  ctx.beginPath();
  ctx.ellipse(0, 1, 24, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();

  const skinBase = '#eab38c';
  const skinShadow = '#d4956a';
  const hairColor = '#1e293b';
  const jacketMain = '#0284c7';
  const jacketDark = '#0369a1';
  const shirtInner = '#f8fafc';
  const pantsMain = '#1e293b';
  const pantsShadow = '#0f172a';
  const shoeMain = '#0f172a';
  const shoeSole = '#f8fafc';

  let mouthLocalX = 14;
  let mouthLocalY = -88;
  let headTopLocalY = -114;

  if (pose === 'sideRight') {
    // --- BACK LEG (slightly behind for natural stance) ---
    ctx.fillStyle = pantsShadow;
    ctx.beginPath();
    ctx.moveTo(-4, -44);
    ctx.lineTo(-14, -7);
    ctx.lineTo(-4, -7);
    ctx.lineTo(5, -44);
    ctx.closePath();
    ctx.fill();

    // Back sneaker
    ctx.fillStyle = shoeMain;
    ctx.beginPath();
    ctx.roundRect(-16, -9, 19, 8, [3, 5, 2, 2]);
    ctx.fill();
    ctx.fillStyle = shoeSole;
    ctx.fillRect(-16, -3, 19, 2.5);

    // --- FRONT LEG ---
    ctx.fillStyle = pantsMain;
    ctx.beginPath();
    ctx.moveTo(-2, -45);
    ctx.lineTo(9, -45);
    ctx.lineTo(14, -24);
    ctx.lineTo(12, -7);
    ctx.lineTo(2, -7);
    ctx.lineTo(3, -24);
    ctx.closePath();
    ctx.fill();

    // Front sneaker
    ctx.fillStyle = shoeMain;
    ctx.beginPath();
    ctx.roundRect(1, -9, 21, 8.5, [3, 6, 2, 2]);
    ctx.fill();
    ctx.fillStyle = shoeSole;
    ctx.fillRect(1, -3, 21, 2.5);
    ctx.fillStyle = '#10b981';
    ctx.fillRect(6, -6.5, 6, 2);

    // --- TORSO (Fitted Outdoor/Lab Jacket) ---
    const torsoY = -82 + breath * 0.6;
    ctx.fillStyle = jacketDark;
    ctx.beginPath();
    ctx.moveTo(-12, torsoY + 6);
    ctx.quadraticCurveTo(-14, torsoY + 26, -9, -43);
    ctx.lineTo(11, -43);
    ctx.quadraticCurveTo(14, torsoY + 22, 11, torsoY + 5);
    ctx.quadraticCurveTo(2, torsoY - 1, -12, torsoY + 6);
    ctx.closePath();
    ctx.fill();

    // Jacket front highlight panel
    ctx.fillStyle = jacketMain;
    ctx.beginPath();
    ctx.moveTo(-3, torsoY + 3);
    ctx.lineTo(11, torsoY + 5);
    ctx.quadraticCurveTo(14, torsoY + 22, 11, -44);
    ctx.lineTo(-2, -44);
    ctx.closePath();
    ctx.fill();

    // Belt line
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-9, -46, 20, 3.5);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(4, -46, 4, 3.5);

    // Collar & Neck
    ctx.fillStyle = shirtInner;
    ctx.beginPath();
    ctx.moveTo(-3, torsoY + 3);
    ctx.lineTo(8, torsoY + 3);
    ctx.lineTo(5, torsoY + 11);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = skinShadow;
    ctx.beginPath();
    ctx.roundRect(-4, torsoY - 8, 9, 12, 3);
    ctx.fill();

    // --- HEAD (Side Profile Looking Right) ---
    const headCx = 2;
    const headCy = torsoY - 17;
    headTopLocalY = headCy - 17;

    // Cranium & jaw profile
    ctx.fillStyle = skinBase;
    ctx.beginPath();
    ctx.arc(headCx, headCy, 13, 0, Math.PI * 2);
    ctx.fill();

    // Nose & chin contour facing right
    ctx.beginPath();
    ctx.moveTo(headCx + 11, headCy - 3);
    ctx.lineTo(headCx + 16, headCy + 2);
    ctx.lineTo(headCx + 12, headCy + 4);
    ctx.lineTo(headCx + 12.5, headCy + 9);
    ctx.quadraticCurveTo(headCx + 9, headCy + 14, headCx + 1, headCy + 13);
    ctx.closePath();
    ctx.fill();

    // Sculpted dark hair
    ctx.fillStyle = hairColor;
    ctx.beginPath();
    ctx.arc(headCx - 1.5, headCy - 2.5, 13.8, Math.PI * 0.72, Math.PI * 2.02);
    ctx.quadraticCurveTo(headCx + 12, headCy - 13, headCx + 1, headCy - 10);
    ctx.quadraticCurveTo(headCx - 5, headCy - 6, headCx - 6, headCy + 2);
    ctx.quadraticCurveTo(headCx - 12, headCy + 4, headCx - 13, headCy - 2);
    ctx.closePath();
    ctx.fill();

    // Ear
    ctx.fillStyle = skinBase;
    ctx.beginPath();
    ctx.ellipse(headCx - 3, headCy + 1, 2.8, 4.2, -0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = skinShadow;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Eye & brow
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(headCx + 7.5, headCy - 2, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = hairColor;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(headCx + 5, headCy - 5.5);
    ctx.lineTo(headCx + 10.5, headCy - 5);
    ctx.stroke();

    // Mouth (opens when calling)
    ctx.fillStyle = '#7f1d1d';
    if (isSpeaking) {
      ctx.beginPath();
      ctx.ellipse(headCx + 11.5, headCy + 6.5, 2.2, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = '#9a3412';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(headCx + 8.5, headCy + 6.5);
      ctx.lineTo(headCx + 12, headCy + 6.5);
      ctx.stroke();
    }

    // --- FRONT ARM HOLDING SLEEK MEGAPHONE ---
    const shoulderX = 1;
    const shoulderY = torsoY + 11;
    const elbowX = 12;
    const elbowY = torsoY + 21;
    const handX = 21;
    const handY = headCy + 12;

    ctx.strokeStyle = jacketMain;
    ctx.lineWidth = 7.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(shoulderX, shoulderY);
    ctx.lineTo(elbowX, elbowY);
    ctx.lineTo(handX, handY);
    ctx.stroke();

    // Hand
    ctx.fillStyle = skinBase;
    ctx.beginPath();
    ctx.arc(handX + 1, handY - 1, 4, 0, Math.PI * 2);
    ctx.fill();

    // Scientific Acoustic Megaphone
    const megaX = headCx + 15;
    const megaY = headCy + 6;
    ctx.fillStyle = '#059669';
    ctx.beginPath();
    ctx.moveTo(megaX, megaY - 3.5);
    ctx.lineTo(megaX + 20, megaY - 11);
    ctx.lineTo(megaX + 20, megaY + 11);
    ctx.lineTo(megaX, megaY + 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#064e3b';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Megaphone rim & handle
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(megaX + 18, megaY - 11, 3.5, 22);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(megaX + 7, megaY + 4);
    ctx.lineTo(handX + 1, handY + 2);
    ctx.stroke();

    mouthLocalX = megaX + 23;
    mouthLocalY = megaY;

    // Acoustic Ear Reception Glow when echo arrives
    if (hearingPulse > 0.05) {
      ctx.save();
      for (let r = 1; r <= 2; r++) {
        ctx.strokeStyle = `rgba(16, 185, 129, ${hearingPulse * (1 - r * 0.25)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(headCx - 2, headCy + 1, 7 + r * 6, -Math.PI * 0.35, Math.PI * 0.35);
        ctx.stroke();
      }
      ctx.restore();
    }
  } else if (pose === 'twinCenter') {
    // --- FRONT / THREE-QUARTER STANDING HUMAN BETWEEN TWO CLIFFS ---
    // Left & Right Legs
    ctx.fillStyle = pantsMain;
    ctx.beginPath();
    ctx.moveTo(-11, -45);
    ctx.lineTo(-1, -45);
    ctx.lineTo(-3, -8);
    ctx.lineTo(-12, -8);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = pantsShadow;
    ctx.beginPath();
    ctx.moveTo(1, -45);
    ctx.lineTo(11, -45);
    ctx.lineTo(12, -8);
    ctx.lineTo(3, -8);
    ctx.closePath();
    ctx.fill();

    // Sneakers (facing slightly outward naturally)
    ctx.fillStyle = shoeMain;
    ctx.beginPath();
    ctx.roundRect(-16, -9, 15, 8, [4, 3, 2, 2]);
    ctx.roundRect(1, -9, 15, 8, [3, 4, 2, 2]);
    ctx.fill();
    ctx.fillStyle = shoeSole;
    ctx.fillRect(-16, -3, 15, 2.5);
    ctx.fillRect(1, -3, 15, 2.5);

    // Torso (Structured Lab Jacket with inner shirt V)
    const torsoY = -83 + breath * 0.6;
    ctx.fillStyle = jacketMain;
    ctx.beginPath();
    ctx.moveTo(-16, torsoY + 6);
    ctx.quadraticCurveTo(0, torsoY, 16, torsoY + 6);
    ctx.lineTo(13, -44);
    ctx.lineTo(-13, -44);
    ctx.closePath();
    ctx.fill();

    // Inner white t-shirt & collar
    ctx.fillStyle = shirtInner;
    ctx.beginPath();
    ctx.moveTo(-5, torsoY + 3);
    ctx.lineTo(5, torsoY + 3);
    ctx.lineTo(3.5, -45);
    ctx.lineTo(-3.5, -45);
    ctx.closePath();
    ctx.fill();

    // Jacket lapel seams
    ctx.strokeStyle = jacketDark;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-5, torsoY + 3);
    ctx.lineTo(-3.5, -45);
    ctx.moveTo(5, torsoY + 3);
    ctx.lineTo(3.5, -45);
    ctx.stroke();

    // Belt
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-13, -46.5, 26, 3.5);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(-2.5, -46.5, 5, 3.5);

    // Neck
    ctx.fillStyle = skinShadow;
    ctx.beginPath();
    ctx.roundRect(-4.5, torsoY - 8, 9, 12, 3);
    ctx.fill();

    // Head (Front view with realistic features)
    const headCy = torsoY - 18;
    headTopLocalY = headCy - 17;

    // Ears (both visible!)
    ctx.fillStyle = skinBase;
    ctx.beginPath();
    ctx.ellipse(-12.5, headCy + 1, 2.6, 4.2, 0, 0, Math.PI * 2);
    ctx.ellipse(12.5, headCy + 1, 2.6, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Face oval
    ctx.fillStyle = skinBase;
    ctx.beginPath();
    ctx.ellipse(0, headCy, 12.2, 13.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Layered Hair
    ctx.fillStyle = hairColor;
    ctx.beginPath();
    ctx.arc(0, headCy - 3.5, 13.2, Math.PI * 0.92, Math.PI * 2.08);
    ctx.quadraticCurveTo(9, headCy - 9, 2, headCy - 8.5);
    ctx.quadraticCurveTo(-7, headCy - 9, -12.5, headCy - 2);
    ctx.closePath();
    ctx.fill();

    // Eyes & eyebrows
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(-4.3, headCy - 1.5, 1.45, 0, Math.PI * 2);
    ctx.arc(4.3, headCy - 1.5, 1.45, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = hairColor;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(-7, headCy - 5);
    ctx.lineTo(-2, headCy - 4.7);
    ctx.moveTo(2, headCy - 4.7);
    ctx.lineTo(7, headCy - 5);
    ctx.stroke();

    // Subtle nose
    ctx.strokeStyle = skinShadow;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(0, headCy - 1);
    ctx.lineTo(-0.8, headCy + 3);
    ctx.lineTo(1, headCy + 3.4);
    ctx.stroke();

    // Mouth (calling or listening)
    if (isSpeaking) {
      ctx.fillStyle = '#7f1d1d';
      ctx.beginPath();
      ctx.ellipse(0, headCy + 7.2, 3.2, 3.8, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = '#9a3412';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(0, headCy + 6, 3.2, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }

    // Arms: Raised cupping mouth when speaking, or relaxed listening posture
    ctx.strokeStyle = jacketMain;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (isSpeaking) {
      // Cupping both hands near mouth to project voice in both directions!
      ctx.beginPath();
      ctx.moveTo(-15, torsoY + 9);
      ctx.lineTo(-21, torsoY + 21);
      ctx.lineTo(-9, headCy + 8);
      ctx.moveTo(15, torsoY + 9);
      ctx.lineTo(21, torsoY + 21);
      ctx.lineTo(9, headCy + 8);
      ctx.stroke();

      ctx.fillStyle = skinBase;
      ctx.beginPath();
      ctx.arc(-8, headCy + 8, 3.8, 0, Math.PI * 2);
      ctx.arc(8, headCy + 8, 3.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // One hand listening near ear if echo arriving, otherwise natural stance
      ctx.beginPath();
      ctx.moveTo(-15, torsoY + 9);
      ctx.lineTo(-19, torsoY + 26);
      ctx.lineTo(-16, -42);
      ctx.moveTo(15, torsoY + 9);
      ctx.lineTo(19, torsoY + 26);
      ctx.lineTo(16, -42);
      ctx.stroke();

      ctx.fillStyle = skinBase;
      ctx.beginPath();
      ctx.arc(-16, -40, 3.6, 0, Math.PI * 2);
      ctx.arc(16, -40, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Directional Ear Reception Arcs when 1st..5th Echo hits!
    if (hearingPulse > 0.05) {
      ctx.save();
      for (let r = 1; r <= 2; r++) {
        ctx.strokeStyle = `rgba(16, 185, 129, ${hearingPulse * (1 - r * 0.22)})`;
        ctx.lineWidth = 2.2;
        if (hearingFrom === 'left' || hearingFrom === 'both') {
          ctx.beginPath();
          ctx.arc(-14, headCy + 1, 6 + r * 6, Math.PI * 0.65, Math.PI * 1.35);
          ctx.stroke();
        }
        if (hearingFrom === 'right' || hearingFrom === 'both') {
          ctx.beginPath();
          ctx.arc(14, headCy + 1, 6 + r * 6, -Math.PI * 0.35, Math.PI * 0.35);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    mouthLocalX = 0;
    mouthLocalY = headCy + 7;
  } else {
    // --- WELL RIM POSE: Realistic person leaning safely at well mouth calling downward ---
    // Upper legs/stance beside well curb
    ctx.fillStyle = pantsMain;
    ctx.beginPath();
    ctx.moveTo(-26, -34);
    ctx.lineTo(-14, -34);
    ctx.lineTo(-12, -4);
    ctx.lineTo(-24, -4);
    ctx.closePath();
    ctx.fill();

    // Shoe
    ctx.fillStyle = shoeMain;
    ctx.beginPath();
    ctx.roundRect(-26, -6, 18, 6.5, 3);
    ctx.fill();

    // Leaning Torso
    ctx.fillStyle = jacketMain;
    ctx.beginPath();
    ctx.moveTo(-25, -34);
    ctx.lineTo(-12, -34);
    ctx.lineTo(-2, -62);
    ctx.lineTo(-15, -66);
    ctx.closePath();
    ctx.fill();

    // Head angled downward into well
    const headCx = -1;
    const headCy = -72;
    headTopLocalY = headCy - 14;

    ctx.fillStyle = skinBase;
    ctx.beginPath();
    ctx.arc(headCx, headCy, 11.5, 0, Math.PI * 2);
    ctx.fill();

    // Hair
    ctx.fillStyle = hairColor;
    ctx.beginPath();
    ctx.arc(headCx - 2, headCy - 3, 12, Math.PI * 0.78, Math.PI * 1.98);
    ctx.closePath();
    ctx.fill();

    // Eye looking down
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(headCx + 6, headCy + 1, 1.4, 0, Math.PI * 2);
    ctx.fill();

    // Arm gripping well rim & holding small acoustic emitter
    ctx.strokeStyle = jacketDark;
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-11, -56);
    ctx.lineTo(-5, -40);
    ctx.lineTo(2, -34);
    ctx.stroke();

    ctx.fillStyle = skinBase;
    ctx.beginPath();
    ctx.arc(3, -34, 3.4, 0, Math.PI * 2);
    ctx.fill();

    mouthLocalX = headCx + 6;
    mouthLocalY = headCy + 8;
  }

  ctx.restore();

  return {
    mouthX: x + mouthLocalX * scale,
    mouthY: groundY + mouthLocalY * scale,
    headTopY: groundY + headTopLocalY * scale,
  };
}
