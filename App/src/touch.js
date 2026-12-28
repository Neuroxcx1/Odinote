// =====================================================
// Odinote — touch layer and small-screen detection
//
// All of the app's interaction (dragging nodes, size handles, connectors,
// marquee, sliders…) is built on `mousedown` plus `window.mousemove` /
// `window.mouseup`. On a phone those events barely arrive: the browser only
// emits "compatibility" mouse events for short taps, and cancels them as
// soon as the finger moves.
//
// Instead of rewriting the ~40 interactions one by one, here we translate a
// finger into the equivalent mouse sequence. Gestures that need the canvas
// state (one-finger panning over the empty canvas and pinch zoom) are
// resolved in Canvas.jsx; this bridge steps aside when it detects them.
// =====================================================

(function () {
  'use strict';

  // ─────────────────────────────────────────────────────────────
  // Detection: <html data-touch="1" data-mobile="1">
  // The CSS hangs off these attributes; the JS off window.odiIsMobile().
  // ─────────────────────────────────────────────────────────────
  const MOBILE_MAX_WIDTH = 860;   // phone or narrow window
  const TOUCH_MAX_WIDTH = 1180;   // tablet: touch but with plenty of room

  // Can the device produce touches?
  //
  // This used to be just `(pointer: coarse)`, and that query looks ONLY at the
  // primary pointer. It's enough for the browser to declare something else
  // —desktop mode, a paired mouse or pen— for it to give `false` on a phone,
  // and then this WHOLE layer goes to sleep: no touch bridge, no
  // touch-action, no connection points on selection. Single taps keep working
  // because the browser emulates them, but dragging doesn't, which is exactly
  // the failure that only showed up on the real phone.
  // We ask about capability, which is what really matters here.
  const mq = (q) => !!(window.matchMedia && window.matchMedia(q).matches);
  const isCoarse = () =>
    typeof window.ontouchstart !== 'undefined' ||
    (navigator.maxTouchPoints || 0) > 0 ||
    mq('(any-pointer: coarse)') ||
    mq('(pointer: coarse)');
  const isNarrow = () => window.innerWidth <= MOBILE_MAX_WIDTH;
  // A 1920px touch laptop must not switch to the phone layout just for having
  // a touch screen: the top bar fits there with room to spare. The touch
  // bridge below does activate on any touch device.
  const isMobile = () => isNarrow() || (isCoarse() && window.innerWidth <= TOUCH_MAX_WIDTH);

  function applyEnvFlags() {
    const html = document.documentElement;
    html.setAttribute('data-touch', isCoarse() ? '1' : '0');
    html.setAttribute('data-mobile', isMobile() ? '1' : '0');
    html.setAttribute('data-orient', window.innerHeight >= window.innerWidth ? 'portrait' : 'landscape');
    // 100vh on mobile includes the URL bar, which appears and disappears: we use
    // the real height so the canvas isn't cut off at the bottom.
    html.style.setProperty('--app-h', window.innerHeight + 'px');
    // What the keyboard covers at the bottom. On iPhone the window doesn't shrink
    // when it opens (the visual viewport does); on Android it depends on the
    // browser. The node bar goes on top (styles.css, --teclado): the formatting
    // stays attached to the keyboard, as in Notes. Below 80 px it's the address
    // bar appearing and disappearing, not the keyboard.
    const vv = window.visualViewport;
    const teclado = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
    html.style.setProperty('--teclado', (teclado > 80 ? teclado : 0) + 'px');
  }

  applyEnvFlags();
  window.addEventListener('resize', applyEnvFlags);
  window.addEventListener('orientationchange', () => setTimeout(applyEnvFlags, 150));
  // On mobile the resize event doesn't always arrive when the URL bar or the
  // keyboard is shown/hidden; visualViewport does, and a ResizeObserver covers the rest.
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', applyEnvFlags);
    window.visualViewport.addEventListener('scroll', applyEnvFlags);
  }
  if (window.ResizeObserver) {
    try { new ResizeObserver(applyEnvFlags).observe(document.documentElement); } catch (e) {}
  }
  if (window.matchMedia) {
    const mq = window.matchMedia('(orientation: portrait)');
    if (mq.addEventListener) mq.addEventListener('change', applyEnvFlags);
  }

  // ── When returning to the app from another one ──
  //
  // Inside an APK this happens constantly: you go to WhatsApp, come back, and
  // the interface shows up misplaced —the search bar where it used to be—
  // until you touch the screen and something forces it to reposition.
  //
  // The reason is that while the app is in the background Android may resize
  // the window (the status bar, the navigation bar, a keyboard left open) and
  // on return a `resize` doesn't always arrive: the page wakes up believing it
  // measures what it did when it left.
  //
  // So on return the measurements are looked at again. The fake `resize` is
  // for the parts of the app that subscribed to the event instead of to these
  // flags, and the double notice —right away and half a second later— is
  // because the phone takes a moment to give the final measurements: asking
  // only immediately returns the old ones.
  // ── The canvas must never scroll internally. Never. ──
  //
  // `.canvas-wrap` has `overflow: hidden`, which makes you think it can't
  // scroll. It isn't true: the browser scrolls it ON ITS OWN when something
  // inside receives focus, to "bring it into view". And it never puts it back.
  //
  // Since everything positioned inside moves with it, the search bar and the
  // color palette went off the screen to the left, while the node rail —which
  // is fixed— stayed calmly in place. That is what looked like "the interface
  // misplaced", and it explains why it fixed itself on touching the screen:
  // anything that gave focus back repositioned it.
  //
  // Measured on the phone with the app open: scrollLeft = 137px and the search
  // bar at x = -129. Setting it to zero, it returns to x = 8.
  //
  // The canvas already moves with its own thing (a transform), so a browser
  // scroll here is never legitimate: it is undone, period. At the root this is
  // fixed by `overflow: clip` in the stylesheet, which stops the container
  // from being scrollable at all. Here only the finishing touch remains for
  // old WebViews that don't understand `clip`, and for the case of returning to
  // the app with the canvas already crooked from before.
  const enderezaLienzo = () => {
    document.querySelectorAll('.canvas-wrap').forEach((t) => {
      if (t.scrollLeft) t.scrollLeft = 0;
      if (t.scrollTop) t.scrollTop = 0;
    });
  };

  const alVolver = () => {
    applyEnvFlags();
    enderezaLienzo();
    try { window.dispatchEvent(new Event('resize')); } catch (e) {}
    setTimeout(() => {
      applyEnvFlags();
      enderezaLienzo();
      try { window.dispatchEvent(new Event('resize')); } catch (e) {}
    }, 450);
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) alVolver(); });
  window.addEventListener('pageshow', alVolver);
  window.addEventListener('focus', alVolver);
  // Capacitor notifies with its own events, which arrive before visibilitychange
  // when the app is restored from the recents list.
  document.addEventListener('resume', alVolver);
  document.addEventListener('deviceready', alVolver);

  window.odiIsMobile = isMobile;
  window.odiIsTouch = isCoarse;

  // Capability is not the same as use: a touch laptop with a mouse can do
  // both. To decide things like "double tap does NOT enter editing" you need
  // to know what was just interacted with, not what the device supports.
  window.odiLastInputWasTouch = false;
  document.addEventListener('touchstart', () => { window.odiLastInputWasTouch = true; }, { capture: true, passive: true });
  document.addEventListener('mousedown', (e) => {
    if (!e.odiSynthetic) window.odiLastInputWasTouch = false;
  }, true);

  // ─────────────────────────────────────────────────────────────
  // Browser zoom lock while typing
  //
  // Even though fields no longer go below 16px, the browser may still zoom
  // the page when focusing something small (for example a node's text with
  // the canvas zoomed out). The app doesn't control that zoom and it leaves
  // the user trapped. While a field is focused we forbid zooming in; on
  // leaving we allow it again, so it never stays locked.
  // ─────────────────────────────────────────────────────────────
  const VIEWPORT_FREE = 'width=device-width, initial-scale=1.0, viewport-fit=cover';
  const VIEWPORT_LOCKED = VIEWPORT_FREE + ', maximum-scale=1.0';

  function setViewport(content) {
    const meta = document.querySelector('meta[name="viewport"]');
    if (meta && meta.getAttribute('content') !== content) meta.setAttribute('content', content);
  }

  function isEditable(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  document.addEventListener('focusin', (e) => {
    if (isCoarse() && isEditable(e.target)) setViewport(VIEWPORT_LOCKED);
  }, true);
  document.addEventListener('focusout', () => {
    if (!isCoarse()) return;
    // A breather: when jumping from one field to another we don't want to
    // release and re-lock in the same blink.
    setTimeout(() => {
      if (!isEditable(document.activeElement)) setViewport(VIEWPORT_FREE);
    }, 80);
  }, true);

  // ─────────────────────────────────────────────────────────────
  // Remote diagnostics (ONLY on the local-network test server)
  //
  // A phone has no devtools at hand, so a failure that only happens there is
  // impossible to describe beyond "it doesn't work". When the page is served
  // from dev-server.js, it keeps sending what happens —JS errors and a
  // summary of each gesture— and it shows up in the PC console. Served from
  // GitHub Pages this block isn't activated: it sends nothing anywhere.
  // ─────────────────────────────────────────────────────────────
  // Only dev-server.js's port. Careful: the desktop app is also served from
  // 127.0.0.1 (main.js uses port 38471), so checking "is a local IP" would
  // activate this INSIDE the executable, sending requests to a mailbox that
  // doesn't exist there. The port rules it out unambiguously.
  const isLocalDev = location.port === '4173' || /[?&]odidebug=1\b/.test(location.search);

  const logQueue = [];
  let logTimer = null;

  function sendLogs() {
    logTimer = null;
    if (!logQueue.length) return;
    const batch = logQueue.splice(0, logQueue.length);
    try {
      fetch('/__log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batch),
        keepalive: true,
      }).catch(function () {});
    } catch (e) {}
  }

  function remoteLog(kind, text) {
    if (!isLocalDev) return;
    logQueue.push({ kind: kind, text: String(text).slice(0, 500) });
    if (!logTimer) logTimer = setTimeout(sendLogs, 400);
  }
  window.odiRemoteLog = remoteLog;

  if (isLocalDev) {
    window.addEventListener('error', (e) => {
      remoteLog('ERROR', (e.message || 'error') + ' @ ' + (e.filename || '?') + ':' + (e.lineno || '?'));
    });
    window.addEventListener('unhandledrejection', (e) => {
      remoteLog('PROMESA', (e.reason && (e.reason.message || e.reason)) || 'rechazo sin motivo');
    });
    const origError = console.error;
    console.error = function () {
      try { remoteLog('console.error', Array.prototype.join.call(arguments, ' ')); } catch (err) {}
      return origError.apply(console, arguments);
    };
    remoteLog('INICIO', 'build ' + (window.ODINOTE_BUILD || '?') +
      ' · ' + window.innerWidth + 'x' + window.innerHeight +
      ' · táctil=' + isCoarse() + ' · maxTouchPoints=' + (navigator.maxTouchPoints || 0));
  }

  // ─────────────────────────────────────────────────────────────
  // Zoomed-page notice
  //
  // If the browser already carries a saved zoom for the site (Brave and
  // Chrome remember it per domain, and clearing cookies does NOT clear it),
  // the interface looks giant and the app seems broken. Fixing the cause
  // doesn't undo that already-saved zoom, so the user has to be told: it's
  // the only thing that can remove it.
  // ─────────────────────────────────────────────────────────────
  function pageZoomFactor() {
    try {
      const sw = window.screen && window.screen.width;
      if (!sw || !window.innerWidth) return 1;
      return sw / window.innerWidth;
    } catch (e) { return 1; }
  }

  let zoomNoticeShown = false;
  function checkPageZoom() {
    if (zoomNoticeShown || !isCoarse()) return;
    // Portrait only: in landscape screen.width still gives the short side
    // on quite a few phones and it would be a false positive.
    if (window.innerHeight < window.innerWidth) return;
    // A phone at 100% never goes below ~320px of logical width.
    if (!(pageZoomFactor() > 1.35 && window.innerWidth < 320)) return;

    zoomNoticeShown = true;
    const es = (navigator.language || 'en').toLowerCase().indexOf('es') === 0;
    const bar = document.createElement('div');
    bar.setAttribute('role', 'status');
    bar.style.cssText = [
      'position:fixed', 'left:8px', 'right:8px', 'bottom:8px', 'z-index:999998',
      'background:#232123', 'color:#F0EEF0', 'padding:12px 14px', 'border-radius:12px',
      'font:600 13px/1.45 system-ui,sans-serif', 'box-shadow:0 6px 24px rgba(0,0,0,.35)',
      'display:flex', 'gap:10px', 'align-items:flex-start',
    ].join(';');
    const text = document.createElement('div');
    text.style.flex = '1';
    const ampliada = Math.round(pageZoomFactor() * 100);
    // window.t may not exist yet if this runs right at load (data.js comes later).
    text.textContent = window.t
      ? window.t(`Tu navegador tiene esta página ampliada (${ampliada}%), por eso se ve todo gigante. Ponla al 100% en el menú ⋮ del navegador → Zoom.`, `Your browser has this page zoomed in (${ampliada}%), which is why everything looks huge. Set it back to 100% from the browser ⋮ menu → Zoom.`)
      : (es ? `Tu navegador tiene esta página ampliada (${ampliada}%), por eso se ve todo gigante. Ponla al 100% en el menú ⋮ del navegador → Zoom.` : `Your browser has this page zoomed in (${ampliada}%), which is why everything looks huge. Set it back to 100% from the browser ⋮ menu → Zoom.`);
    const close = document.createElement('button');
    close.textContent = window.t ? window.t('Vale', 'Got it') : (es ? 'Vale' : 'Got it');
    close.style.cssText = 'background:#90B968;color:#1A1A1A;border:0;border-radius:8px;padding:8px 12px;font:700 13px system-ui,sans-serif;flex:0 0 auto';
    close.onclick = () => bar.remove();
    bar.appendChild(text);
    bar.appendChild(close);
    (document.body || document.documentElement).appendChild(bar);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(checkPageZoom, 1200));
  } else {
    setTimeout(checkPageZoom, 1200);
  }

  // ─────────────────────────────────────────────────────────────
  // Touch → mouse bridge
  // ─────────────────────────────────────────────────────────────

  // Controls the browser must handle itself: if we block their touch they
  // don't get focus, the keyboard doesn't appear and you can't place the
  // cursor inside text being edited.
  // The drawing layer handles itself with pointer events (which do carry pen
  // pressure). If the bridge touched it, every stroke would become a node drag.
  const NATIVE_SELECTOR =
    'input, textarea, select, option, [contenteditable="true"], [contenteditable=""], ' +
    'audio, video, iframe, .draw-layer, [data-native-touch]';

  const MOVE_THRESHOLD = 5;    // px before considering it a drag
  const LONG_PRESS_MS = 520;   // mantener pulsado = clic derecho
  const DOUBLE_TAP_MS = 380;
  const DOUBLE_TAP_DIST = 28;

  let drag = null;             // one-finger gesture in progress
  let lastTap = null;          // { x, y, time } to detect the double tap
  let longPressTimer = null;

  // Diagnostics of the last gesture. On a phone there is no console, and without
  // this the only information available is "it doesn't work": you can't tell
  // whether the touch arrived, whether the bridge took it or let it through, or
  // whether the browser allowed it to be canceled. Visible by tapping the
  // version label in Settings.
  window.odiTouchDiag = 'nothing touched yet';
  let diag = null;
  const shortName = (el) => {
    if (!el || !el.tagName) return '?';
    const c = (el.className && el.className.toString ? el.className.toString() : '').trim().split(/\s+/)[0];
    return el.tagName.toLowerCase() + (c ? '.' + c : '');
  };
  // The same diagnostics, but IN VIEW on the phone's screen.
  //
  // It was hidden behind tapping the version label in Settings, and so it was
  // never read: when something doesn't work with the finger, the last thing
  // anyone does is go to Settings looking for a piece of text. Now, with
  // ?odidebug=1 in the address, a strip appears at the bottom with what
  // happened in the last gesture, which can be read or photographed without
  // leaving where the failure is.
  //
  // It is separate from `?odidebug=1`, with its own `?odidebug=2`: the remote
  // log is handy to have always on while testing on the phone, but a black
  // strip covering the bottom edge gets in the way once what is being tested
  // is no longer touch.
  const verCinta = /[?&]odidebug=2\b/.test(location.search);

  let cinta = null;
  function pintaDiag(texto) {
    if (!verCinta) return;
    if (!cinta) {
      cinta = document.createElement('div');
      cinta.style.cssText = [
        'position:fixed', 'left:4px', 'right:4px', 'bottom:4px', 'z-index:999999',
        'background:rgba(20,18,20,.92)', 'color:#EDEBED', 'padding:6px 8px',
        'border-radius:8px', 'font:600 10px/1.35 ui-monospace,monospace',
        'pointer-events:none',   // it must never get in the way of the gesture it measures
        'white-space:pre-wrap', 'word-break:break-word',
      ].join(';');
      (document.body || document.documentElement).appendChild(cinta);
    }
    cinta.textContent = 'build ' + (window.ODINOTE_BUILD || '?') +
      ' | touch=' + (isCoarse() ? 'yes' : 'NO') +
      ' mobile=' + (isMobile() ? 'yes' : 'no') + '\n' + texto +
      '\nPENCIL: ' + (Object.keys(lapiz).map(k => k + ' ' + lapiz[k]).join(' | ') || 'nothing has arrived');
  }

  // What the drawing layer receives from a stylus, counted by event name. With
  // ?odidebug=2 the person with the iPad can send a photo of the strip and it
  // tells whether Safari sends the Pencil at all, or cancels it.
  const lapiz = {};
  if (verCinta) {
    window.odiDiagLapiz = (tipo) => {
      lapiz[tipo] = (lapiz[tipo] || 0) + 1;
      pintaDiag(window.odiTouchDiag);
    };
  }

  const publishDiag = () => {
    if (!diag) return;
    window.odiTouchDiag =
      'on ' + diag.target +
      ' | bridge ' + (diag.bridged ? 'YES' : 'NO (' + diag.skipReason + ')') +
      ' | moves ' + diag.moves +
      ' | cancelable ' + (diag.moves ? (diag.cancelable ? 'yes' : 'NO') : '-') +
      ' | ' + diag.outcome;
    pintaDiag(window.odiTouchDiag);
  };

  function closestEl(el, selector) {
    // SVGElement supports closest in modern browsers, but we handle the case of
    // text nodes and elements already detached from the document.
    let node = el;
    while (node && node.nodeType !== 1) node = node.parentNode;
    if (!node || !node.closest) return null;
    try { return node.closest(selector); } catch (e) { return null; }
  }

  // Did the finger land on an area that already has its own scroll and plenty
  // of content? Then the user wants to scroll it, not drag the node.
  function scrollableAncestor(el) {
    let node = el;
    while (node && node !== document.body && node.nodeType === 1) {
      const style = window.getComputedStyle(node);
      const oy = style.overflowY;
      const ox = style.overflowX;
      if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight - node.clientHeight > 4) return node;
      if ((ox === 'auto' || ox === 'scroll') && node.scrollWidth - node.clientWidth > 4) return node;
      node = node.parentNode;
    }
    return null;
  }

  // The empty canvas is governed by Canvas.jsx (one finger = pan). With an
  // active tool we do bridge it, because there dragging creates the node.
  function isBareCanvasSurface(el) {
    const wrap = closestEl(el, '.canvas-wrap');
    if (!wrap) return false;
    if (wrap.classList.contains('placing') || wrap.classList.contains('linking')) return false;
    if (el === wrap) return true;
    const cl = el.classList;
    if (!cl) return false;
    return cl.contains('canvas-surface') || cl.contains('canvas-content') ||
           cl.contains('connectors') || cl.contains('board-cover-grid');
  }

  function shouldSkip(el) {
    if (!el) return true;
    if (closestEl(el, NATIVE_SELECTOR)) return true;
    if (isBareCanvasSurface(el)) return true;
    return false;
  }

  // After a "deferred" tap we emit the mouse sequence ourselves. If the browser
  // also emits its own compatibility one, the button would be pressed twice:
  // we swallow it for a moment.
  function swallowCompatMouse() {
    const stop = (ev) => {
      if (ev.odiSynthetic) return;
      ev.stopImmediatePropagation();
      ev.preventDefault();
    };
    const types = ['mousedown', 'mouseup', 'click', 'dblclick'];
    types.forEach(t => document.addEventListener(t, stop, true));
    setTimeout(() => types.forEach(t => document.removeEventListener(t, stop, true)), 400);
  }

  function fireMouse(type, touch, target, detail) {
    const ev = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      view: window,
      detail: detail || 0,
      clientX: touch.clientX,
      clientY: touch.clientY,
      screenX: touch.screenX,
      screenY: touch.screenY,
      button: type === 'contextmenu' ? 2 : 0,
      buttons: (type === 'mouseup' || type === 'click' || type === 'dblclick') ? 0 : 1,
      ctrlKey: false, shiftKey: false, altKey: false, metaKey: false,
    });
    ev.odiSynthetic = true;

    // ── If the element the finger started on no longer exists ──
    //
    // An event fired on an element that React has already removed from the page
    // doesn't bubble anywhere: it reaches neither the document nor window. And
    // whoever was waiting for the "release" up there waits forever.
    //
    // That is how the canvas got stuck when dragging a tool: when the drag
    // starts, the menu you pulled it from closes, so the button disappears; when
    // you lift the finger, the mouseup was fired on that ghost button and nobody
    // heard it. The result: the tool armed forever, the ghost stuck to the
    // finger and the canvas unresponsive.
    //
    // With a mouse this never happens, because the browser delivers its events
    // to whatever is under the cursor at that moment. Here we do the same.
    let destino = target;
    if (destino && destino.isConnected === false) destino = targetUnder(touch) || document;
    destino.dispatchEvent(ev);
    return ev;
  }

  // Element under the finger right now (may not be the touchstart's).
  function targetUnder(touch) {
    return document.elementFromPoint(touch.clientX, touch.clientY);
  }

  function findTouch(list, id) {
    for (let i = 0; i < list.length; i++) {
      if (list[i].identifier === id) return list[i];
    }
    return null;
  }

  function clearLongPress() {
    if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
  }

  // Releases the gesture without producing a click (used when a second finger
  // comes in or when the long press already opened the context menu).
  function abortDrag() {
    clearLongPress();
    if (!drag) return;
    // If it was deferred we never emitted the mousedown, so there is nothing
    // to close either.
    if (!drag.deferred) fireMouse('mouseup', drag.last, drag.target);
    drag = null;
  }

  document.addEventListener('touchstart', (e) => {
    if (!isCoarse()) return;

    // Second finger: it's a pinch, which Canvas.jsx resolves.
    if (e.touches.length > 1) {
      // Safety net for the lock above: if focus was lost in a way that didn't
      // fire focusout (the node was unmounted, the browser closed the
      // keyboard…), the lock would stay on and the user again unable to zoom
      // out. Two fingers means "I want to zoom": it is released.
      setViewport(VIEWPORT_FREE);
      abortDrag();
      return;
    }

    const t = e.changedTouches[0];
    const target = document.elementFromPoint(t.clientX, t.clientY) || e.target;

    diag = { target: shortName(target), bridged: false, skipReason: '', moves: 0, cancelable: e.cancelable, outcome: 'in progress' };
    publishDiag();

    if (shouldSkip(target)) {
      diag.skipReason = closestEl(target, NATIVE_SELECTOR) ? 'native field'
        : isBareCanvasSurface(target) ? 'canvas (Canvas handles it)'
        : 'other';
      diag.outcome = 'ignored';
      publishDiag();
      drag = null;
      return;
    }
    diag.bridged = true;

    const inCanvas = !!closestEl(target, '.canvas-wrap');
    const scroller = scrollableAncestor(target);

    // Area with its own scroll OUTSIDE the canvas (the tool rail, the project
    // list, a modal…): the gesture can still be a scroll, so we block nothing
    // and wait and see. If the finger doesn't move, on lifting we turn it into
    // a click; if it moves, it was a scroll and we step aside.
    const deferred = !inCanvas && !!scroller;

    drag = {
      id: t.identifier,
      target,
      startX: t.clientX,
      startY: t.clientY,
      lastY: t.clientY,
      moved: false,
      last: t,
      deferred,
      // Inside the canvas native scrolling is off
      // (touch-action: none), so if there is an area with scroll —a long
      // note, for example— we scroll it ourselves: vertical finger =
      // scroll its content, horizontal = drag the node.
      scroller: inCanvas ? scroller : null,
      // The outer one is kept separately: needed to know whether the rail still has
      // room in the direction the finger is going before treating the gesture as a scroll.
      scrollerFuera: inCanvas ? null : scroller,
      axisDecided: false,
      scrolling: false,
    };

    if (deferred) return;

    // Blocks the compatibility mouse events and native scroll/zoom.
    // Without this every gesture would run twice (ours and the browser's)
    // and the canvas would move on its own.
    if (e.cancelable) e.preventDefault();

    fireMouse('mousedown', t, target, 1);

    // Long press = right click. ONLY outside a node: when dragging with a finger
    // it's normal to rest it for a moment before moving, and if that moment
    // went past half a second the timer canceled the drag and the node no
    // longer moved — "I can't drag" with no further clue. On a node it isn't
    // needed: its bar already has color, edit, duplicate and delete. The empty
    // canvas is handled by Canvas.jsx (there, holding is the selection
    // rectangle) and is left alone.
    const wrap = closestEl(target, '.canvas-wrap');
    const toolActive = wrap && (wrap.classList.contains('placing') || wrap.classList.contains('linking'));
    const onItem = !!closestEl(target, '.item, .col-child-wrap');
    if (!toolActive && !onItem) {
      clearLongPress();
      longPressTimer = setTimeout(() => {
        longPressTimer = null;
        if (!drag || drag.moved) return;
        const held = drag;
        fireMouse('mouseup', held.last, held.target);
        fireMouse('contextmenu', held.last, held.target);
        drag = null;
        if (navigator.vibrate) { try { navigator.vibrate(12); } catch (err) {} }
      }, LONG_PRESS_MS);
    }
  }, { capture: true, passive: false });

  document.addEventListener('touchmove', (e) => {
    if (!drag) return;
    if (e.touches.length > 1) { abortDrag(); return; }

    const t = findTouch(e.changedTouches, drag.id);
    if (!t) return;
    drag.last = t;
    if (diag) { diag.moves++; diag.cancelable = e.cancelable; publishDiag(); }

    if (!drag.moved) {
      const dx = t.clientX - drag.startX;
      const dy = t.clientY - drag.startY;
      if (Math.abs(dx) > MOVE_THRESHOLD || Math.abs(dy) > MOVE_THRESHOLD) {
        drag.moved = true;
        clearLongPress();
      }
    }

    // ── Area with scroll outside the canvas: scroll it or pull something out of it? ──
    //
    // Here was the "I can't drag on the phone" failure, and it wasn't in the
    // nodes: it was in the TOOL RAIL. The rail is a column with its own scroll,
    // so every gesture that started on it was marked as "let's wait, maybe they
    // want to scroll it", and as soon as the finger moved a hair the bridge
    // stepped aside completely — without ever having fired the `mousedown`.
    // Single taps did arrive (that's why the rail buttons responded), but
    // pulling a tool onto the canvas to create a node was literally impossible
    // with the finger.
    //
    // The diagnostics gave it away: «on div.tool-icon | bridge YES | moves 1 |
    // in progress» — one movement, and nothing more from there.
    //
    // Now it is decided by axis, just as was already done inside the canvas:
    // up or down scrolls the rail; toward the canvas pulls the tool out. And
    // the `mousedown` is fired at that moment, at the point where the finger
    // started, so the drag is born where it should.
    if (drag.deferred) {
      if (!drag.moved) return;
      if (!drag.axisDecided) {
        drag.axisDecided = true;
        const dx = Math.abs(t.clientX - drag.startX);
        const dy = Math.abs(t.clientY - drag.startY);
        const el = drag.scrollerFuera;

        // We have to look at WHICH AXIS that area scrolls on, not assume it's
        // vertical. The tool rail is a column and scrolls up and down; the bar
        // of the node being edited is a row and scrolls sideways. Looking only
        // at the vertical axis, a finger going right over that bar was taken as
        // "pulling something out of here" and its scrolling was blocked: there was
        // no way to reach the options that were off the screen.
        const puedeY = !!el && el.scrollHeight - el.clientHeight > 4;
        const puedeX = !!el && el.scrollWidth - el.clientWidth > 4;
        const vertical = dy > dx * 1.6;
        const horizontal = dx > dy * 1.6;

        const cuerdaY = () => (t.clientY < drag.startY)
          ? el.scrollTop < el.scrollHeight - el.clientHeight - 1
          : el.scrollTop > 1;
        const cuerdaX = () => (t.clientX < drag.startX)
          ? el.scrollLeft < el.scrollWidth - el.clientWidth - 1
          : el.scrollLeft > 1;

        // It goes along the axis that area scrolls on, and it still has room
        // in that direction: it's a scroll, we step aside.
        const esScroll = (vertical && puedeY && cuerdaY()) ||
                         (horizontal && puedeX && cuerdaX());
        if (esScroll) {
          if (diag) { diag.outcome = 'stepped aside (scroll)'; publishDiag(); }
          drag = null;
          return;
        }
        // It wasn't: the real drag starts, from the origin point.
        drag.deferred = false;
        swallowCompatMouse();
        fireMouse('mousedown', {
          clientX: drag.startX, clientY: drag.startY,
          screenX: drag.startX, screenY: drag.startY,
        }, drag.target, 1);
        if (diag) { diag.outcome = 'DRAG from a scroll area'; publishDiag(); }
      }
    }

    // Long note (or another area with scroll) inside the canvas: as soon as it's
    // known where the finger is going, either its content scrolls or the node is dragged.
    if (drag.scroller && !drag.axisDecided && drag.moved) {
      drag.axisDecided = true;
      const dx = Math.abs(t.clientX - drag.startX);
      const dy = Math.abs(t.clientY - drag.startY);
      // Clearly vertical, not "a bit more vertical than horizontal": otherwise
      // any diagonal drag was interpreted as scrolling and the node stayed
      // stuck. And only if there really is content left in that direction.
      const el = drag.scroller;
      const room = (t.clientY < drag.startY)
        ? el.scrollTop < el.scrollHeight - el.clientHeight - 1
        : el.scrollTop > 1;
      drag.scrolling = dy > dx * 1.6 && room;
      // If it is a scroll, we close the node drag already started
      // (it never moved, so it leaves no trace).
      if (drag.scrolling) fireMouse('mouseup', t, drag.target);
    }
    if (drag.scrolling) {
      if (e.cancelable) e.preventDefault();
      drag.scroller.scrollTop -= (t.clientY - drag.lastY);
      drag.lastY = t.clientY;
      return;
    }
    drag.lastY = t.clientY;

    if (e.cancelable) e.preventDefault();
    // A real mouse emits mousemove on the element UNDER the cursor at every
    // instant, not on the one that was pressed. Everything that detects a drop
    // target (an arrow looking for a node, a card falling into a column) looks
    // at that target: if we always sent it the origin node, it would never
    // find anything.
    fireMouse('mousemove', t, targetUnder(t) || drag.target);
  }, { capture: true, passive: false });

  function endTouch(e) {
    if (!drag) return;
    clearLongPress();

    const t = findTouch(e.changedTouches, drag.id) || drag.last;
    const { target, moved, deferred, scrolling } = drag;
    drag = null;

    if (diag) {
      diag.outcome = scrolling ? 'scrolled content'
        : moved ? (deferred ? 'stepped aside (scroll)' : 'DRAG')
        : 'tap';
      publishDiag();
      remoteLog('gesto', window.odiTouchDiag + ' | foco=' + shortName(document.activeElement));
    }

    // It was a scroll of a node's content: the mouseup was already emitted when
    // the axis was decided, and no click or double tap applies.
    if (scrolling) { lastTap = null; return; }

    if (deferred) {
      if (moved) { lastTap = null; return; }
      // Clean tap inside an area with scroll: now we do know it wasn't a
      // scroll, so we emit it all at once.
      if (e.cancelable) e.preventDefault();
      swallowCompatMouse();
      fireMouse('mousedown', t, target, 1);
      fireMouse('mouseup', t, target);
    } else {
      // Same as in mousemove: on release, the event must come from the element
      // under the finger, which is the drag's target.
      fireMouse('mouseup', t, (moved && targetUnder(t)) || target);
      if (moved) { lastTap = null; return; }
    }

    // It was a clean tap. Since we block the compatibility events, the browser
    // won't emit the click: we emit it ourselves.
    fireMouse('click', t, target, 1);

    const now = Date.now();
    if (lastTap &&
        now - lastTap.time < DOUBLE_TAP_MS &&
        Math.abs(t.clientX - lastTap.x) < DOUBLE_TAP_DIST &&
        Math.abs(t.clientY - lastTap.y) < DOUBLE_TAP_DIST) {
      // Double tap = double click: it's how you enter editing a note or open a
      // nested board.
      fireMouse('dblclick', t, target, 2);
      lastTap = null;
    } else {
      lastTap = { x: t.clientX, y: t.clientY, time: now };
    }
  }

  document.addEventListener('touchend', endTouch, { capture: true, passive: false });
  // `touchcancel` is fired by the browser when it decides to keep the gesture
  // for itself (it takes it for a scroll, or the system opens something on top).
  // It's noted because it is one of the few things that happen on a real phone
  // and never on an emulated one: if the drag dies here, the diagnostics say so
  // in so many words instead of leaving a "doesn't work" with no cause.
  document.addEventListener('touchcancel', () => {
    if (diag && drag) { diag.outcome = 'CANCELLED by the browser'; publishDiag(); }
    abortDrag();
    lastTap = null;
  }, { capture: true, passive: false });
})();
