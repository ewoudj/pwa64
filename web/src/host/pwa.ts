import { registerSW } from 'virtual:pwa-register';

export function registerServiceWorker(): void {
  registerSW({
    immediate: true,
    onRegisteredSW(swUrl) {
      console.log('Service worker registered:', swUrl);
    },
    onRegisterError(err) {
      console.warn('Service worker registration failed:', err);
    },
  });
}

export function installViewportGuards(): void {
  const block = (e: Event) => e.preventDefault();
  document.addEventListener('gesturestart', block, { passive: false });
  document.addEventListener('gesturechange', block, { passive: false });
  document.addEventListener('gestureend', block, { passive: false });

  document.addEventListener(
    'touchmove',
    (e) => {
      const t = e.target as HTMLElement | null;
      if (
        t?.closest?.(
          'select, textarea, input, label, .touch-controls, .touch-zone, .hud-key, .hud-mode, .reset-btn, .menu-btn, .hud-actions, .add-more-games, button',
        )
      ) {
        return;
      }
      e.preventDefault();
    },
    { passive: false },
  );

  let lastTouchEnd = 0;
  document.addEventListener(
    'touchend',
    (e) => {
      const t = e.target as HTMLElement | null;
      if (
        t?.closest?.(
          'select, textarea, input, label, .touch-controls, .touch-zone, .hud-key, .hud-mode, .reset-btn, .menu-btn, button, .add-more-games',
        )
      ) {
        return;
      }
      const now = Date.now();
      if (now - lastTouchEnd <= 300) e.preventDefault();
      lastTouchEnd = now;
    },
    { passive: false },
  );

  window.addEventListener(
    'keydown',
    (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === '+' || e.key === '-' || e.key === '=' || e.key === '0')) {
        e.preventDefault();
      }
    },
    { passive: false },
  );
  window.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault();
    },
    { passive: false },
  );

  if (isStandaloneDisplay()) {
    history.pushState(null, '', location.href);
    window.addEventListener('popstate', () => {
      history.pushState(null, '', location.href);
    });
  }
}

export function isStandaloneDisplay(): boolean {
  const mq = window.matchMedia(
    '(display-mode: standalone), (display-mode: window-controls-overlay), (display-mode: fullscreen)',
  );
  const iosStandalone =
    'standalone' in navigator &&
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return mq.matches || !!iosStandalone;
}
