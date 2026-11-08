/**
 * PWA64 host bridge — must load before vc64/emscripten key handlers.
 * Esc → parent menu; Tab → parent RUN/STOP. Wraps keydown listeners so Esc
 * is handled even when later capture handlers call stopImmediatePropagation.
 */
(function () {
  if (window.__pwa64Bridge) return;
  window.__pwa64Bridge = true;

  function notify(msg) {
    try {
      parent.postMessage({ msg: msg }, '*');
    } catch (e) {
      /* ignore */
    }
  }

  function intercept(e) {
    if (e.__pwa64Handled) return true;
    if (e.code === 'Escape' || e.key === 'Escape') {
      e.__pwa64Handled = true;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      notify('pwa64_menu');
      return true;
    }
    if (e.code === 'Tab' || e.key === 'Tab') {
      e.__pwa64Handled = true;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      notify('pwa64_runstop');
      return true;
    }
    return false;
  }

  // Own capture listener as early as possible.
  window.addEventListener('keydown', intercept, true);
  document.addEventListener('keydown', intercept, true);

  // Wrap future keydown listeners so Esc wins even if they register earlier
  // on another target, or use stopImmediatePropagation on the same target.
  var proto = EventTarget.prototype;
  var orig = proto.addEventListener;
  proto.addEventListener = function (type, listener, options) {
    if (type === 'keydown' && listener) {
      var fn =
        typeof listener === 'function'
          ? listener
          : listener.handleEvent.bind(listener);
      var wrapped = function (e) {
        if (intercept(e)) return;
        return fn.call(this, e);
      };
      return orig.call(this, type, wrapped, options);
    }
    return orig.call(this, type, listener, options);
  };
})();
