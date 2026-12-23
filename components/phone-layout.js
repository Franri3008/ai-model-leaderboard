(function (global) {
  'use strict';

  const LB = global.LB = global.LB || {};
  const QUERY = '(max-width: 640px), (max-height: 500px) and (max-width: 960px)';
  const media = global.matchMedia(QUERY);
  const root = document.documentElement;
  const ICON_FILTERS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/></svg>';
  const ICON_CLOSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  let options = null;
  let button = null;
  let sheet = null;
  let backdrop = null;
  let body = null;
  let moved = [];

  function isPhone() {
    return media.matches;
  }

  function syncClass() {
    root.classList.toggle('phone', isPhone());
  }

  function isOpen() {
    return !!sheet && sheet.classList.contains('open');
  }

  function open() {
    if (!sheet || !isPhone()) return;
    hideTooltip();
    sheet.inert = false;
    sheet.classList.add('open');
    backdrop.classList.add('open');
    button.setAttribute('aria-expanded', 'true');
    sheet.focus({ preventScroll: true });
  }

  function close(returnFocus) {
    if (!isOpen()) return;
    sheet.classList.remove('open');
    backdrop.classList.remove('open');
    button.setAttribute('aria-expanded', 'false');
    if (returnFocus) button.focus({ preventScroll: true });
    sheet.inert = true;
  }

  function hideTooltip() {
    const tooltip = document.getElementById('tooltip');
    if (tooltip) tooltip.style.opacity = 0;
  }

  function build() {
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'phone-filter-button';
    button.setAttribute('aria-label', 'Chart options');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', 'phone-sheet');
    button.innerHTML = ICON_FILTERS;
    button.addEventListener('click', () => { if (isOpen()) close(true); else open(); });

    backdrop = document.createElement('div');
    backdrop.className = 'phone-backdrop';
    backdrop.addEventListener('click', () => close(true));

    sheet = document.createElement('div');
    sheet.id = 'phone-sheet';
    sheet.className = 'phone-sheet';
    sheet.tabIndex = -1;
    sheet.inert = true;
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', 'Chart options');

    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'phone-sheet-close';
    closeButton.setAttribute('aria-label', 'Close');
    closeButton.innerHTML = ICON_CLOSE;
    closeButton.addEventListener('click', () => close(true));

    body = document.createElement('div');
    body.className = 'phone-sheet-body';
    sheet.append(closeButton, body);
    document.body.append(backdrop, sheet);

    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && isOpen()) close(true);
    });
  }

  function enter() {
    if (!options || moved.length) return;
    const bar = document.getElementById('container2');
    if (!bar) return;
    if (!sheet) build();
    bar.appendChild(button);
    (options.controls || []).forEach(selector => {
      const node = document.querySelector(selector);
      if (!node) return;
      const marker = document.createComment('');
      node.before(marker);
      body.appendChild(node);
      moved.push({ node, marker });
    });
    if (global.ModelFilter && global.ModelFilter.mountInline) global.ModelFilter.mountInline(body);
  }

  function leave() {
    if (!moved.length) return;
    close(false);
    moved.forEach(({ node, marker }) => marker.replaceWith(node));
    moved = [];
    button.remove();
    if (global.ModelFilter && global.ModelFilter.unmountInline) global.ModelFilter.unmountInline();
  }

  function apply() {
    syncClass();
    if (isPhone()) enter();
    else leave();
  }

  function init(settings) {
    options = settings || {};
    apply();
    document.querySelectorAll('.tabs-container .tab').forEach(tab => {
      tab.addEventListener('click', () => {
        if (isPhone()) tab.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
      });
    });
  }

  function onTapAway(insideSelector, callback) {
    document.addEventListener('click', event => {
      if (!isPhone() || (event.target.closest && event.target.closest(insideSelector))) return;
      callback();
    });
  }

  syncClass();
  media.addEventListener('change', () => {
    apply();
    global.dispatchEvent(new Event('resize'));
  });

  LB.phone = { QUERY, isPhone, init, open, close, onTapAway };
})(window);
