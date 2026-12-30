import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* -------------------------------------------------------------------------- */
/* 1. Sticky Navigation Scroll State                                          */
/* -------------------------------------------------------------------------- */
function initNav() {
  const nav = document.getElementById('site-nav');
  if (!nav) return;
  const update = () => {
    nav.classList.toggle('is-scrolled', window.scrollY > 24);
  };
  update();
  window.addEventListener('scroll', update, { passive: true });
}

/* -------------------------------------------------------------------------- */
/* 2. Copy Buttons (Agent Skills & Shell Commands)                            */
/* -------------------------------------------------------------------------- */
function initCopyButtons() {
  const buttons = document.querySelectorAll<HTMLElement>('[data-copy]');
  buttons.forEach((btn) => {
    let timer: number | undefined;
    btn.addEventListener('click', async () => {
      const text = btn.dataset.copy;
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      const status =
        btn.querySelector<HTMLElement>('.copy-row__btn') ?? btn;
      const original = status.dataset.origLabel ?? status.textContent ?? 'Copy';
      status.dataset.origLabel = original;
      status.textContent = 'Copied';
      btn.dataset.copied = 'true';

      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        status.textContent = original;
        delete btn.dataset.copied;
      }, 1700);
    });
  });
}

/* -------------------------------------------------------------------------- */
/* 3. Hero Hardware -> Digital Blueprint Scroll Choreography                  */
/* -------------------------------------------------------------------------- */
function initHeroScroll() {
  const stage = document.getElementById('hero-stage');
  const tabletFrame = document.getElementById('hero-tablet-frame');
  const blueprint = document.getElementById('hero-blueprint');
  const stylus = document.getElementById('hero-stylus');
  const stylusBp = document.getElementById('hero-stylus-blueprint');
  const stateText = document.getElementById('hero-stage-state');

  if (!stage || !tabletFrame || !blueprint) return;

  const captionIdle = stateText?.dataset.captionIdle ?? stateText?.textContent ?? '';
  const captionMapped = stateText?.dataset.captionMapped ?? captionIdle;

  if (prefersReducedMotion) {
    blueprint.style.opacity = '0.92';
    if (stylusBp) stylusBp.style.opacity = '0.92';
    if (stateText) stateText.textContent = captionMapped;
    return;
  }

  gsap.set(tabletFrame, {
    rotateX: 16,
    scale: 0.94,
    y: 12,
    transformPerspective: 1400,
  });

  if (stylus) {
    gsap.set(stylus, { y: 24, rotate: 4 });
  }

  const tl = gsap.timeline({
    scrollTrigger: {
      trigger: stage,
      start: 'top 78%',
      end: 'bottom 42%',
      scrub: 0.7,
      onUpdate: (self) => {
        if (!stateText) return;
        stateText.textContent = self.progress > 0.48 ? captionMapped : captionIdle;
      },
    },
  });

  tl.to(tabletFrame, { rotateX: 0, scale: 1, y: 0, ease: 'none' }, 0)
    .to(blueprint, { opacity: 0.96, ease: 'none' }, 0.25);

  if (stylus) {
    tl.to(stylus, { y: 0, rotate: 0, ease: 'none' }, 0);
  }
  if (stylusBp) {
    tl.to(stylusBp, { opacity: 0.95, ease: 'none' }, 0.35);
  }
}

/* -------------------------------------------------------------------------- */
/* 4. Section 02: Make It Yours (Interactive Express Keys, Ring & Profiles)   */
/* -------------------------------------------------------------------------- */
function initMakeItYours() {
  const stage = document.getElementById('remap-stage');
  if (!stage) return;

  type ProfileKey = 'all' | 'krita' | 'blender' | 'inkscape';
  type RingModeKey = 'zoom' | 'brush' | 'scroll';

  const profiles: Record<ProfileKey, Record<string, string>> = {
    all: {
      'express.1': 'Ctrl + Z',
      'express.2': 'Ctrl + Shift + Z',
      'express.3': 'B',
      'express.4': 'E',
      'express.5': 'Space',
      'express.6': 'Tab',
      'express.7': '[',
      'express.8': ']',
      'express.9': 'Ctrl + S',
      'express.10': 'Escape',
      'express.11': 'Right click',
      'express.12': 'Ctrl + D',
    },
    krita: {
      'express.1': 'Ctrl + Z',
      'express.2': 'Ctrl + Shift + Z',
      'express.3': 'B · Freehand',
      'express.4': 'E · Eraser',
      'express.5': 'Space · Pan',
      'express.6': 'M · Mirror',
      'express.7': '[ · Smaller',
      'express.8': '] · Larger',
      'express.9': 'Shift · Resize',
      'express.10': 'Ctrl · Picker',
      'express.11': 'Tab · Canvas',
      'express.12': 'Ctrl + S',
    },
    blender: {
      'express.1': 'Ctrl + Z',
      'express.2': 'Shift + Ctrl + Z',
      'express.3': 'G · Grab',
      'express.4': 'S · Scale',
      'express.5': 'Shift + MMB',
      'express.6': 'Tab · Edit',
      'express.7': 'F · Radius',
      'express.8': 'Shift + F',
      'express.9': 'X · Smooth',
      'express.10': 'Numpad 5',
      'express.11': 'Middle click',
      'express.12': 'Ctrl + S',
    },
    inkscape: {
      'express.1': 'Ctrl + Z',
      'express.2': 'Ctrl + Y',
      'express.3': 'P · Pen tool',
      'express.4': 'N · Node tool',
      'express.5': 'Space · Pan',
      'express.6': 'S · Select',
      'express.7': 'Ctrl + G',
      'express.8': 'Ctrl + Shift + G',
      'express.9': 'Ctrl + D',
      'express.10': 'Escape',
      'express.11': 'Right click',
      'express.12': 'Ctrl + S',
    },
  };

  const ringModes: Record<RingModeKey, { label: string; pair: string }> = {
    zoom: { label: 'Canvas Zoom', pair: 'Clockwise Zoom in, counterclockwise Zoom out' },
    brush: { label: 'Brush Size', pair: 'Clockwise Increase size, counterclockwise Decrease size' },
    scroll: { label: 'Page Scroll', pair: 'Clockwise Scroll up, counterclockwise Scroll down' },
  };

  const nodes = Array.from(document.querySelectorAll<SVGGElement>('.remap-node'));
  const ringNode = document.querySelector<SVGGElement>('.remap-ring');
  const readoutKey = document.getElementById('remap-readout-key');
  const readoutVal = document.getElementById('remap-readout-val');
  const ringName = document.getElementById('remap-ring-name');
  const ringPair = document.getElementById('remap-ring-pair');
  const profileButtons = document.querySelectorAll<HTMLButtonElement>('[data-profile]');
  const ringButtons = document.querySelectorAll<HTMLButtonElement>('[data-ring-mode]');
  const syncSteps = document.querySelectorAll<HTMLElement>('[data-sync-step]');

  const ringModeMeta: Record<string, { label: string; pair: string }> = { ...ringModes };
  ringButtons.forEach((btn) => {
    const id = btn.dataset.ringMode;
    if (!id) return;
    ringModeMeta[id] = {
      label: btn.dataset.ringLabel ?? ringModeMeta[id]?.label ?? id,
      pair: btn.dataset.ringPair ?? ringModeMeta[id]?.pair ?? '',
    };
  });
  const ringOrder = Array.from(ringButtons)
    .map((b) => b.dataset.ringMode)
    .filter((id): id is RingModeKey => Boolean(id));

  let activeProfile: ProfileKey = 'all';
  let activeControl = nodes[0]?.dataset.controlId ?? 'express.1';
  let activeRingMode: string = ringOrder[0] ?? 'zoom';
  let userTookControl = false;

  const renderState = () => {
    const map = profiles[activeProfile];
    nodes.forEach((n) => {
      const cid = n.dataset.controlId ?? '';
      const val = map[cid] ?? '';
      const textEl = n.querySelector<SVGTextElement>('.remap-node__text');
      if (textEl) textEl.textContent = val;
      const isAct = cid === activeControl;
      n.classList.toggle('is-active', isAct);
      n.setAttribute('aria-label', `${n.dataset.keyLabel ?? cid}: ${val}`);
    });

    if (ringNode) {
      const isRing = activeControl === 'ring';
      ringNode.classList.toggle('is-active', isRing);
    }

    const activeRing = ringModeMeta[activeRingMode] ?? ringModes.zoom;
    if (ringName) ringName.textContent = activeRing.label;
    if (ringPair) ringPair.textContent = activeRing.pair;

    if (readoutKey && readoutVal) {
      if (activeControl === 'ring') {
        readoutKey.textContent = `Touch ring · ${activeRing.label}`;
        readoutVal.textContent = activeRing.pair;
      } else {
        const node = nodes.find((n) => n.dataset.controlId === activeControl);
        readoutKey.textContent = `Press key ${node?.dataset.keyMark ?? '01'}`;
        readoutVal.textContent = map[activeControl] ?? '';
      }
    }

    const activeStepIdx = activeControl === 'ring' ? 2 : activeProfile !== 'all' ? 1 : 0;
    syncSteps.forEach((s) => {
      s.classList.toggle('is-lit', Number(s.dataset.syncStep) === activeStepIdx);
    });
  };

  nodes.forEach((node) => {
    const activate = () => {
      userTookControl = true;
      activeControl = node.dataset.controlId ?? 'express.1';
      renderState();
    };
    node.addEventListener('click', activate);
    node.addEventListener('mouseenter', activate);
    node.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate();
      }
    });
  });

  if (ringNode) {
    const cycleRing = () => {
      userTookControl = true;
      if (activeControl === 'ring') {
        const order = ringOrder.length > 0 ? ringOrder : (['zoom', 'brush', 'scroll'] as RingModeKey[]);
        activeRingMode = order[(order.indexOf(activeRingMode as RingModeKey) + 1) % order.length];
        ringButtons.forEach((b) =>
          b.setAttribute('aria-pressed', String(b.dataset.ringMode === activeRingMode)),
        );
      }
      activeControl = 'ring';
      renderState();
    };
    ringNode.addEventListener('click', cycleRing);
    ringNode.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        cycleRing();
      }
    });
  }

  profileButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      userTookControl = true;
      activeProfile = (btn.dataset.profile as ProfileKey) ?? 'all';
      profileButtons.forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
      renderState();
    });
  });

  ringButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      userTookControl = true;
      activeRingMode = (btn.dataset.ringMode as RingModeKey) ?? 'zoom';
      activeControl = 'ring';
      ringButtons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      renderState();
    });
  });

  renderState();

  // Scroll choreography: highlight physical keys sequentially as you scroll through the section
  if (!prefersReducedMotion) {
    const sequence = ['express.1', 'express.3', 'express.5', 'ring', 'express.9', 'express.12'];
    ScrollTrigger.create({
      trigger: '#remap',
      start: 'top 55%',
      end: 'bottom 45%',
      onUpdate: (self) => {
        if (userTookControl) return;
        const idx = Math.min(sequence.length - 1, Math.floor(self.progress * sequence.length));
        if (sequence[idx] !== activeControl) {
          activeControl = sequence[idx];
          renderState();
        }
      },
    });
  }
}

/* -------------------------------------------------------------------------- */
/* 5. Section 03: Your Tablet. Your Territory. (Interactive Mapping Stage)    */
/* -------------------------------------------------------------------------- */
function initTerritory() {
  const svg = document.getElementById('territory-svg') as SVGSVGElement | null;
  const activeGroup = document.getElementById('active-area-group') as SVGGElement | null;
  const activeFill = document.getElementById('active-area-fill') as SVGRectElement | null;
  const monitorBorder = document.getElementById('monitor-active-border') as SVGRectElement | null;
  const projLeft = document.getElementById('proj-left') as SVGLineElement | null;
  const projRight = document.getElementById('proj-right') as SVGLineElement | null;
  const notch = document.getElementById('area-notch') as SVGPolygonElement | null;
  const readoutSvg = document.getElementById('area-readout-svg');
  const mmReadout = document.getElementById('territory-mm');
  const speedReadout = document.getElementById('territory-speed');

  const hTL = document.getElementById('h-tl');
  const hTR = document.getElementById('h-tr');
  const hBL = document.getElementById('h-bl');
  const hBR = document.getElementById('h-br');

  const monCursor = document.getElementById('monitor-cursor');
  const mcH = document.getElementById('mc-h');
  const mcV = document.getElementById('mc-v');
  const mcRing = document.getElementById('mc-ring');
  const mcDot = document.getElementById('mc-dot');
  const tabCursor = document.getElementById('tablet-cursor');

  if (!svg || !activeGroup || !activeFill || !projLeft || !projRight || !notch) return;

  // Full physical drawing surface in SVG coordinates read from manifest-backed SVG attributes
  const FULL = {
    x: Number(svg.dataset.fullX ?? 289.9),
    y: Number(svg.dataset.fullY ?? 342.2),
    w: Number(svg.dataset.fullW ?? 313.7),
    h: Number(svg.dataset.fullH ?? 196.0),
  };
  const PHYS_W = Number(svg.dataset.physW ?? 254.0);
  const PHYS_H = Number(svg.dataset.physH ?? 158.8);
  const MON = { x: 200, y: 16, w: 440, h: 247.5 };

  const state = {
    x: FULL.x,
    y: FULL.y,
    w: FULL.w,
    h: FULL.h,
    rot: 0,
    mode: 'absolute' as 'absolute' | 'mouse',
  };

  const renderArea = () => {
    const { x, y, w, h, rot, mode } = state;
    const isRel = mode === 'mouse';

    activeFill.setAttribute('x', x.toFixed(1));
    activeFill.setAttribute('y', y.toFixed(1));
    activeFill.setAttribute('width', w.toFixed(1));
    activeFill.setAttribute('height', h.toFixed(1));
    activeFill.setAttribute('stroke-dasharray', isRel ? '7 5' : 'none');

    if (monitorBorder) {
      monitorBorder.setAttribute('stroke-dasharray', isRel ? '7 5' : 'none');
    }

    // Corner handles
    hTL?.setAttribute('x', (x - 3).toFixed(1));
    hTL?.setAttribute('y', (y - 3).toFixed(1));
    hTR?.setAttribute('x', (x + w - 3).toFixed(1));
    hTR?.setAttribute('y', (y - 3).toFixed(1));
    hBL?.setAttribute('x', (x - 3).toFixed(1));
    hBL?.setAttribute('y', (y + h - 3).toFixed(1));
    hBR?.setAttribute('x', (x + w - 3).toFixed(1));
    hBR?.setAttribute('y', (y + h - 3).toFixed(1));

    // Diagonal projection lines from display bottom corners to active tablet top corners
    projLeft.setAttribute('x2', x.toFixed(1));
    projLeft.setAttribute('y2', y.toFixed(1));
    projRight.setAttribute('x2', (x + w).toFixed(1));
    projRight.setAttribute('y2', y.toFixed(1));
    projLeft.setAttribute('stroke-dasharray', isRel ? '4 4' : 'none');
    projRight.setAttribute('stroke-dasharray', isRel ? '4 4' : 'none');
    projLeft.setAttribute('stroke', isRel ? 'rgba(166,161,152,0.28)' : 'rgba(166,161,152,0.52)');
    projRight.setAttribute('stroke', isRel ? 'rgba(166,161,152,0.28)' : 'rgba(166,161,152,0.52)');

    // Edge orientation notch (mirrors app/ui_area.blood draw_edge_orientation_notch)
    const mx = x + w * 0.5;
    const my = y + h * 0.5;
    const s = 5.5;
    let pts = '';
    if (rot === 90) {
      pts = `${x + w + 1},${my} ${x + w - s},${my - s} ${x + w - s},${my + s}`;
    } else if (rot === 180) {
      pts = `${mx},${y + h + 1} ${mx - s},${y + h - s} ${mx + s},${y + h - s}`;
    } else if (rot === 270) {
      pts = `${x - 1},${my} ${x + s},${my - s} ${x + s},${my + s}`;
    } else {
      pts = `${mx},${y - 1} ${mx - s},${y + s} ${mx + s},${y + s}`;
    }
    notch.setAttribute('points', pts);

    // Millimeter & reach speed readouts
    const mmW = (w / FULL.w) * PHYS_W;
    const mmH = (h / FULL.h) * PHYS_H;
    const speed = PHYS_W / mmW;
    const dimStr = `${mmW.toFixed(1)} × ${mmH.toFixed(1)} mm`;

    if (readoutSvg) {
      readoutSvg.textContent = isRel ? 'Relative · Mouse mode' : `${dimStr} · ${rot}°`;
    }
    if (mmReadout) mmReadout.textContent = dimStr;
    if (speedReadout) speedReadout.textContent = isRel ? 'Relative mouse mode' : `${speed.toFixed(2)}× reach`;
  };

  const applyPreset = (preset: string) => {
    let tw = FULL.w;
    let th = FULL.h;
    if (preset === 'ratio') {
      // Exact 16:9 ratio locked to full tablet width
      tw = FULL.w;
      th = FULL.h * ((254.0 * (9 / 16)) / 158.8);
    } else if (preset === '75') {
      tw = FULL.w * 0.75;
      th = FULL.h * 0.675;
    } else if (preset === '50') {
      tw = FULL.w * 0.5;
      th = FULL.h * 0.45;
    }
    const tx = FULL.x + (FULL.w - tw) * 0.5;
    const ty = FULL.y + (FULL.h - th) * 0.5;

    if (prefersReducedMotion) {
      state.x = tx;
      state.y = ty;
      state.w = tw;
      state.h = th;
      renderArea();
    } else {
      gsap.to(state, {
        x: tx,
        y: ty,
        w: tw,
        h: th,
        duration: 0.45,
        ease: 'power3.out',
        overwrite: true,
        onUpdate: renderArea,
      });
    }
  };

  const presetBtns = document.querySelectorAll<HTMLButtonElement>('[data-area-preset]');
  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      presetBtns.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      applyPreset(btn.dataset.areaPreset ?? 'full');
    });
  });

  const rotBtns = document.querySelectorAll<HTMLButtonElement>('[data-area-rot]');
  rotBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.rot = Number(btn.dataset.areaRot ?? 0);
      rotBtns.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      renderArea();
    });
  });

  const modeBtns = document.querySelectorAll<HTMLButtonElement>('[data-area-mode]');
  modeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mode = (btn.dataset.areaMode as 'absolute' | 'mouse') ?? 'absolute';
      modeBtns.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      renderArea();
    });
  });

  // Helper: client pointer -> SVG viewBox coordinates
  const toSvgPt = (e: PointerEvent) => {
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const ctm = svg.getScreenCTM();
    return ctm ? pt.matrixTransform(ctm.inverse()) : { x: 0, y: 0 };
  };

  // Drag active area + live 1:1 cursor projection onto display
  let dragging = false;
  let grabDx = 0;
  let grabDy = 0;

  activeGroup.addEventListener('pointerdown', (e) => {
    const p = toSvgPt(e);
    dragging = true;
    grabDx = p.x - state.x;
    grabDy = p.y - state.y;
    activeGroup.setPointerCapture(e.pointerId);
  });

  activeGroup.addEventListener('pointermove', (e) => {
    const p = toSvgPt(e);
    if (dragging) {
      const minX = FULL.x;
      const maxX = FULL.x + FULL.w - state.w;
      const minY = FULL.y;
      const maxY = FULL.y + FULL.h - state.h;
      state.x = Math.min(maxX, Math.max(minX, p.x - grabDx));
      state.y = Math.min(maxY, Math.max(minY, p.y - grabDy));
      renderArea();
    }

    // Map tablet pointer inside active area onto the 2560x1440 monitor plane
    let u = Math.min(1, Math.max(0, (p.x - state.x) / state.w));
    let v = Math.min(1, Math.max(0, (p.y - state.y) / state.h));

    // Apply rotation transform
    let mu = u;
    let mv = v;
    if (state.rot === 90) {
      mu = v;
      mv = 1 - u;
    } else if (state.rot === 180) {
      mu = 1 - u;
      mv = 1 - v;
    } else if (state.rot === 270) {
      mu = 1 - v;
      mv = u;
    }

    const sx = MON.x + mu * MON.w;
    const sy = MON.y + mv * MON.h;

    if (monCursor && mcH && mcV && mcRing && mcDot && tabCursor) {
      monCursor.setAttribute('opacity', '1');
      mcH.setAttribute('y1', sy.toFixed(1));
      mcH.setAttribute('y2', sy.toFixed(1));
      mcV.setAttribute('x1', sx.toFixed(1));
      mcV.setAttribute('x2', sx.toFixed(1));
      mcRing.setAttribute('cx', sx.toFixed(1));
      mcRing.setAttribute('cy', sy.toFixed(1));
      mcDot.setAttribute('cx', sx.toFixed(1));
      mcDot.setAttribute('cy', sy.toFixed(1));

      tabCursor.setAttribute('opacity', '1');
      tabCursor.setAttribute('cx', Math.min(state.x + state.w, Math.max(state.x, p.x)).toFixed(1));
      tabCursor.setAttribute('cy', Math.min(state.y + state.h, Math.max(state.y, p.y)).toFixed(1));
    }
  });

  const endDrag = () => {
    dragging = false;
  };
  activeGroup.addEventListener('pointerup', endDrag);
  activeGroup.addEventListener('pointercancel', endDrag);
  activeGroup.addEventListener('pointerleave', () => {
    if (!dragging) {
      monCursor?.setAttribute('opacity', '0');
      tabCursor?.setAttribute('opacity', '0');
    }
  });

  renderArea();
}

/* -------------------------------------------------------------------------- */
/* 6. Section 04: Every Stroke, Intentional. (Pressure Curve + Ink Canvas)    */
/* -------------------------------------------------------------------------- */
function initPressure() {
  const svg = document.getElementById('pressure-svg') as SVGSVGElement | null;
  const pathEl = document.getElementById('pressure-path');
  const areaEl = document.getElementById('pressure-area');
  const guideH = document.getElementById('pressure-guide-h');
  const guideV = document.getElementById('pressure-guide-v');
  const handle = document.getElementById('pressure-handle');
  const handleHalo = document.getElementById('pressure-handle-halo');
  const handleOuter = document.getElementById('pressure-handle-outer');
  const slider = document.getElementById('pressure-slider') as HTMLInputElement | null;
  const midText = document.getElementById('pressure-mid');
  const gammaText = document.getElementById('pressure-gamma');
  const presetBtns = document.querySelectorAll<HTMLButtonElement>('[data-gamma]');
  const resetBtn = document.getElementById('pressure-reset');
  const clearBtn = document.getElementById('stroke-clear');
  const canvas = document.getElementById('stroke-canvas') as HTMLCanvasElement | null;
  const strokeHint = document.getElementById('stroke-hint');

  if (!svg || !pathEl || !areaEl || !slider || !canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const X0 = 46;
  const W = 500;
  const Y0 = 16;
  const H = 222;
  const Y1 = Y0 + H;

  let gamma = 1.15;
  let userStrokes: Array<Array<{ x: number; y: number; p: number }>> = [];
  let activeStroke: Array<{ x: number; y: number; p: number }> | null = null;

  const clampGamma = (g: number) => Math.min(3.2, Math.max(0.25, Math.round(g * 20) / 20));

  const drawStrokeCanvas = () => {
    const cw = canvas.width;
    const ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    // Subtle baseline guide
    ctx.strokeStyle = 'rgba(237, 233, 223, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(28, ch / 2);
    ctx.lineTo(cw - 28, ch / 2);
    ctx.stroke();

    const renderRibbon = (pts: Array<{ x: number; y: number; p: number }>, isDemo: boolean) => {
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        const outP = Math.pow(Math.min(1, Math.max(0.02, b.p)), gamma);
        const width = 1.5 + outP * 26;
        const alpha = 0.25 + outP * 0.75;

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = width;
        ctx.strokeStyle = isDemo
          ? `rgba(237, 233, 223, ${alpha.toFixed(3)})`
          : `rgba(216, 59, 56, ${alpha.toFixed(3)})`;
        ctx.stroke();
      }
    };

    if (userStrokes.length === 0) {
      // Sweeping pressure-modulated demonstration stroke: 0% -> 100% -> 0% pressure ramp
      const demo: Array<{ x: number; y: number; p: number }> = [];
      const steps = 110;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = 44 + t * (cw - 88);
        const y = ch * 0.52 - Math.sin(t * Math.PI * 2) * (ch * 0.22);
        // Bell-shaped input force profile peaking smoothly around 55% of stroke
        const p = Math.sin(t * Math.PI);
        demo.push({ x, y, p });
      }
      renderRibbon(demo, true);
    } else {
      userStrokes.forEach((s) => renderRibbon(s, false));
    }
  };

  const renderCurve = () => {
    const segs = 48;
    const pts: string[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const out = Math.pow(t, gamma);
      const px = X0 + t * W;
      const py = Y1 - out * H;
      pts.push(`${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`);
    }
    const d = pts.join(' ');
    pathEl.setAttribute('d', d);
    areaEl.setAttribute('d', `${d} L${X0 + W},${Y1} L${X0},${Y1} Z`);

    const midOut = Math.pow(0.5, gamma);
    const mx = X0 + W * 0.5;
    const my = Y1 - midOut * H;

    guideH?.setAttribute('y1', my.toFixed(1));
    guideH?.setAttribute('y2', my.toFixed(1));
    guideV?.setAttribute('y1', my.toFixed(1));

    handleHalo?.setAttribute('cx', mx.toFixed(1));
    handleHalo?.setAttribute('cy', my.toFixed(1));
    handleOuter?.setAttribute('cx', mx.toFixed(1));
    handleOuter?.setAttribute('cy', my.toFixed(1));
    handle?.setAttribute('aria-valuenow', gamma.toFixed(2));

    slider.value = gamma.toFixed(2);
    if (midText) midText.textContent = `50% input → ${Math.round(midOut * 100)}% output`;
    if (gammaText) gammaText.textContent = gamma.toFixed(2);

    presetBtns.forEach((b) => {
      const g = Number(b.dataset.gamma);
      b.setAttribute('aria-pressed', String(Math.abs(g - gamma) <= 0.03));
    });

    drawStrokeCanvas();
  };

  slider.addEventListener('input', () => {
    gamma = clampGamma(Number(slider.value));
    renderCurve();
  });

  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = Number(btn.dataset.gamma ?? 1);
      if (prefersReducedMotion) {
        gamma = target;
        renderCurve();
      } else {
        const obj = { g: gamma };
        gsap.to(obj, {
          g: target,
          duration: 0.35,
          ease: 'power2.out',
          onUpdate: () => {
            gamma = obj.g;
            renderCurve();
          },
          onComplete: () => {
            gamma = target;
            renderCurve();
          },
        });
      }
    });
  });

  resetBtn?.addEventListener('click', () => {
    gamma = 1.0;
    renderCurve();
  });

  // Draggable midpoint handle on SVG curve
  if (handle) {
    let draggingMid = false;
    const updateFromPointer = (e: PointerEvent) => {
      const pt = svg.createSVGPoint();
      pt.x = e.clientX;
      pt.y = e.clientY;
      const ctm = svg.getScreenCTM();
      if (!ctm) return;
      const p = pt.matrixTransform(ctm.inverse());
      const out = Math.min(0.84, Math.max(0.11, (Y1 - p.y) / H));
      // Solve 0.5^gamma = out => gamma = ln(out) / ln(0.5)
      gamma = clampGamma(Math.log(out) / Math.log(0.5));
      renderCurve();
    };

    handle.addEventListener('pointerdown', (e) => {
      draggingMid = true;
      handle.setPointerCapture(e.pointerId);
      updateFromPointer(e);
    });
    handle.addEventListener('pointermove', (e) => {
      if (draggingMid) updateFromPointer(e);
    });
    const stopMid = () => {
      draggingMid = false;
    };
    handle.addEventListener('pointerup', stopMid);
    handle.addEventListener('pointercancel', stopMid);
  }

  // Interactive sketching pad (real stylus pressure if available, velocity-mapped if mouse)
  const canvasPt = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  let lastPt: { x: number; y: number } | null = null;
  let simPressure = 0.25;

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    const pt = canvasPt(e);
    const p = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.35;
    simPressure = p;
    lastPt = pt;
    activeStroke = [{ x: pt.x, y: pt.y, p }];
    userStrokes.push(activeStroke);
    if (strokeHint) {
      strokeHint.textContent =
        e.pointerType === 'pen'
          ? 'Live stylus pressure active'
          : 'Simulated pressure · adjusts live with curve';
    }
    drawStrokeCanvas();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!activeStroke || !lastPt) return;
    const pt = canvasPt(e);
    const dist = Math.hypot(pt.x - lastPt.x, pt.y - lastPt.y);
    if (dist < 2) return;

    let p: number;
    if (e.pointerType === 'pen' && e.pressure > 0) {
      p = e.pressure;
    } else {
      // Slower deliberate movement = heavier pressure, fast flick = light taper
      const target = Math.min(0.95, Math.max(0.18, 0.92 - dist * 0.018));
      simPressure = simPressure * 0.72 + target * 0.28;
      p = simPressure;
    }

    activeStroke.push({ x: pt.x, y: pt.y, p });
    lastPt = pt;
    drawStrokeCanvas();
  });

  const endStroke = () => {
    activeStroke = null;
    lastPt = null;
  };
  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);

  clearBtn?.addEventListener('click', () => {
    userStrokes = [];
    if (strokeHint) strokeHint.textContent = 'Draw directly below to feel the curve';
    drawStrokeCanvas();
  });

  renderCurve();
}

/* -------------------------------------------------------------------------- */
/* 7. Showcase Tabs, Benchmark Tabs & Install Tabs                            */
/* -------------------------------------------------------------------------- */
function initTabs(tabAttr: string, panelAttr: string) {
  const tabs = document.querySelectorAll<HTMLButtonElement>(`[data-${tabAttr}]`);
  const panels = document.querySelectorAll<HTMLElement>(`[data-${panelAttr}]`);
  if (!tabs.length) return;

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.getAttribute(`data-${tabAttr}`);
      tabs.forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
      panels.forEach((p) => {
        const show = p.getAttribute(`data-${panelAttr}`) === target;
        p.hidden = !show;
      });
    });
  });
}

/* -------------------------------------------------------------------------- */
/* 8. Editorial Scroll Reveals & Benchmark Bar Trigger                        */
/* -------------------------------------------------------------------------- */
function initReveals() {
  const bench = document.getElementById('benchmarks');
  if (bench) {
    if (prefersReducedMotion) {
      bench.classList.add('is-inview');
    } else {
      ScrollTrigger.create({
        trigger: bench,
        start: 'top 78%',
        once: true,
        onEnter: () => bench.classList.add('is-inview'),
      });
    }
  }

  if (prefersReducedMotion) return;

  const revealEls = document.querySelectorAll<HTMLElement>('[data-reveal]');
  revealEls.forEach((el) => {
    gsap.fromTo(
      el,
      { opacity: 0, y: 24 },
      {
        opacity: 1,
        y: 0,
        duration: 0.72,
        ease: 'power3.out',
        clearProps: 'transform',
        scrollTrigger: {
          trigger: el,
          start: 'top 86%',
          once: true,
        },
      },
    );
  });
}

/* -------------------------------------------------------------------------- */
/* Boot                                                                       */
/* -------------------------------------------------------------------------- */
initNav();
initCopyButtons();
initHeroScroll();
initMakeItYours();
initTerritory();
initPressure();
initTabs('showcase-tab', 'showcase-panel');
initTabs('bench-tab', 'bench-panel');
initTabs('install-tab', 'install-panel');
initReveals();
