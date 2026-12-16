/**
 * PatronWall v1.3.0 Live Stream Canvas.
 * Renders an animated 16:9 gameplay feed ("Neon Orbit Run") behind the real OBS overlay iframes
 * so streamers can see /overlay/alerts alpha transparency over moving content.
 * 100% local Canvas 2D drawing: zero external assets, zero network requests, zero DOM string sinks.
 */
(function () {
  'use strict';

  const TAU = Math.PI * 2;

  const scene = {
    canvas: null,
    ctx: null,
    rafId: 0,
    running: false,
    startMs: 0,
    width: 0,
    height: 0,
    dpr: 1,
    stars: [],
    resizeObserver: null,
  };

  function seededRandom(seed) {
    let s = seed >>> 0;
    return function next() {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function buildStars() {
    const rand = seededRandom(20261213);
    scene.stars = [];
    for (let i = 0; i < 140; i += 1) {
      scene.stars.push({
        x: rand(),
        y: rand() * 0.5,
        r: 0.4 + rand() * 1.3,
        twinkle: rand() * TAU,
        speed: 0.004 + rand() * 0.012,
      });
    }
  }

  function resize() {
    if (!scene.canvas) return;
    const rect = scene.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (w !== scene.canvas.width || h !== scene.canvas.height) {
      scene.canvas.width = w;
      scene.canvas.height = h;
    }
    scene.width = w;
    scene.height = h;
    scene.dpr = dpr;
  }

  function drawSky(ctx, w, h, horizon) {
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, '#07061a');
    sky.addColorStop(0.55, '#1c0b3d');
    sky.addColorStop(1, '#5a1255');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizon);
  }

  function drawStars(ctx, w, horizon, t) {
    for (const star of scene.stars) {
      const x = ((star.x - t * star.speed) % 1 + 1) % 1;
      const alpha = 0.45 + 0.55 * Math.abs(Math.sin(star.twinkle + t * 1.7));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#f5f3ff';
      ctx.beginPath();
      ctx.arc(x * w, star.y * horizon * 1.6, star.r * scene.dpr, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawSun(ctx, w, horizon, t) {
    const cx = w * 0.5;
    const radius = horizon * 0.42;
    const cy = horizon - radius * 0.18;
    const sun = ctx.createLinearGradient(0, cy - radius, 0, cy + radius);
    sun.addColorStop(0, '#ffd166');
    sun.addColorStop(0.5, '#ff7a59');
    sun.addColorStop(1, '#ef4466');

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, horizon);
    ctx.clip();
    ctx.shadowColor = 'rgba(255, 110, 120, 0.65)';
    ctx.shadowBlur = 40 * scene.dpr;
    ctx.fillStyle = sun;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Animated horizontal cut bands drifting downward across the lower half of the sun.
    ctx.fillStyle = '#3a0f4c';
    const bandCount = 7;
    for (let i = 0; i < bandCount; i += 1) {
      const phase = ((i / bandCount) + (t * 0.08)) % 1;
      const y = cy + phase * radius;
      const thickness = Math.max(1, phase * radius * 0.11);
      ctx.fillRect(cx - radius, y, radius * 2, thickness);
    }
    ctx.restore();
  }

  function drawMountains(ctx, w, horizon, t, layer) {
    const speed = layer === 0 ? 0.012 : 0.03;
    const heightScale = layer === 0 ? 0.26 : 0.17;
    const color = layer === 0 ? '#2b0f47' : '#160a2c';
    const offset = (t * speed * w) % w;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, horizon);
    const peaks = 9;
    for (let rep = -1; rep <= 1; rep += 1) {
      for (let i = 0; i <= peaks; i += 1) {
        const x = rep * w + (i / peaks) * w - offset;
        const peak = Math.abs(Math.sin(i * 1.91 + layer * 2.3)) * 0.7 + 0.3;
        const y = horizon - horizon * heightScale * peak * (i % 2 === 0 ? 1 : 0.55);
        ctx.lineTo(x, y);
      }
    }
    ctx.lineTo(w, horizon);
    ctx.closePath();
    ctx.fill();
  }

  function drawGridFloor(ctx, w, h, horizon, t) {
    const floor = ctx.createLinearGradient(0, horizon, 0, h);
    floor.addColorStop(0, '#2a0b3f');
    floor.addColorStop(1, '#07051a');
    ctx.fillStyle = floor;
    ctx.fillRect(0, horizon, w, h - horizon);

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 79, 216, 0.75)';
    ctx.lineWidth = Math.max(1, 1.4 * scene.dpr);
    ctx.shadowColor = 'rgba(255, 79, 216, 0.8)';
    ctx.shadowBlur = 8 * scene.dpr;

    // Horizontal lines rushing toward the viewer (perspective spacing).
    const rows = 14;
    const scroll = (t * 0.9) % 1;
    for (let i = 0; i < rows; i += 1) {
      const z = (i + scroll) / rows;
      const y = horizon + (h - horizon) * Math.pow(z, 2.2);
      ctx.globalAlpha = Math.min(1, z * 1.4);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Vertical lines converging on the vanishing point.
    ctx.globalAlpha = 0.85;
    const vx = w * 0.5;
    const cols = 22;
    for (let i = -cols; i <= cols; i += 1) {
      const xBottom = vx + (i / cols) * w * 1.6;
      ctx.beginPath();
      ctx.moveTo(vx + (i / cols) * w * 0.04, horizon);
      ctx.lineTo(xBottom, h);
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function project(laneX, z, w, h, horizon) {
    const depth = Math.pow(z, 2.2);
    const y = horizon + (h - horizon) * depth;
    const x = w * 0.5 + laneX * w * 0.8 * depth;
    return { x, y, scale: depth };
  }

  function drawPylons(ctx, w, h, horizon, t) {
    const lanes = [-0.55, 0.55, -0.9, 0.9];
    for (let i = 0; i < 8; i += 1) {
      const z = ((i / 8) + t * 0.22) % 1;
      const lane = lanes[i % lanes.length];
      const p = project(lane, z, w, h, horizon);
      const ph = Math.max(2, 120 * p.scale * scene.dpr);
      const pw = Math.max(1, 16 * p.scale * scene.dpr);
      ctx.save();
      ctx.globalAlpha = Math.min(1, z * 1.6);
      ctx.shadowColor = i % 2 === 0 ? 'rgba(76, 215, 246, 0.9)' : 'rgba(255, 209, 102, 0.9)';
      ctx.shadowBlur = 14 * scene.dpr;
      ctx.fillStyle = i % 2 === 0 ? '#4cd7f6' : '#ffd166';
      ctx.fillRect(p.x - pw / 2, p.y - ph, pw, ph);
      ctx.restore();
    }
  }

  function drawOrbs(ctx, w, h, horizon, t) {
    for (let i = 0; i < 5; i += 1) {
      const z = ((i / 5) + t * 0.3 + 0.1) % 1;
      const lane = Math.sin(i * 2.1 + t * 0.6) * 0.35;
      const p = project(lane, z, w, h, horizon);
      const r = Math.max(1, 14 * p.scale * scene.dpr);
      const bob = Math.sin(t * 4 + i) * 6 * p.scale * scene.dpr;
      ctx.save();
      ctx.globalAlpha = Math.min(1, z * 1.5);
      const glow = ctx.createRadialGradient(p.x, p.y - r * 3 + bob, 0, p.x, p.y - r * 3 + bob, r * 2.4);
      glow.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
      glow.addColorStop(0.35, 'rgba(78, 222, 163, 0.9)');
      glow.addColorStop(1, 'rgba(78, 222, 163, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y - r * 3 + bob, r * 2.4, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawCraft(ctx, w, h, t) {
    const baseY = h * 0.8;
    const x = w * 0.5 + Math.sin(t * 1.3) * w * 0.17;
    const tilt = Math.cos(t * 1.3) * 0.28;
    const size = h * 0.07;

    // Engine trail
    ctx.save();
    for (let i = 0; i < 10; i += 1) {
      const trailT = t - i * 0.035;
      const tx = w * 0.5 + Math.sin(trailT * 1.3) * w * 0.17;
      ctx.globalAlpha = 0.32 * (1 - i / 10);
      ctx.fillStyle = '#ff4fd8';
      ctx.beginPath();
      ctx.arc(tx, baseY + size * 0.5 + i * size * 0.18, size * 0.22 * (1 - i / 14), 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    ctx.translate(x, baseY);
    ctx.rotate(tilt);
    ctx.shadowColor = 'rgba(76, 215, 246, 0.95)';
    ctx.shadowBlur = 18 * scene.dpr;
    ctx.fillStyle = '#e2e8ff';
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.95, size * 0.55);
    ctx.lineTo(0, size * 0.25);
    ctx.lineTo(-size * 0.95, size * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#4cd7f6';
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.55);
    ctx.lineTo(size * 0.22, size * 0.1);
    ctx.lineTo(-size * 0.22, size * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawHud(ctx, w, h, t) {
    const dpr = scene.dpr;
    const pad = 14 * dpr;
    const font = '"SF Mono", ui-monospace, Menlo, Consolas, monospace';

    // In-game speed gauge (right edge, mid height, clear of goal bar and ticker strips).
    const speed = Math.round(286 + Math.sin(t * 0.9) * 24 + Math.sin(t * 3.1) * 6);
    const gx = w - pad - 120 * dpr;
    const gy = h * 0.52;
    ctx.save();
    ctx.fillStyle = 'rgba(7, 6, 26, 0.55)';
    ctx.fillRect(gx, gy, 120 * dpr, 52 * dpr);
    ctx.strokeStyle = 'rgba(76, 215, 246, 0.55)';
    ctx.lineWidth = dpr;
    ctx.strokeRect(gx, gy, 120 * dpr, 52 * dpr);
    ctx.fillStyle = '#4cd7f6';
    ctx.font = `600 ${10 * dpr}px ${font}`;
    ctx.fillText('SPEED', gx + 10 * dpr, gy + 16 * dpr);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${20 * dpr}px ${font}`;
    ctx.fillText(`${speed} km/h`, gx + 10 * dpr, gy + 40 * dpr);
    ctx.restore();

    // Lap + score (left edge, mid height).
    const lapSeconds = (t % 60).toFixed(2).padStart(5, '0');
    const score = String(Math.floor(48210 + t * 137)).padStart(6, '0');
    const lx = pad;
    const ly = h * 0.52;
    ctx.save();
    ctx.fillStyle = 'rgba(7, 6, 26, 0.55)';
    ctx.fillRect(lx, ly, 132 * dpr, 52 * dpr);
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.55)';
    ctx.lineWidth = dpr;
    ctx.strokeRect(lx, ly, 132 * dpr, 52 * dpr);
    ctx.fillStyle = '#ffd166';
    ctx.font = `600 ${10 * dpr}px ${font}`;
    ctx.fillText(`LAP 2/3 · 0:${lapSeconds}`, lx + 10 * dpr, ly + 16 * dpr);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${20 * dpr}px ${font}`;
    ctx.fillText(score, lx + 10 * dpr, ly + 40 * dpr);
    ctx.restore();
  }

  function drawScanlines(ctx, w, h) {
    ctx.save();
    ctx.globalAlpha = 0.06;
    ctx.fillStyle = '#000000';
    const step = Math.max(2, 3 * scene.dpr);
    for (let y = 0; y < h; y += step) {
      ctx.fillRect(0, y, w, 1);
    }
    ctx.restore();
  }

  function renderFrame(nowMs) {
    if (!scene.running || !scene.ctx) return;
    resize();
    const ctx = scene.ctx;
    const w = scene.width;
    const h = scene.height;
    const t = (nowMs - scene.startMs) / 1000;
    const horizon = Math.round(h * 0.56);

    ctx.clearRect(0, 0, w, h);
    drawSky(ctx, w, h, horizon);
    drawStars(ctx, w, horizon, t);
    drawSun(ctx, w, horizon, t);
    drawMountains(ctx, w, horizon, t, 0);
    drawMountains(ctx, w, horizon, t, 1);
    drawGridFloor(ctx, w, h, horizon, t);
    drawPylons(ctx, w, h, horizon, t);
    drawOrbs(ctx, w, h, horizon, t);
    drawCraft(ctx, w, h, t);
    drawHud(ctx, w, h, t);
    drawScanlines(ctx, w, h);

    scene.rafId = window.requestAnimationFrame(renderFrame);
  }

  function start(canvas) {
    if (!canvas || typeof canvas.getContext !== 'function') return false;
    if (scene.running && scene.canvas === canvas) return true;
    stop();
    scene.canvas = canvas;
    scene.ctx = canvas.getContext('2d');
    if (!scene.ctx) return false;
    if (!scene.stars.length) buildStars();
    scene.running = true;
    scene.startMs = performance.now();
    canvas.dataset.running = 'true';
    if (typeof ResizeObserver === 'function') {
      scene.resizeObserver = new ResizeObserver(() => resize());
      scene.resizeObserver.observe(canvas);
    }
    scene.rafId = window.requestAnimationFrame(renderFrame);
    return true;
  }

  function stop() {
    scene.running = false;
    if (scene.rafId) window.cancelAnimationFrame(scene.rafId);
    scene.rafId = 0;
    if (scene.resizeObserver) {
      scene.resizeObserver.disconnect();
      scene.resizeObserver = null;
    }
    if (scene.canvas) scene.canvas.dataset.running = 'false';
  }

  window.PatronWallLiveCanvas = {
    start,
    stop,
    isRunning: () => scene.running,
  };
})();
