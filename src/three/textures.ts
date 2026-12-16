import * as THREE from 'three';

// ============================================================================
// 2. PROCEDURAL PBR TEXTURES (High-Contrast White Filters, Brushed Aluminum)
// ============================================================================

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function createBrushedPanelTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Metallic brushed silver gradient
  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#dde2e8');
  grad.addColorStop(0.45, '#c1c8d1');
  grad.addColorStop(1, '#a3acb7');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Fine horizontal anisotropic brushed metal lines
  for (let y = 0; y < 512; y++) {
    const a = ((y * 17) % 10) * 0.007 + 0.015;
    ctx.fillStyle =
      y % 2 === 0 ? `rgba(255,255,255,${a})` : `rgba(15,23,42,${a * 0.8})`;
    ctx.fillRect(0, y, 512, 1);
  }

  // Subtle top bevel sheen
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(0, 0, 512, 8);

  // Brand wordmark
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 36px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('coway', 256, 62);

  // LED Status Labels Row
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText('SSS', 112, 146);
  ctx.font = '700 18px system-ui, sans-serif';
  ctx.fillText('ECO', 212, 144);
  ctx.fillText('LOW', 306, 144);
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.fillText('❄', 400, 149);

  // Subtle hairline divider
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(40, 250);
  ctx.lineTo(472, 250);
  ctx.stroke();

  // Rotary selector markings
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText('💧', 388, 308);
  ctx.fillText('❄', 458, 384);

  // PUSH safety text
  ctx.fillStyle = '#991b1b';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillText('PUSH', 124, 305);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

// Uniform pure white cartridge with crisp, high-contrast black text ONLY (NO color coding!)
// Repeated cleanly on both opposite sides so text is always readable from left-front camera
export function createWhiteFilterLabelTexture(
  name: string,
  shortDesc: string,
  maxAnisotropy = 4
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Clean uniform matte white surface
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 1024, 512);

  // Very subtle light-grey technical trim lines (strictly neutral, zero color coding)
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, 96, 1024, 5);
  ctx.fillRect(0, 316, 1024, 5);

  const drawLabelBlock = (cx: number) => {
    ctx.textAlign = 'center';

    // Brand header
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
    ctx.fillText('coway  •  GENUINE FILTER', cx, 142);

    // High-contrast crisp black filter title
    ctx.fillStyle = '#020617';
    ctx.font = '900 40px system-ui, -apple-system, sans-serif';
    ctx.fillText(name, cx, 210);

    // Short Thai role text
    ctx.fillStyle = '#1e293b';
    ctx.font = '700 24px system-ui, -apple-system, sans-serif';
    ctx.fillText(shortDesc, cx, 260);

    // Technical series code
    ctx.fillStyle = '#64748b';
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillText('CHP-264L NEO PLUS', cx, 298);

    // Monochrome barcode
    ctx.fillStyle = '#0f172a';
    for (let i = 0; i < 20; i++) {
      ctx.fillRect(cx - 88 + i * 9, 344, i % 3 === 0 ? 4 : 2, 46);
    }
  };

  // Draw on both front/left faces for effortless legibility from any side angle
  drawLabelBlock(256);
  drawLabelBlock(768);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

export function createGrateTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#d1d5db';
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = '#1e293b';
  for (let y = 18; y < 238; y += 22) {
    for (let x = 18; x < 238; x += 26) {
      drawRoundedRectPath(ctx, x, y, 16, 10, 4);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}
