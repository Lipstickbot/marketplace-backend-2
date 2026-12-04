(() => {
  const script = document.currentScript;
  if (!script || document.querySelector('[data-keme-widget-root]')) return;
  let url;
  try {
    url = new URL(script.dataset.kemeWidget);
    const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.origin !== new URL(script.src).origin ||
        !/^\/api\/channels\/[a-f0-9-]{36}\/widget\/[A-Za-z0-9_-]{43}$/.test(url.pathname)) return;
  } catch { return; }
  const host = document.createElement('div');
  host.dataset.kemeWidgetRoot = '';
  host.style.cssText = 'all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483000;';
  const shadow = host.attachShadow({mode:'open'});
  shadow.innerHTML = `<style>:host{color-scheme:light}button{all:initial;display:block;margin-left:auto;padding:15px 20px;border-radius:28px;background:#1656d8;color:white;box-shadow:0 6px 24px #163a7955;font:600 14px system-ui;cursor:pointer}button:focus-visible{outline:3px solid #9dc9ff;outline-offset:3px}iframe{display:block;width:min(370px,calc(100vw - 32px));height:min(510px,calc(100dvh - 106px));border:1px solid #c7d9eb;border-radius:20px;background:white;box-shadow:0 10px 50px #142f6240;margin-bottom:12px}.waiting{box-sizing:border-box;width:min(370px,calc(100vw - 32px));padding:24px;margin-bottom:12px;background:#f4f8fc;color:#14243b;border:1px solid #c7d9eb;border-radius:20px;box-shadow:0 10px 50px #142f6240;font:14px/1.7 system-ui}.waiting strong{display:block;font-size:16px;margin-bottom:8px}iframe[hidden],.waiting[hidden]{display:none}</style><div class="waiting" role="status" hidden><strong>Keme AI</strong><span>Готовим помощника… Первый запуск может занять около минуты.</span></div><button type="button" aria-expanded="false">Спросить помощника</button>`;
  const button = shadow.querySelector('button');
  if (/^#[a-fA-F0-9]{6}$/.test(script.dataset.kemeAccent || '')) button.style.background = script.dataset.kemeAccent;
  const waiting = shadow.querySelector('.waiting');
  let frame, ready = false, expanded = false, timer;
  window.addEventListener('message', event => {
    if (!frame || event.source !== frame.contentWindow || event.origin !== url.origin || event.data?.type !== 'keme-widget-ready') return;
    ready = true;
    clearTimeout(timer);
    waiting.hidden = true;
    frame.hidden = !expanded;
  });
  button.addEventListener('click', () => {
    expanded = !expanded;
    clearTimeout(timer);
    button.setAttribute('aria-expanded', String(expanded));
    button.textContent = expanded ? 'Закрыть помощника' : 'Спросить помощника';
    if (!expanded) { if (frame) frame.hidden = true; waiting.hidden = true; return; }
    waiting.hidden = ready;
    waiting.querySelector('span').textContent = 'Готовим помощника… Первый запуск может занять около минуты.';
    if (!frame) {
      frame = document.createElement('iframe');
      frame.hidden = true;
      frame.title = 'Помощник Keme AI';
      frame.src = url.href;
      frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms');
      frame.referrerPolicy = 'no-referrer';
      shadow.prepend(frame);
    } else frame.hidden = !ready;
    if (!ready) timer = setTimeout(() => {
      if (ready || !expanded) return;
      waiting.querySelector('span').textContent = 'Помощник пока не запустился. Нажмите «Повторить» или попробуйте позже.';
      frame.remove(); frame = undefined; expanded = false;
      button.textContent = 'Повторить'; button.setAttribute('aria-expanded','false');
    },120000);
  });
  document.body.append(host);
})();
