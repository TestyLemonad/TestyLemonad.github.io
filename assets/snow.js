(() => {
  'use strict';

  // No cached flags: deleting .snow must take effect on the next page load.
  async function markerExists(url) {
    try {
      const response = await fetch(url, {
        method: 'HEAD',
        cache: 'no-store',
        redirect: 'error',
      });
      if (response.ok) return true;
      if (response.status === 404) return false;
    } catch {
      // Stay disabled if the flags cannot be checked (for example, offline).
    }
    return null;
  }

  async function init() {
    const directory = new URL('.', window.location.href);
    const [enabled, disabled] = await Promise.all([
      markerExists(new URL('/.snow', window.location.origin)),
      markerExists(new URL('.nosnow', directory)),
    ]);
    if (enabled !== true || disabled !== false) return;

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return;

    canvas.id = 'seasonal-snow';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'all: initial; position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 2147483647;';
    document.body.append(canvas);

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const printing = window.matchMedia('print');
    let width = 0;
    let height = 0;
    let flakes = [];
    let frame = null;
    let previousTime = null;

    function makeFlake() {
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        radius: 1 + Math.random() * 2.5,
        speed: 22 + Math.random() * 34,
        drift: 5 + Math.random() * 12,
        phase: Math.random() * Math.PI * 2,
        opacity: 0.35 + Math.random() * 0.45,
      };
    }

    function resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      // Keep the overlay light, including on phones and large monitors.
      const count = Math.min(120, Math.ceil(width * height / 16000));
      flakes = Array.from({ length: count }, makeFlake);
    }

    function draw(time) {
      const delta = previousTime === null ? 0 : Math.min((time - previousTime) / 1000, 0.05);
      previousTime = time;
      context.clearRect(0, 0, width, height);
      context.shadowColor = 'rgba(45, 65, 85, 0.45)';
      context.shadowBlur = 2;
      for (const flake of flakes) {
        flake.y += flake.speed * delta;
        flake.x += Math.sin(time / 2400 + flake.phase) * flake.drift * delta;
        if (flake.y > height + flake.radius) {
          flake.y = -flake.radius;
          flake.x = Math.random() * width;
        }
        if (flake.x < -flake.radius) flake.x = width + flake.radius;
        if (flake.x > width + flake.radius) flake.x = -flake.radius;
        context.beginPath();
        context.fillStyle = `rgba(255, 255, 255, ${flake.opacity})`;
        context.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
        context.fill();
      }
      frame = window.requestAnimationFrame(draw);
    }

    function updateAnimation() {
      const paused = document.hidden || reducedMotion.matches || printing.matches;
      canvas.style.display = paused ? 'none' : 'block';
      if (frame !== null) window.cancelAnimationFrame(frame);
      frame = null;
      previousTime = null;
      if (!paused) frame = window.requestAnimationFrame(draw);
    }

    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', updateAnimation);
    reducedMotion.addEventListener('change', updateAnimation);
    printing.addEventListener('change', updateAnimation);
    window.addEventListener('pagehide', () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      frame = null;
    });
    window.addEventListener('pageshow', updateAnimation);
    resize();
    updateAnimation();
  }

  // Loaded with defer on every page, so the body is already available.
  void init();
})();
