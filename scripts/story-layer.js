(function (global) {
  const LB = global.LB = global.LB || {};

  const DAY_MS = 86400000;
  const DAYS_PER_MONTH = 30.44;
  const ANIM_TARGET_MS = 15000;
  const ANIM_HOLD_MS = 1000;
  const ANIM_SLOW_WINDOW = 40 * DAY_MS;
  const ANIM_SLOW_MIN = 0.15;
  const POP_MS = 300;
  const LABEL_DELAY_MS = 120;
  const LABEL_MS = 250;
  const MARK_FADE_IN_MS = 250;
  const MARK_FADE_OUT_MS = 400;
  const INK = '#0f172a';
  const STRIP_H = 42;
  const PHONE_KPI_SIZES = [22, 20, 18, 16, 14, 13];

  function computeGapSeries(data) {
    const byDay = new Map();
    data.forEach(d => {
      if (!d.date) return;
      const t = d.date.getTime();
      if (!byDay.has(t)) byDay.set(t, []);
      byDay.get(t).push(d);
    });
    const days = Array.from(byDay.keys()).sort((a, b) => a - b);
    let bestOpen = null, bestProp = null;
    const out = [];
    days.forEach(t => {
      byDay.get(t).forEach(d => {
        if (d.os === 1) { if (!bestOpen || d.score > bestOpen.score) bestOpen = d; }
        else if (!bestProp || d.score > bestProp.score) bestProp = d;
      });
      if (bestOpen && bestProp) out.push({ t, gap: bestProp.score - bestOpen.score, open: bestOpen, prop: bestProp });
    });
    return out;
  }

  function frontierRecords(data) {
    const sorted = data.filter(d => d.date).slice().sort((a, b) => a.date - b.date || b.score - a.score);
    const rec = { open: [], prop: [] };
    sorted.forEach(d => {
      const list = d.os === 1 ? rec.open : rec.prop;
      if (!list.length || d.score > list[list.length - 1].score) list.push({ t: d.date.getTime(), score: d.score, model: d.model });
    });
    return rec;
  }

  function monthsBehindAt(rec, t) {
    let open = null;
    for (const r of rec.open) { if (r.t <= t) open = r; else break; }
    if (!open) return 0;
    const first = rec.prop.find(r => r.t <= t && r.score >= open.score);
    if (!first) return 0;
    return (t - first.t) / DAY_MS / DAYS_PER_MONTH;
  }

  function gapKeyPoints(series) {
    if (!series.length) return [];
    const closest = series.reduce((a, b) => (b.gap < a.gap ? b : a));
    const widest = series.reduce((a, b) => (b.gap > a.gap ? b : a));
    const now = series[series.length - 1];
    const keys = [
      { id: 'closest', name: 'Closest', p: closest },
      { id: 'widest', name: 'Widest', p: widest },
      { id: 'now', name: 'Now', p: now }
    ];
    const seen = new Set();
    return keys.filter(k => (seen.has(k.p.t) ? false : seen.add(k.p.t)))
      .map(k => ({ id: k.id, name: k.name, t: k.p.t, gap: k.p.gap, openModel: k.p.open.model, propModel: k.p.prop.model, openScore: k.p.open.score, propScore: k.p.prop.score }));
  }

  function nowMarkLine(data, x, y) {
    const now = gapKeyPoints(computeGapSeries(data)).find(k => k.id === 'now');
    if (!now) return null;
    const at = x(new Date(now.t));
    return [at, y(now.openScore), at, y(now.propScore)];
  }

  function formatGap(question, v, short) {
    const value = question === 'ALL' ? v.toFixed(3) : question === 'LMArena' ? String(Math.round(v)) : v.toFixed(1);
    return `${value} ${short ? 'pts' : 'points'}`;
  }

  function todayUtc() {
    const n = new Date();
    return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate());
  }

  function autoplayWanted(search, inFrame) {
    const p = new URLSearchParams(search).get('animation');
    if (p === '1') return true;
    if (p === '0') return false;
    return !inFrame;
  }

  function create(opts) {
    const d3 = global.d3;
    const doc = global.document;
    const container = opts.container;
    const raceEl = doc.getElementById('raceControls');
    const kpiEl = doc.getElementById('monthsBehind');
    const valueEl = doc.getElementById('monthsBehindValue');
    const cursorEl = doc.getElementById('cursorLine');
    const playEl = doc.getElementById('playButton');
    const popEase = d3.easeBackOut.overshoot(1.6);
    let inFrame = true;
    try { inFrame = global.self !== global.top; } catch (e) { inFrame = true; }
    let autoplayPending = autoplayWanted(global.location.search, inFrame);
    let inView = false;
    const anim = { cursor: null, start: null, end: null, rafId: null, lastTs: null, hold: null, done: new Set(), appeared: new Map(), marks: new Map(), speed: 1, keys: [] };
    let ctx = null;
    let L = null;
    let phoneBox = null;
    const isPhone = () => !!(LB.phone && LB.phone.isPhone());

    playEl.addEventListener('click', () => {
      autoplayPending = false;
      if (anim.rafId != null) skipToEnd();
      else play();
    });
    updateButton();

    if ('IntersectionObserver' in global) {
      new IntersectionObserver(entries => {
        inView = entries.some(e => e.isIntersecting);
        tryAutoplay();
      }, { threshold: 0.5 }).observe(container);
    } else {
      inView = true;
    }
    doc.addEventListener('visibilitychange', tryAutoplay);
    if (doc.fonts) {
      const relayout = () => { if (ctx && ctx.active && L) { drawGapMarks(); fitKpi(); renderCursor(); } };
      doc.fonts.ready.then(relayout);
      doc.fonts.addEventListener('loadingdone', relayout);
    }

    function tryAutoplay() {
      if (!autoplayPending || !inView || doc.visibilityState !== 'visible') return;
      if (!ctx || !ctx.active) return;
      autoplayPending = false;
      play();
    }

    function attach(layers, defs) {
      L = layers;
      L.animClipRect = defs.append('clipPath').attr('id', 'anim-clip').append('rect');
      L.gapShade = L.root.insert('path', '.trendlines').attr('class', 'gap-shade')
        .attr('fill', '#4b5563').attr('fill-opacity', 0.1).attr('stroke', 'none')
        .attr('clip-path', 'url(#anim-clip)').style('pointer-events', 'none');
      L.rings = L.root.insert('g', '.untracked-marks').attr('class', 'key-rings').style('pointer-events', 'none');
      L.gapMarks = L.root.append('g').attr('class', 'gap-marks').style('pointer-events', 'none');
      L.liveGap = L.root.append('g').attr('class', 'live-gap-mark').style('pointer-events', 'none').style('display', 'none');
      L.hoverMark = L.root.append('g').attr('class', 'hover-gap-mark').style('pointer-events', 'none').style('display', 'none');
      buildGapLine(L.hoverMark);
      buildGapLine(L.liveGap);
      L.gapShade
        .on('pointermove', event => showHoverGap(event))
        .on('pointerleave', event => { if (event.pointerType === 'mouse') hideHoverGap(); })
        .on('click', event => { event.stopPropagation(); showHoverGap(event); });
      L.svg.on('click.hovergap', () => hideHoverGap());
    }

    function render(c) {
      ctx = c;
      const series = c.active ? computeGapSeries(c.data) : [];
      ctx.active = c.active && series.length > 0;
      if (!ctx.active) autoplayPending = false;
      raceEl.hidden = !ctx.active;
      const dates = c.data.filter(d => d.date).map(d => d.date.getTime());
      const domainEnd = +c.x.domain()[1];
      anim.start = dates.length ? Math.min(...dates) : null;
      anim.end = Math.min(domainEnd, Math.max(todayUtc(), dates.length ? Math.max(...dates) : 0));
      ctx.gapSeries = ctx.active ? series : [];
      ctx.records = ctx.active ? frontierRecords(c.data) : null;
      ctx.fmtGap = (v, short) => (v < 0 ? `Open ahead ${formatGap(c.question, -v, short)}` : formatGap(c.question, v, short));
      const pts = ctx.gapSeries.map(d => ({ t: d.t, openScore: d.open.score, propScore: d.prop.score }));
      if (pts.length) pts.push({ ...pts[pts.length - 1], t: Math.max(pts[pts.length - 1].t, anim.end) });
      L.gapShade.attr('d', pts.length
        ? d3.area().curve(d3.curveStepAfter).x(d => c.x(new Date(d.t))).y0(d => c.y(d.openScore)).y1(d => c.y(d.propScore))(pts)
        : null);
      anim.keys = ctx.active ? gapKeyPoints(ctx.gapSeries) : [];
      const contRect = container.getBoundingClientRect();
      const svgRect = L.svg.node().getBoundingClientRect();
      const ox = svgRect.left - contRect.left, oy = svgRect.top - contRect.top;
      ctx.ox = ox;
      ctx.oy = oy;
      ctx.lineBox = ctx.active ? { left: ox + c.margin.left, top: oy + c.margin.top, bottom: oy + c.margin.top + c.innerH } : null;
      if (!isPhone()) phoneBox = null;
      if (ctx.active && !phoneBox) {
        raceEl.classList.remove('kpi-strip');
        raceEl.style.left = `${ox + c.margin.left + Math.min(36, c.innerW * 0.04)}px`;
        raceEl.style.top = `${oy + c.margin.top + Math.min(16, c.innerH * 0.03)}px`;
      }
      hideHoverGap();
      drawGapMarks();
      if (ctx.active) fitKpi();
      if (!ctx.active || anim.start == null) stopToFinal();
      renderCursor();
      tryAutoplay();
    }

    function buildGapLine(g) {
      ['hm-top', 'hm-bottom'].forEach(cls => g.append('line').attr('class', cls)
        .attr('stroke', INK).attr('stroke-width', 1.5).attr('stroke-dasharray', '2 3'));
      ['hm-tick-top', 'hm-tick-bottom'].forEach(cls => g.append('line').attr('class', cls)
        .attr('stroke', INK).attr('stroke-width', 1.5));
      g.append('text').attr('class', 'gap-mark-label hm-label').attr('text-anchor', 'middle').attr('dy', '0.35em');
    }

    function drawGapLine(g, x, yOpen, yProp, gap) {
      const y1 = Math.max(yOpen, yProp), y2 = Math.min(yOpen, yProp);
      const mid = (y1 + y2) / 2;
      g.style('display', null);
      const text = g.select('.hm-label').attr('x', x).attr('y', mid).text(ctx.fmtGap(gap));
      const half0 = text.node().getComputedTextLength() / 2;
      if (x - half0 < -ctx.margin.left + 2 || x + half0 > ctx.innerW + ctx.margin.right - 2) text.text(ctx.fmtGap(gap, true));
      if (isPhone()) {
        const halfW = text.node().getComputedTextLength() / 2;
        const at = Math.max(halfW + 3, Math.min(x, ctx.innerW + ctx.margin.right - halfW - 4));
        text.attr('x', at);
        hideNamesUnder({ x: at - halfW - 2, y: mid - 8, w: 2 * halfW + 4, h: 16 });
      }
      const half = text.node().getBBox().height / 2 + 3;
      const topEnd = Math.min(mid - half, y1), botStart = Math.max(mid + half, y2);
      g.select('.hm-top').attr('x1', x).attr('x2', x).attr('y1', y2).attr('y2', topEnd)
        .style('display', topEnd > y2 ? null : 'none');
      g.select('.hm-bottom').attr('x1', x).attr('x2', x).attr('y1', botStart).attr('y2', y1)
        .style('display', y1 > botStart ? null : 'none');
      g.select('.hm-tick-top').attr('x1', x - 3).attr('x2', x + 3).attr('y1', y2).attr('y2', y2);
      g.select('.hm-tick-bottom').attr('x1', x - 3).attr('x2', x + 3).attr('y1', y1).attr('y2', y1);
    }

    function hideNamesUnder(box) {
      L.labels.selectAll('text').style('visibility', d => (box && d.labelW
        && overlaps(box, { x: d.lx, y: d.ly - 6, w: d.labelW, h: 12 }) ? 'hidden' : null));
    }

    function showHoverGap(event) {
      if (!ctx || !ctx.active || anim.cursor != null || !ctx.gapSeries.length) return;
      const mx = d3.pointer(event, L.root.node())[0];
      const t = ctx.x.invert(mx).getTime();
      let gp = null;
      for (const p of ctx.gapSeries) { if (p.t <= t) gp = p; else break; }
      if (!gp) { hideHoverGap(); return; }
      if (isPhone() && opts.onGapShown) opts.onGapShown();
      drawGapLine(L.hoverMark, mx, ctx.y(gp.open.score), ctx.y(gp.prop.score), gp.gap);
      L.gapMarks.style('opacity', 0.25);
    }

    function hideHoverGap() {
      if (!L) return;
      L.hoverMark.style('display', 'none');
      L.gapMarks.style('opacity', null);
      hideNamesUnder(null);
    }

    function measureNameWidths() {
      const widths = new Map();
      L.labels.selectAll('text').each(function (d) {
        const prev = this.style.display;
        this.style.display = '';
        widths.set(d.model, this.getComputedTextLength());
        this.style.display = prev;
      });
      return widths;
    }

    const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

    function placeControls(c) {
      phoneBox = null;
      const records = frontierRecords(c.data);
      if (!records.open.length || !records.prop.length) return { x: 0, y: 0, w: 0, h: 0 };
      const lastT = Math.max(...c.data.filter(d => d.date).map(d => d.date.getTime()), todayUtc());
      const obstacles = c.data.map(d => ({ x: c.x(d.xv) - c.dotR - 4, y: c.y(d.score) - c.dotR - 4, w: 2 * c.dotR + 8, h: 2 * c.dotR + 8 }));
      [records.open, records.prop].forEach(list => list.forEach((r, i) => {
        const x0 = c.x(new Date(r.t)), y0 = c.y(r.score);
        const next = list[i + 1];
        const x1 = c.x(new Date(next ? next.t : lastT));
        obstacles.push({ x: x0, y: y0 - 3, w: x1 - x0, h: 6 });
        if (next) obstacles.push({ x: x1 - 3, y: c.y(next.score), w: 6, h: y0 - c.y(next.score) });
        else obstacles.push({ x: x0 - 120, y: y0 - 13, w: 120, h: 26 });
      }));
      const shown = valueEl.textContent;
      valueEl.textContent = monthsBehindAt(records, lastT) >= 10 ? '00.0' : '0.0';
      raceEl.hidden = false;
      raceEl.classList.toggle('kpi-strip', !!c.strip);
      const measure = (below, size) => {
        raceEl.classList.toggle('kpi-below', below);
        kpiEl.style.setProperty('--kpi-num', `${size}px`);
        const r = raceEl.getBoundingClientRect();
        return { w: Math.ceil(r.width), h: Math.ceil(r.height) };
      };
      const put = box => {
        raceEl.style.left = `${c.margin.left + box.x}px`;
        raceEl.style.top = `${c.margin.top + box.y}px`;
        phoneBox = { x: box.x - 4, y: box.y - 4, w: box.w + 8, h: box.h + 8 };
      };
      const search = () => {
        if (c.strip) {
          const maxW = c.margin.left + c.innerW + c.margin.right - 16;
          let box = null;
          for (const size of PHONE_KPI_SIZES) {
            box = measure(false, size);
            if (box.w <= maxW) break;
          }
          put({ ...box, x: Math.min(4, c.innerW + c.margin.right - 8 - box.w), y: 4 - c.margin.top });
          return;
        }
        for (const corner of c.innerW > c.innerH ? ['top-left', 'bottom-right'] : ['top-left']) {
          for (const size of PHONE_KPI_SIZES) {
            for (const below of [false, true]) {
              const m = measure(below, size);
              const box = corner === 'top-left' ? { ...m, x: 10, y: 2 } : { ...m, x: c.innerW - m.w - 4, y: c.innerH - m.h - 8 };
              if (box.x < 4 || box.y < 0 || box.y + box.h > c.innerH) continue;
              if (obstacles.some(o => overlaps(o, box))) continue;
              put(box);
              return;
            }
          }
        }
      };
      search();
      valueEl.textContent = shown;
      return phoneBox;
    }

    function fitKpi() {
      if (phoneBox) return;
      const contRect = container.getBoundingClientRect();
      const nameWidth = measureNameWidths();
      const px0 = ctx.ox + ctx.margin.left, py0 = ctx.oy + ctx.margin.top;
      const obstacles = [];
      ctx.labelObjs.forEach(o => {
        obstacles.push({ x: px0 + o.lx, y: py0 + o.ly - 8, w: nameWidth.get(o.model) || 0, h: 16 });
        obstacles.push({ x: px0 + o.x0 - 7, y: py0 + o.y0 - 7, w: 14, h: 14 });
      });
      kpiEl.style.removeProperty('--kpi-num');
      raceEl.classList.remove('kpi-below');
      const start = parseFloat(global.getComputedStyle(kpiEl.querySelector('.kpi-lead')).fontSize) / 0.8075;
      const shown = valueEl.textContent;
      valueEl.textContent = '0.0';
      const maxRight = container.clientWidth - 8;
      const fits = size => {
        kpiEl.style.setProperty('--kpi-num', `${size}px`);
        const r = kpiEl.getBoundingClientRect();
        const box = { x: r.left - contRect.left, y: r.top - contRect.top + 0.08 * size, w: r.width, h: r.height - 0.16 * size };
        return box.x + box.w <= maxRight && !obstacles.some(o => overlaps(o, box));
      };
      const fitIn = below => {
        raceEl.classList.toggle('kpi-below', below);
        let size = start;
        while (size > 10 && !fits(size)) size--;
        return size;
      };
      const right = fitIn(false);
      const below = right < start ? fitIn(true) : 0;
      const useBelow = below > right;
      raceEl.classList.toggle('kpi-below', useBelow);
      if (!useBelow && right >= start) kpiEl.style.removeProperty('--kpi-num');
      else kpiEl.style.setProperty('--kpi-num', `${useBelow ? below : right}px`);
      valueEl.textContent = shown;
    }

    function drawGapMarks() {
      const keys = ctx.active ? anim.keys : [];
      const sel = L.gapMarks.selectAll('g.gap-mark').data(keys, d => d.id).join(enter => {
        const g = enter.append('g').attr('class', 'gap-mark').style('opacity', 0);
        g.append('line').attr('class', 'gap-mark-line').attr('stroke', INK).attr('stroke-width', 1.5).attr('stroke-dasharray', '2 3');
        g.append('line').attr('class', 'gap-mark-top').attr('stroke', INK).attr('stroke-width', 1.5);
        g.append('line').attr('class', 'gap-mark-bottom').attr('stroke', INK).attr('stroke-width', 1.5);
        g.append('text').attr('class', 'gap-mark-label');
        return g;
      });
      if (!keys.length) return;
      const nameWidth = measureNameWidths();
      const fixed = [];
      const plotRect = L.root.node().getScreenCTM();
      const viewRight = plotRect ? doc.documentElement.clientWidth - plotRect.e : Infinity;
      const maxRight = Math.min(ctx.innerW + ctx.margin.right, viewRight) - 4;
      doc.querySelectorAll('.mfc-bubble').forEach(el => {
        const r = el.getBoundingClientRect();
        if (!r.width || !plotRect) return;
        fixed.push({ x: r.left - plotRect.e - 6, y: r.top - plotRect.f - 6, w: r.width + 12, h: r.height + 12 });
      });
      if (phoneBox) fixed.push(phoneBox);
      sel.each(function (k) {
        const g = d3.select(this);
        const x = ctx.x(new Date(k.t));
        const y1 = ctx.y(k.openScore), y2 = ctx.y(k.propScore);
        const names = [];
        const obstacles = fixed.slice();
        ctx.labelObjs.forEach(o => {
          if (!o.date || o.date.getTime() > k.t) return;
          const nb = { x: o.lx, y: o.ly - 7, w: nameWidth.get(o.model) || 0, h: 14 };
          names.push(nb);
          obstacles.push(nb);
          obstacles.push({ x: o.x0 - 6, y: o.y0 - 6, w: 12, h: 12 });
        });
        const tick = (cls, yy) => {
          const hit = names.some(n => overlaps(n, { x: x - 3, y: yy - 1, w: 6, h: 2 }));
          g.select(cls).style('display', hit ? 'none' : null)
            .attr('x1', x - 3).attr('x2', x + 3).attr('y1', yy).attr('y2', yy);
        };
        g.select('.gap-mark-line').attr('x1', x).attr('x2', x).attr('y1', y1).attr('y2', y2);
        tick('.gap-mark-top', y2);
        tick('.gap-mark-bottom', y1);
        const text = g.select('text');
        const lead = k.gap < 0 ? '' : `${k.name} `;
        const labels = [lead + ctx.fmtGap(k.gap)];
        if (k.id !== 'now') labels.push(lead + ctx.fmtGap(k.gap, true));
        const mid = (y1 + y2) / 2;
        let spot = null;
        for (const fs of phoneBox ? [13, 11] : [16.5, 13.5, 11]) {
          for (const label of labels) {
            text.text(label).style('font-size', `${fs}px`);
            const tw = text.node().getComputedTextLength(), th = Math.round(fs * 1.15);
            const step = Math.round(fs * 1.2);
            for (const n of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
              for (const side of [1, -1]) {
                const bx = side > 0 ? x + 7 : x - 7 - tw;
                const box = { x: bx, y: mid + n * step - th / 2, w: tw, h: th };
                const inside = box.x >= 0 && box.x + box.w <= maxRight && box.y >= 0 && box.y + box.h <= ctx.innerH;
                if (inside && !obstacles.some(o => overlaps(o, box))) { spot = { bx, y: mid + n * step }; break; }
              }
              if (spot) break;
            }
            if (spot) break;
          }
          if (spot) break;
        }
        if (spot) text.attr('x', spot.bx).attr('y', spot.y).attr('dy', '0.35em').attr('text-anchor', 'start');
        else text.text('');
      });
    }

    function updateButton() {
      playEl.innerHTML = anim.rafId != null
        ? '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M0 0L5 5L0 10Z M5 0L10 5L5 10Z"/></svg>Skip'
        : '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 0L10 5L1 10Z"/></svg>Play';
    }

    function speedFactor(t) {
      let f = 1;
      anim.keys.forEach(k => {
        const u = Math.min(1, Math.abs(t - k.t) / ANIM_SLOW_WINDOW);
        f = Math.min(f, ANIM_SLOW_MIN + (1 - ANIM_SLOW_MIN) * u * u * (3 - 2 * u));
      });
      return f;
    }

    function calibrateSpeed() {
      const step = DAY_MS / 4;
      let slowDays = 0;
      for (let t = anim.start; t < anim.end; t += step) slowDays += step / speedFactor(t);
      const playMs = Math.max(1000, ANIM_TARGET_MS - anim.keys.length * ANIM_HOLD_MS);
      anim.speed = slowDays / playMs;
    }

    function play() {
      if (!ctx || !ctx.active || anim.start == null) return;
      calibrateSpeed();
      anim.cursor = anim.start;
      anim.hold = null;
      anim.done = new Set();
      anim.appeared = new Map();
      anim.marks = new Map();
      anim.lastTs = null;
      if (anim.rafId != null) global.cancelAnimationFrame(anim.rafId);
      anim.rafId = global.requestAnimationFrame(frame);
      updateButton();
      renderCursor();
    }

    function frame(ts) {
      const dt = anim.lastTs == null ? 0 : Math.min(50, ts - anim.lastTs);
      anim.lastTs = ts;
      if (anim.hold) {
        if (ts < anim.hold.until) { renderCursor(); anim.rafId = global.requestAnimationFrame(frame); return; }
        anim.marks.get(anim.hold.key.id).end = ts;
        anim.hold = null;
      } else {
        const next = anim.cursor + anim.speed * speedFactor(anim.cursor) * dt;
        const key = anim.keys.find(k => !anim.done.has(k.id) && k.t > anim.cursor - 1 && k.t <= next);
        if (key) {
          anim.cursor = key.t;
          anim.done.add(key.id);
          anim.hold = { key, until: ts + ANIM_HOLD_MS };
          anim.marks.set(key.id, { start: ts, end: null });
        } else if (next >= anim.end) {
          stopToFinal();
          renderCursor();
          return;
        } else {
          anim.cursor = next;
        }
      }
      renderCursor();
      anim.rafId = global.requestAnimationFrame(frame);
    }

    function stopToFinal() {
      if (anim.rafId != null) global.cancelAnimationFrame(anim.rafId);
      anim.rafId = null;
      anim.cursor = null;
      anim.hold = null;
      updateButton();
    }

    function skipToEnd() {
      stopToFinal();
      renderCursor();
    }

    function stop(cancelAutoplay) {
      if (cancelAutoplay) autoplayPending = false;
      stopToFinal();
    }

    function hide() {
      stopToFinal();
      ctx = null;
      raceEl.hidden = true;
      cursorEl.hidden = true;
      if (!L) return;
      hideHoverGap();
      L.gapShade.attr('d', null);
      L.gapMarks.selectAll('g.gap-mark').remove();
      L.liveGap.style('display', 'none');
      L.rings.selectAll('circle').remove();
    }

    function renderCursor() {
      const c = ctx;
      if (!c || !L) return;
      const playing = anim.cursor != null;
      const cur = playing ? anim.cursor : anim.end;
      const shown = d => !playing || (d.date && d.date.getTime() <= cur);
      const display = d => (shown(d) ? null : 'none');
      const hl = playing && anim.hold ? new Set([anim.hold.key.openModel, anim.hold.key.propModel]) : null;
      const now = global.performance.now();
      if (playing) c.data.forEach(d => { if (shown(d) && !anim.appeared.has(d.model)) anim.appeared.set(d.model, now); });
      const age = d => (playing && anim.appeared.has(d.model) ? now - anim.appeared.get(d.model) : Infinity);
      const dotScale = d => { const a = age(d); return a >= POP_MS ? null : `scale(${Math.max(0, popEase(a / POP_MS))})`; };
      const labelIn = d => Math.max(0, Math.min(1, (age(d) - LABEL_DELAY_MS) / LABEL_MS));
      const dimOf = d => (hl && !hl.has(d.model) ? 0.45 : 1);
      const opacity = d => { const v = dimOf(d) * labelIn(d); return v >= 1 ? null : v; };

      L.dots.style('pointer-events', playing ? 'none' : null);
      L.dots.selectAll('circle').style('display', display)
        .attr('fill-opacity', d => (dimOf(d) < 1 ? dimOf(d) : null))
        .style('transform', dotScale);
      L.labels.selectAll('text').style('display', display).attr('fill-opacity', opacity)
        .style('transform', d => { const p = labelIn(d); return p >= 1 ? null : `translateX(${(-6 * (1 - p)).toFixed(2)}px)`; })
        .style('font-weight', d => (hl && hl.has(d.model) ? 700 : null));
      L.labelLines.selectAll('line').style('display', display).attr('stroke-opacity', opacity);
      L.untrackedMarks.selectAll('text').style('display', display);

      const curX = c.x(new Date(cur));
      L.trendlines.attr('clip-path', playing ? 'url(#anim-clip)' : null);
      L.gapShade.style('display', c.active ? null : 'none')
        .style('pointer-events', playing || !c.active ? 'none' : 'visiblePainted');
      if (playing) hideHoverGap();
      L.animClipRect.attr('x', -20).attr('y', -c.margin.top).attr('height', c.innerH + c.margin.top + 20)
        .attr('width', Math.max(0, curX + 21.5));
      let markShown = false;
      L.gapMarks.selectAll('g.gap-mark').style('opacity', k => {
        if (!playing) return k.id === 'now' ? 1 : 0;
        const m = anim.marks.get(k.id);
        if (!m) return 0;
        const fadeIn = Math.min(1, (now - m.start) / MARK_FADE_IN_MS);
        const o = (m.end == null || k.id === 'now') ? fadeIn : Math.max(0, 1 - (now - m.end) / MARK_FADE_OUT_MS);
        if (o > 0) markShown = true;
        return o;
      });
      valueEl.textContent = c.records ? monthsBehindAt(c.records, cur).toFixed(1) : '';

      let gp = null;
      if (playing) for (const p of c.gapSeries) { if (p.t <= cur) gp = p; else break; }
      if (!gp || markShown) L.liveGap.style('display', 'none');
      else drawGapLine(L.liveGap, Math.min(curX + 5, c.innerW), c.y(gp.open.score), c.y(gp.prop.score), gp.gap);

      cursorEl.hidden = !(playing && c.lineBox);
      if (!cursorEl.hidden) {
        cursorEl.style.left = `${c.lineBox.left + curX - 0.5}px`;
        cursorEl.style.top = `${c.lineBox.top}px`;
        cursorEl.style.height = `${c.lineBox.bottom - c.lineBox.top}px`;
      }

      const ringData = hl ? c.data.filter(d => hl.has(d.model)) : [];
      L.rings.selectAll('circle').data(ringData, d => d.model).join('circle')
        .attr('cx', d => c.x(d.xv)).attr('cy', d => c.y(d.score))
        .attr('r', c.dotR + 4).attr('fill', 'none')
        .attr('stroke', d => d.color).attr('stroke-width', 2);
    }

    return {
      attach,
      render,
      stop,
      hide,
      placeControls,
      hideGap: hideHoverGap,
      state: () => ({ playing: anim.cursor != null, hold: anim.hold ? anim.hold.key.id : null, cursor: anim.cursor, end: anim.end, keys: anim.keys.slice(), active: !!(ctx && ctx.active), monthsBehind: valueEl.textContent })
    };
  }

  LB.storyLayer = { create, computeGapSeries, frontierRecords, monthsBehindAt, gapKeyPoints, nowMarkLine, formatGap, autoplayWanted, todayUtc, STRIP_H, DAY_MS, DAYS_PER_MONTH };
})(typeof window !== 'undefined' ? window : globalThis);
