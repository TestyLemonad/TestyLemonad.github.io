/**
 * Установка TShot как приложения и доставка обновлений.
 * Офлайн-копию хранит service worker (../sw.js), здесь — его регистрация и две кнопки меню.
 */

export function setupPwa({ installButton, updateButton, toast }) {
  setupInstall(installButton, toast);
  if ('serviceWorker' in navigator) {
    // Service worker может быть запрещён (приватный режим, http) — игра работает и без него.
    setupUpdates(updateButton).catch((error) => console.warn('TShot: офлайн-режим недоступен', error));
  }
}

function setupInstall(button, toast) {
  let installEvent = null;

  globalThis.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installEvent = event;
    button.hidden = false;
  });
  globalThis.addEventListener('appinstalled', () => {
    button.hidden = true;
  });

  // На iOS события установки нет, а navigator.standalone есть только там.
  if (navigator.standalone === false) button.hidden = false;

  button.addEventListener('click', () => {
    if (!installEvent) {
      toast('Открой меню «Поделиться» и выбери «На экран „Домой“»', 'info', { duration: 6 });
      return;
    }
    // Событие одноразовое: если отказаться, браузер сам пришлёт новое.
    installEvent.prompt();
    installEvent = null;
    button.hidden = true;
  });
}

async function setupUpdates(button) {
  const release = document.querySelector('meta[name="tshot-release"]').content;

  button.addEventListener('click', () => location.reload());
  navigator.serviceWorker.addEventListener('message', (event) => {
    button.hidden = event.data?.release === release;
  });

  const registration = await navigator.serviceWorker.register('./sw.js', {
    updateViaCache: 'none',
  });
  // Установленное приложение может неделями висеть в фоне без перезагрузки.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) registration.update().catch(() => {});
  });
}
