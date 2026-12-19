(function (global) {
  const LB = global.LB = global.LB || {};

  const UNTRACKED_BADGE_HTML =
    '<span class="untracked-mark" style="display:inline-block;width:13px;height:13px;border-radius:50%;background:#888;color:#fff;font-size:9px;font-weight:700;text-align:center;line-height:13px;vertical-align:middle;">!</span>';

  const NOTE_STYLE = 'margin-top:6px;font-size:11px;color:#bbb;font-style:italic;text-align:center;';

  const UNTRACKED_DISCLAIMER_HTML = `<div style="${NOTE_STYLE}">! No longer tracked</div>`;

  const UNTRACKED_SINGLE_DISCLAIMER_HTML = `<div style="${NOTE_STYLE}">! Untracked</div>`;

  const DEACTIVATED_DISCLAIMER_HTML = `<div style="${NOTE_STYLE}">! Deactivated</div>`;

  const ESTIMATED_DISCLAIMER_HTML = `<div style="${NOTE_STYLE}">~ est. from other sources</div>`;

  const DEACTIVATED_COLOR = '#9ca3af';

  function estimateHtml(text) {
    return '<span style="color:#888;font-style:italic;">~' + text + ' (est.)</span>';
  }

  function pendingAa(key, version) {
    return key === 'aa' && !!LB.aaIndex && LB.aaIndex.pendingRescore(version);
  }

  function renderScoreCell(model, key, currentScore, formatter, lastTrackedScores, estimate, providerEstimated, currentVersion) {
    const last = lastTrackedScores && lastTrackedScores[model] && lastTrackedScores[model][key];
    const pendingVersion = currentScore > 0 ? currentVersion : last && last.value > 0 ? last.version : null;
    if (pendingAa(key, pendingVersion)) {
      const base = currentScore > 0 ? currentScore : last.value;
      return { html: estimateHtml(formatter(base * LB.aaIndex.ratioFor(pendingVersion))), untracked: false, pendingRescore: pendingVersion };
    }
    if (currentScore > 0) return { html: formatter(currentScore), untracked: false };
    if (last && last.value > 0) {
      return {
        html: '<span style="color:#888;">' + formatter(last.value) + '</span> ' + UNTRACKED_BADGE_HTML,
        untracked: true
      };
    }
    if (estimate != null && estimate > 0) {
      return {
        html: estimateHtml(formatter(estimate)),
        untracked: false,
        estimated: true
      };
    }
    return { html: '-', untracked: false };
  }

  function singleScoreHtml(d, text) {
    if (d.aaPending) return estimateHtml(text);
    return d.untracked ? '<span style="color:#888;">' + text + '</span> ' + UNTRACKED_BADGE_HTML : text;
  }

  function position(tooltip, event, options = {}) {
    const offsetX = options.offsetX == null ? 12 : options.offsetX;
    const offsetY = options.offsetY == null ? -8 : options.offsetY;
    const node = typeof tooltip.node === 'function' ? tooltip.node() : tooltip;
    const pageX = event.pageX == null ? event.clientX + window.scrollX : event.pageX;
    const pageY = event.pageY == null ? event.clientY + window.scrollY : event.pageY;
    const clientX = event.clientX == null ? pageX - window.scrollX : event.clientX;
    const placeRight = clientX < window.innerWidth / 2;
    const tooltipWidth = node ? node.offsetWidth : 0;
    const left = placeRight ? pageX + offsetX : pageX - tooltipWidth - offsetX;
    const top = pageY + offsetY;

    if (typeof tooltip.style === 'function') {
      tooltip.style('left', left + 'px').style('top', top + 'px');
    } else if (node) {
      node.style.left = left + 'px';
      node.style.top = top + 'px';
    }

    return placeRight ? 'right' : 'left';
  }

  LB.tooltip = {
    renderScoreCell,
    singleScoreHtml,
    position,
    badgeHtml: UNTRACKED_BADGE_HTML,
    disclaimerHtml: UNTRACKED_DISCLAIMER_HTML,
    untrackedSingleDisclaimerHtml: UNTRACKED_SINGLE_DISCLAIMER_HTML,
    deactivatedDisclaimerHtml: DEACTIVATED_DISCLAIMER_HTML,
    estimatedDisclaimerHtml: ESTIMATED_DISCLAIMER_HTML,
    deactivatedColor: DEACTIVATED_COLOR
  };
})(typeof window !== 'undefined' ? window : globalThis);
