(function (global) {
  const LB = global.LB = global.LB || {};
  const LIVEBENCH_V2_START = '2026-10-26';
  const AA_V5_START_FALLBACK = null;
  const AA_RATIO_MIN_MODELS = 3;
  const AA_LEGACY_MAJOR = 4;
  const REFERENCE_SWITCH_FALLBACK = '2026-09-30';

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function formatShortDate(iso) {
    const [, m, d] = String(iso).split('-').map(Number);
    return `${d} ${MONTHS[m - 1]}`;
  }

  function reconstructSnapshot(historyData, snapshotDate) {
    const latest = {};
    historyData.forEach(row => {
      if (row.date <= snapshotDate) latest[row.model] = row;
    });
    return Object.values(latest);
  }

  function spansLiveBenchV2(fromDate, toDate) {
    return !!fromDate && !!toDate && fromDate < LIVEBENCH_V2_START && toDate >= LIVEBENCH_V2_START;
  }

  function liveBenchNoteHtml(viewDate) {
    if (viewDate && viewDate < LIVEBENCH_V2_START) return '';
    return `<div class="lb-version-note" style="margin-top:6px;font-size:11px;color:#bbb;font-style:italic;text-align:center;">${LB.liveBench.noteText}</div>`;
  }

  function isAaV5(version) {
    return /^v5/i.test(String(version == null ? '' : version).trim());
  }

  function hasNum(v) {
    if (v == null || String(v).trim() === '') return false;
    const n = parseFloat(String(v).replace(/,/g, '.'));
    return !isNaN(n) && n > 0;
  }

  function findAaV5Start(historyData) {
    let first = null;
    (historyData || []).forEach(row => {
      if (isAaV5(row.aa_version) && (!first || String(row.date) < first)) first = String(row.date);
    });
    return first || AA_V5_START_FALLBACK;
  }

  function median(values) {
    const arr = values.slice().sort((a, b) => a - b);
    const mid = Math.floor(arr.length / 2);
    return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
  }

  function parseAaVersion(version) {
    const m = /^v(\d+)(?:\.(\d+))?/i.exec(String(version == null ? '' : version).trim());
    return m ? { major: Number(m[1]), minor: m[2] == null ? 0 : Number(m[2]) } : null;
  }

  function aaVersionName(p) {
    return p.minor ? `v${p.major}.${p.minor}` : `v${p.major}`;
  }

  function findAaCurrent(historyData) {
    let best = null;
    (historyData || []).forEach(row => {
      const p = hasNum(row.aa) && parseAaVersion(row.aa_version);
      if (!p) return;
      const date = String(row.date);
      if (!best || p.major > best.major || (p.major === best.major && p.minor > best.minor)) best = { major: p.major, minor: p.minor, start: date, majorStart: date };
      else if (p.major === best.major && p.minor === best.minor && date < best.start) best.start = date;
    });
    if (best) {
      (historyData || []).forEach(row => {
        const p = hasNum(row.aa) && parseAaVersion(row.aa_version);
        if (p && p.major === best.major && String(row.date) < best.majorStart) best.majorStart = String(row.date);
      });
    }
    return best;
  }

  function aaGroupOf(version, current) {
    const p = parseAaVersion(version) || { major: AA_LEGACY_MAJOR, minor: 0 };
    if (p.major < current.major) return { key: `v${p.major}`, major: p.major, minor: -1 };
    return { key: `v${p.major}.${p.minor}`, major: p.major, minor: p.minor };
  }

  function findAaRatios(historyData, current) {
    const ratios = {};
    if (!current || current.major <= AA_LEGACY_MAJOR) return ratios;
    const byModel = {};
    const groups = {};
    (historyData || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach(row => {
      const m = String(row.model || '').trim();
      if (!m || !hasNum(row.aa)) return;
      const g = aaGroupOf(row.aa_version, current);
      if (g.major < current.major && String(row.date) >= current.majorStart) return;
      groups[g.key] = g;
      (byModel[m] = byModel[m] || {})[g.key] = parseFloat(String(row.aa).replace(/,/g, '.'));
    });
    const order = Object.values(groups).sort((a, b) => a.major - b.major || a.minor - b.minor).map(g => g.key);
    let factor = 1;
    for (let i = order.length - 2; i >= 0; i--) {
      const pairs = Object.values(byModel).filter(s => s[order[i]] > 0 && s[order[i + 1]] > 0).map(s => s[order[i + 1]] / s[order[i]]);
      if (pairs.length >= AA_RATIO_MIN_MODELS) factor *= median(pairs);
      ratios[order[i]] = { factor, pairs: pairs.length };
    }
    return ratios;
  }

  function aaScaled() {
    const aa = LB.aaIndex;
    return !!aa.current && aa.current.major > AA_LEGACY_MAJOR;
  }

  function aaRatioFor(version) {
    if (!aaScaled()) return 1;
    const aa = LB.aaIndex;
    const r = aa.ratios[aaGroupOf(version, aa.current).key];
    return r ? r.factor : 1;
  }

  function aaIsCurrent(version) {
    if (!aaScaled()) return true;
    const c = LB.aaIndex.current;
    return aaGroupOf(version, c).key === `v${c.major}.${c.minor}`;
  }

  function aaPendingRescore(version) {
    if (!aaScaled()) return false;
    const c = LB.aaIndex.current;
    const p = parseAaVersion(version);
    return !!p && p.major === c.major && p.minor < c.minor;
  }

  function aaPendingNoteHtml(version) {
    const p = parseAaVersion(version);
    const from = p ? ` Scaled from v${p.major}.${p.minor}.` : '';
    return `<div class="aa-rescore-note" style="margin-top:6px;font-size:11px;color:#bbb;font-style:italic;text-align:center;">! Not yet rescored by AA.${from}</div>`;
  }

  function initAaIndex(historyData) {
    const aa = LB.aaIndex;
    aa.v5Start = findAaV5Start(historyData);
    aa.current = findAaCurrent(historyData);
    aa.ratios = findAaRatios(historyData, aa.current);
    aa.v5Ratio = aa.ratios[`v${AA_LEGACY_MAJOR}`] && aa.ratios[`v${AA_LEGACY_MAJOR}`].pairs >= AA_RATIO_MIN_MODELS ? aa.ratios[`v${AA_LEGACY_MAJOR}`].factor : null;
    aa.noteText = aa.v5Start && aa.current ? `AA ${aaVersionName(aa.current)} since ${formatShortDate(aa.current.start)}` : '';
    aa.markerText = aa.v5Start ? `AA v5 from ${formatShortDate(aa.v5Start)}. Not comparable with v4.` : '';
    return aa;
  }

  function initReferenceSwitch(historyData) {
    const sw = LB.referenceSwitch;
    const id = LB.allReference ? LB.allReference.model : 'gpt-6-1-sol';
    let first = null;
    (historyData || []).forEach(row => {
      if (String(row.model || '').trim() === id && (!first || String(row.date) < first)) first = String(row.date);
    });
    sw.start = first || REFERENCE_SWITCH_FALLBACK;
    sw.markerText = `Reference GPT 6.1 Sol at 0.70 from ${formatShortDate(sw.start)}. Was GPT-5 at 0.50.`;
    return sw;
  }

  function spansReferenceSwitch(fromDate, toDate) {
    const start = LB.referenceSwitch.start;
    return !!start && !!fromDate && !!toDate && fromDate < start && toDate >= start;
  }

  function aaSwitchShown(viewDate) {
    const start = LB.aaIndex.v5Start;
    return !!start && !(viewDate && viewDate < start);
  }

  function spansAaV5(fromDate, toDate) {
    const start = LB.aaIndex.v5Start;
    return !!start && !!fromDate && !!toDate && fromDate < start && toDate >= start;
  }

  function aaVersionLabel(version, viewDate) {
    if (!aaSwitchShown(viewDate)) return '';
    const major = isAaV5(version) ? 'v5' : 'v4';
    return ` <span class="aa-version" style="color:#999;font-size:0.85em;">${major}</span>`;
  }

  function aaNoteHtml(viewDate) {
    if (!aaSwitchShown(viewDate)) return '';
    return `<div class="aa-version-note" style="margin-top:6px;font-size:11px;color:#bbb;font-style:italic;text-align:center;">${LB.aaIndex.noteText}</div>`;
  }

  function aaVersionOf(row, lastTrackedScores) {
    if (row && hasNum(row.aa)) return row.aa_version || '';
    const model = row && String(row.model || '').trim();
    const last = model && lastTrackedScores && lastTrackedScores[model] && lastTrackedScores[model].aa;
    return last ? (last.version || '') : '';
  }

  function normalizeSnapshotDate(snapshotParam) {
    return snapshotParam
      .replace(/_/g, '-')
      .replace(/^(\d{4})-(\d{1,2})-(\d{1,2})$/, (m, y, mo, d) => `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`);
  }

  function buildLastTrackedScores(historyData, viewDate) {
    const out = {};
    if (!Array.isArray(historyData)) return out;
    const parseNum = LB.util.parseNum;
    const dropLiveBenchV1 = !viewDate || viewDate >= LIVEBENCH_V2_START;
    historyData.forEach(row => {
      const m = String(row.model || '').trim();
      if (!m) return;
      if (!out[m]) out[m] = {};
      ['lma', 'aa', 'lb'].forEach(k => {
        const raw = row[k];
        if (raw == null || String(raw).trim() === '') return;
        if (k === 'lb' && dropLiveBenchV1 && String(row.date) < LIVEBENCH_V2_START) return;
        const v = parseNum(raw);
        if (v <= 0) return;
        const existing = out[m][k];
        if (!existing || row.date >= existing.date) {
          out[m][k] = { value: v, date: row.date, providerEstimated: k === 'aa' && Number(row.aa_estimated) === 1 };
          if (k === 'aa') out[m][k].version = row.aa_version || '';
        }
      });
    });
    return out;
  }

  function loadData(options) {
    const opts = options || {};
    const cfg = (LB.config) || {};
    const dataBase = opts.dataBase || cfg.dataBase || '.';
    const configBase = opts.configBase || cfg.configBase || '.';
    const dataMode = opts.dataMode || cfg.dataMode || 'static';
    const snapshotParam = opts.snapshotParam || null;

    // RTDB returns JSON arrays directly under fixed keys; static mode reads
    // CSVs and lets d3 parse them. The post-fetch row shape is identical.
    const fetchProcessed = dataMode === 'rtdb'
      ? () => d3.json(`${dataBase}/processed.json`).then(rows => rows || [])
      : () => d3.dsv(';', `${dataBase}/data/processed.csv`);
    const fetchHistory = dataMode === 'rtdb'
      ? () => d3.json(`${dataBase}/history.json`).then(rows => rows || [])
      : () => d3.dsv(';', `${dataBase}/data/history.csv`);
    const fetchSources = dataMode === 'rtdb'
      ? () => d3.json(`${dataBase}/sources.json`).catch(() => null)
      : () => d3.json(`${dataBase}/data/sources.json`).catch(() => null);

    const dataPromise = snapshotParam
      ? fetchHistory().then(history => {
        const snapshotDate = normalizeSnapshotDate(snapshotParam);
        return reconstructSnapshot(history, snapshotDate);
      })
      : fetchProcessed();

    return Promise.all([
      dataPromise,
      d3.json(`${configBase}/config/models.json`),
      d3.json(`${configBase}/config/tracking.json`),
      fetchHistory(),
      fetchSources()
    ]).then(([rawData, modelsData, trackingData, historyData, sourcesData]) => {
      const snapshotDate = snapshotParam ? normalizeSnapshotDate(snapshotParam) : null;
      const visibleHistory = snapshotDate ? historyData.filter(row => row.date <= snapshotDate) : historyData;
      const lastTrackedScores = buildLastTrackedScores(visibleHistory, snapshotDate);
      initAaIndex(visibleHistory);

      const idToColor = {};
      const idToOrg = {};
      modelsData.forEach(m => { idToColor[m.id] = m.color; idToOrg[m.id] = m.org; });

      const modelToOs = {};
      const modelToGeo = {};
      const modelToReleaseDate = {};
      const modelToCost = {};
      const modelToDeactivated = {};
      const trackingMap = {};
      const modelIcons = {};
      const modelToLogo = {};
      const modelToOrg = {};
      if (trackingData) {
        trackingData.forEach(t => {
          const model = String(t.model || '').trim();
          const logo = String(t.logo || '').trim();
          if (!model) return;
          modelToOs[model] = t.os;
          if (t.geo) modelToGeo[model] = t.geo === 'USA' ? 'US' : t.geo;
          if (Number(t.deactivated) === 1) modelToDeactivated[model] = true;
          if (t.release_date) {
            const rd = new Date(t.release_date);
            if (!isNaN(rd.getTime())) modelToReleaseDate[model] = rd;
          }
          if (t.cost_output != null && t.cost_output !== '') {
            const c = Number(t.cost_output);
            if (!isNaN(c) && c > 0) modelToCost[model] = c;
          }
          if (logo) {
            modelIcons[model] = `logos/${logo}.png`;
            modelToLogo[model] = logo;
            if (idToOrg[logo]) modelToOrg[model] = idToOrg[logo];
          }
          trackingMap[model] = t;
        });
        if (snapshotParam) {
          rawData.forEach(d => {
            const t = trackingMap[String(d.model || '').trim()];
            if (t) {
              if (!d.name) d.name = t.name;
              if (!d.logo) d.logo = t.logo;
              if (!d.geo) d.geo = t.geo === 'USA' ? 'US' : t.geo;
            }
          });
        }
      }

      rawData.forEach(d => {
        const model = String(d.model || '').trim();
        const name = String(d.name || '').trim();
        const logo = String(d.logo || '').trim();
        d.displayName = name || model;
        if (logo) {
          modelIcons[model] = `logos/${logo}.png`;
          modelToLogo[model] = logo;
          if (idToOrg[logo]) modelToOrg[model] = idToOrg[logo];
        }
      });

      const sourceData = (sourcesData && typeof sourcesData === 'object') ? sourcesData : null;
      if (sourceData) {
        ['lma', 'aa', 'lb'].forEach(key => {
          const rows = sourceData[key];
          if (!Array.isArray(rows)) return;
          rows.forEach(r => {
            const id = String(r.id || '').trim();
            if (!id) return;
            const logo = r.logo ? String(r.logo).trim() : '';
            if (logo && !modelIcons[id]) modelIcons[id] = `logos/${logo}.png`;
            if (logo && !modelToLogo[id]) modelToLogo[id] = logo;
            if (logo && idToOrg[logo] && !modelToOrg[id]) modelToOrg[id] = idToOrg[logo];
            if (r.geo && !modelToGeo[id]) modelToGeo[id] = r.geo === 'USA' ? 'US' : r.geo;
          });
        });
      }

      return {
        rawData,
        lastTrackedScores,
        modelToOs,
        modelToGeo,
        modelToReleaseDate,
        modelToCost,
        modelToDeactivated,
        modelToLogo,
        modelToOrg,
        modelIcons,
        idToColor,
        idToOrg,
        trackingMap,
        sourceData
      };
    });
  }

  LB.loadData = loadData;
  LB.buildLastTrackedScores = buildLastTrackedScores;
  LB.reconstructSnapshot = reconstructSnapshot;
  LB.normalizeSnapshotDate = normalizeSnapshotDate;
  LB.liveBench = {
    v2Start: LIVEBENCH_V2_START,
    noteText: `LiveBench 2.0 since ${formatShortDate(LIVEBENCH_V2_START)}`,
    markerText: `LiveBench 2.0 from ${formatShortDate(LIVEBENCH_V2_START)}. Different tests before.`,
    spans: spansLiveBenchV2,
    noteHtml: liveBenchNoteHtml
  };
  LB.referenceSwitch = {
    start: REFERENCE_SWITCH_FALLBACK,
    markerText: '',
    init: initReferenceSwitch,
    spans: spansReferenceSwitch
  };
  LB.aaIndex = {
    v5Start: AA_V5_START_FALLBACK,
    v5Ratio: null,
    current: null,
    ratios: {},
    noteText: '',
    markerText: '',
    init: initAaIndex,
    isV5: isAaV5,
    isCurrent: aaIsCurrent,
    ratioFor: aaRatioFor,
    pendingRescore: aaPendingRescore,
    pendingNoteHtml: aaPendingNoteHtml,
    spans: spansAaV5,
    label: aaVersionLabel,
    noteHtml: aaNoteHtml,
    versionOf: aaVersionOf
  };
})(typeof window !== 'undefined' ? window : globalThis);
