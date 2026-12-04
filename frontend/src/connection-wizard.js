import { request } from './api.js';
import { serverEnvironment, serverExample } from './server-examples.js';
import { agentExamples } from './agent-examples.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const targets = [
  ['website','Чат на сайте','Помощник для посетителей'],
  ['telegram','Telegram','Бот для общения с клиентами'],
  ['whatsapp','WhatsApp','Бизнес-номер через Meta'],
  ['claude','Чат Claude','Подключение помощника'],
  ['claude-code','Claude Code','Помощник для работы с кодом'],
  ['api','Мой сервер','Готовый код для приложения'],
];

export function targetPicker() {
  return `<fieldset class="connection-targets"><legend>Куда подключить агента?</legend><div class="connection-target-grid">${targets.map(([id,name,description], index) => `<label class="connection-target"><input type="radio" name="connection_target" value="${id}" ${index === 0 ? 'checked' : ''}><span><strong>${name}</strong><small>${description}</small></span></label>`).join('')}</div></fieldset>`;
}

const consent = '<label class="channel-consent"><input name="publish" type="checkbox" required><span>Разрешаю агенту отвечать посетителям этого канала по выбранным инструкциям и документам. Использую только данные, которые можно показывать клиентам.</span></label>';
const copyBlock = (label, value) => `<label class="channel-copy-label">${label}<textarea class="channel-copy-value" readonly rows="3">${escape(value)}</textarea></label><button type="button" class="btn btn--secondary" data-channel-copy>Копировать</button>`;

export function setupConnectionWizard(host, agent, tell, integrationBase) {
  const panel = host.querySelector('#connection-setup');
  let selected = 'website', integration, key, generation = 0, busy = false;
  let channelConfigs = [];
  let previewCleanup;

  function render() {
    previewCleanup?.();
    if (!integration) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    const target = targets.find(([id]) => id === selected);
    const config = channelConfigs.find(item => item.kind === selected && item.enabled);
    const base = integrationBase(integration.agent_slug);
    const mcp = base.replace(/\/v1$/, '/mcp');
    panel.innerHTML = `<header class="channel-heading agent-settings-heading"><h2>${target[1]}</h2><span class="pill">${config ? 'Настройки сохранены' : 'Нужна настройка'}</span></header><div class="channel-body"></div><p class="channel-status" role="status"></p><div class="channel-result"></div>
      <details class="channel-probe"><summary>Попробовать помощника</summary><form class="work-form" data-channel-probe><label>Ваш вопрос<textarea name="message" maxlength="4000" required>${escape(agentExamples(integration.agent_slug)[0])}</textarea></label><div class="work-row">${agentExamples(integration.agent_slug).map((text,index)=>`<button type="button" class="btn btn--secondary" data-example="${index}">${index ? 'Другой пример' : 'Пример вопроса'}</button>`).join('')}</div><button class="btn btn--primary" type="submit">Спросить помощника</button></form><p class="channel-probe-answer" role="status" aria-atomic="true"></p></details>`;
    const body = panel.querySelector('.channel-body');
    if (selected === 'website') {
      body.innerHTML = `<p class="muted">Добавьте на сайт плавающее окно чата с помощником.</p><form class="work-form" data-channel-form><label>Адрес сайта<input type="url" name="origin" placeholder="https://example.kz" value="${escape(config?.origins?.[0] || '')}" required></label><div class="channel-widget-fields"><label>Название помощника<input name="title" maxlength="60" value="${escape(config?.title || agent.name)}" required></label><label>Цвет чата<input type="color" name="accent" value="${escape(config?.accent || '#1656d8')}"></label></div>${consent}<button class="btn btn--primary" type="submit">${config ? 'Обновить виджет' : 'Создать виджет'}</button></form>`;
      if (config) showResult(config);
    } else if (selected === 'telegram') {
      body.innerHTML = `<p class="muted">Создайте своего бота через <a class="link" href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">@BotFather</a> и вставьте его токен. Keme AI настроит приём сообщений и ответы агента в личных чатах.</p><form class="work-form" data-channel-form><label>Токен бота<input type="password" name="telegram_token" autocomplete="new-password" placeholder="Токен от BotFather" required></label><label class="channel-consent"><input name="replace_webhook" type="checkbox"><span>Заменить существующее подключение бота, если он уже работает с другим сервисом.</span></label>${consent}<button class="btn btn--primary" type="submit">Подключить Telegram</button></form>`;
      if (config) showResult(config);
    } else if (selected === 'whatsapp') {
      body.innerHTML = `<p class="muted">Подключите свой бизнес-номер из <a class="link" href="https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/" target="_blank" rel="noopener noreferrer">Meta WhatsApp Cloud API</a>. Завершение настройки webhook выполняется в Meta. Доступ для универсальных ИИ-ассистентов ограничен <a class="link" href="https://www.whatsapp.com/legal/business-solution-terms/" target="_blank" rel="noopener noreferrer">правилами WhatsApp</a>.</p><form class="work-form" data-channel-form><label>Phone Number ID<input name="phone_number_id" inputmode="numeric" pattern="[0-9]{5,30}" value="${escape(config?.phone_number_id || '')}" required></label><label>Access Token<input type="password" name="whatsapp_token" autocomplete="new-password" required></label><label>App Secret<input type="password" name="app_secret" autocomplete="new-password" required></label>${consent}<button class="btn btn--primary" type="submit">Проверить номер и сохранить</button></form>`;
      if (config) showResult(config);
    } else if (selected === 'claude' || selected === 'claude-code') {
      panel.querySelector('.pill').textContent = 'Готово к подключению';
      body.innerHTML = `<p class="muted">Claude сможет обращаться к вашему помощнику и получать ответы. Это подключение само не меняет файлы или оформление продукта.</p>${copyBlock('Адрес подключения для Claude', mcp)}`;
      if (selected === 'claude') body.innerHTML += `<ol class="channel-checklist"><li>В Claude откройте настройки → Connectors → Add custom connector.</li><li>Вставьте URL MCP-сервера выше.</li><li>В Request headers добавьте <code>Authorization</code> со значением <code>Bearer YOUR_KEME_API_KEY</code>, заменив шаблон своим ключом.</li><li>Подключите инструмент в чате и попросите Claude обратиться к агенту Keme AI.</li></ol><a class="link" href="https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp" target="_blank" rel="noopener noreferrer">Настройки подключения Claude ↗</a>`;
      else body.innerHTML += `${copyBlock('Команда для терминала Claude Code', `claude mcp add --transport http --scope user keme-${integration.agent_slug} ${mcp} --header "Authorization: Bearer YOUR_KEME_API_KEY"`)}<p class="muted">Замените YOUR_KEME_API_KEY своим ключом и выполните команду. В Claude Code откройте /mcp и проверьте соединение. Команда добавляет сервер в ваш профиль, а не в файлы проекта.</p>`;
      body.innerHTML += `<p class="muted">${key ? 'Ключ только что создан — скопируйте его из параметров подключения выше.' : 'Используйте сохранённый при создании ключ. Если он потерян, создайте новое подключение.'} Не добавляйте секретный ключ в адрес сервера или открытый репозиторий.</p>`;
    } else {
      panel.querySelector('.pill').textContent = 'Готовый пример';
      body.innerHTML = `<p class="muted">Подключите помощника к своему серверу за три шага. Пример использует встроенные средства языка, без дополнительных библиотек.</p><ol class="channel-checklist"><li><strong>Добавьте настройки на сервер.</strong> В разделе Environment вашего хостинга создайте три переменные ниже. Вместо YOUR_KEME_API_KEY вставьте свой секретный ключ из параметров подключения.</li><li><strong>Выберите язык и скачайте готовый файл.</strong> Добавьте его на сервер своего приложения.</li><li><strong>Запустите проверку.</strong> Команда ниже выведет ответ помощника. Для работы с вашим продуктом передавайте в коде вопрос пользователя.</li></ol>${copyBlock('Переменные окружения сервера', serverEnvironment(base,integration.agent_slug))}<label>Язык вашего сервера<select data-server-language><option value="python">Python</option><option value="node">Node.js</option></select></label><pre class="work-code" data-server-code></pre><div class="work-row"><button class="btn btn--secondary" type="button" data-copy-server>Копировать код</button><button class="btn btn--primary" type="button" data-download-server>Скачать готовый файл</button></div><p class="muted" data-server-command></p><p class="muted">Секретный ключ хранится только на сервере. В браузере посетителя используйте вариант «Чат на сайте».</p>`;
      updateServerExample();
    }
  }

  function updateServerExample() {
    const language = panel.querySelector('[data-server-language]')?.value || 'python';
    panel.querySelector('[data-server-code]').textContent = serverExample(language,integration.agent_slug);
    panel.querySelector('[data-server-command]').textContent = language === 'python' ? 'Запустить на сервере: python keme-agent.py' : 'Запустить на сервере: node keme-agent.mjs';
  }

  function showResult(config) {
    previewCleanup?.();
    const result = panel.querySelector('.channel-result');
    if (config.kind === 'website') {
      const source = new URL('/api/channels/widget-loader.js', config.widget_url).href;
      const snippet = `<script src="${source}" data-keme-widget="${config.widget_url}" data-keme-accent="${config.accent || '#1656d8'}" defer></script>`;
      result.innerHTML = `<h3>Виджет подготовлен</h3><p>Вставьте этот код перед закрывающим тегом &lt;/body&gt; на своём сайте. Затем откройте сайт и задайте вопрос помощнику. Если у сайта настроена CSP, разрешите загрузку скрипта и iframe с ${escape(new URL(source).origin)}.</p>${copyBlock('Код виджета — без секретного API key', snippet)}<button class="btn btn--secondary" type="button" data-widget-preview>Предпросмотр</button><p class="channel-preview-status" role="status"></p><iframe title="Предпросмотр помощника" class="channel-widget-preview" src="${escape(config.widget_url)}" sandbox="allow-scripts allow-same-origin allow-forms" loading="lazy" hidden></iframe>`;
    } else if (config.kind === 'telegram') {
      result.innerHTML = `<h3>Telegram подключён</h3><p>Откройте <a class="link" href="https://t.me/${escape(config.bot_username)}" target="_blank" rel="noopener noreferrer">@${escape(config.bot_username)}</a>, нажмите Start и отправьте свой вопрос. Ответит настроенный агент.</p>`;
    } else {
      result.innerHTML = `<h3>Номер проверен. Завершите настройку в Meta</h3><p>В настройках Webhooks приложения Meta укажите Callback URL и Verify token ниже, затем подпишитесь на поле messages. После этого отправьте сообщение на бизнес-номер.</p>${copyBlock('Callback URL', config.webhook_url)}${config.verify_token ? copyBlock('Verify token — скопируйте сейчас', config.verify_token) : '<p>Verify token показывается после сохранения настроек. Если он потерян, сохраните настройки заново и обновите webhook в Meta.</p>'}`;
    }
    result.innerHTML += `<button type="button" class="btn btn--secondary" data-disable-channel="${config.kind}">Отключить канал</button>`;
  }

  host.addEventListener('change', event => {
    if (event.target.hasAttribute('data-server-language')) { updateServerExample(); return; }
    if (event.target.name !== 'connection_target') return;
    selected = event.target.value;
    render();
  });
  panel.addEventListener('input', event => {
    const form = event.target.closest('[data-channel-form]');
    if (form) form.dataset.edited = 'true';
  });
  panel.addEventListener('submit', async event => {
    const form = event.target;
    if (!form.matches('[data-channel-form], [data-channel-probe]')) return;
    event.preventDefault(); event.stopPropagation();
    if (busy || !integration) return;
    busy = true;
    host.querySelectorAll('[name=connection_target]').forEach(input => {input.disabled = true;});
    const status = panel.querySelector('.channel-status');
    const button = form.querySelector('button[type=submit]');
    const isProbe = form.hasAttribute('data-channel-probe');
    const answer = panel.querySelector('.channel-probe-answer');
    const previousLabel = button.textContent;
    button.disabled = true;
    if (isProbe) {
      button.textContent = 'Помощник отвечает…';
      answer.classList.remove('error');
      answer.textContent = 'Готовим ответ. Если сервис запускается впервые, это может занять немного времени…';
      answer.setAttribute('aria-busy','true');
    } else status.textContent = 'Проверяем настройки…';
    const current = integration.id;
    try {
      const fields = new FormData(form);
      if (isProbe) {
        const message = String(fields.get('message') || '').trim();
        if (!message) throw new Error('Напишите вопрос помощнику.');
        const reply = await request(`/integrations/${current}/probe`, {method:'POST',body:{message}});
        if (integration?.id !== current || !answer.isConnected) return;
        const text = reply.choices?.[0]?.message?.content;
        if (!text) throw new Error('Помощник вернул пустой ответ. Попробуйте задать вопрос иначе.');
        const label = reply.keme?.warnings?.includes('static_vacancy_example') ? 'Готовый пример вакансии' : 'Демонстрационный ответ';
        const showLabel = reply.keme?.mode === 'mock' && !reply.keme?.warnings?.includes('static_agent_example');
        answer.textContent = `${showLabel ? `${label}\n\n` : ''}${text}${reply.keme?.audit_saved === false ? '\n\nОтвет получен, но запись истории пока не подтверждена.' : ''}`;
      } else {
        const body = {kind:selected, publish_to_visitors:fields.get('publish') === 'on'};
        if (selected === 'website') Object.assign(body,{origins:[fields.get('origin')], title:fields.get('title'), accent:fields.get('accent')});
        if (selected === 'telegram') Object.assign(body,{telegram_token:fields.get('telegram_token'), replace_webhook:fields.get('replace_webhook') === 'on'});
        if (selected === 'whatsapp') Object.assign(body,{phone_number_id:fields.get('phone_number_id'), whatsapp_token:fields.get('whatsapp_token'), app_secret:fields.get('app_secret')});
        const configured = await request(`/integrations/${current}/channels`, {method:'POST',body});
        if (integration?.id !== current) return;
        generation++;
        form.querySelectorAll('input[type=password]').forEach(input => {input.value = '';});
        channelConfigs = [...channelConfigs.filter(item => item.kind !== selected), configured];
        panel.querySelector('.pill').textContent = 'Настройки сохранены';
        showResult(configured);
        status.textContent = selected === 'whatsapp' ? 'Данные проверены. Остался шаг в Meta.' : 'Настройка сохранена.';
      }
    } catch (error) { const output = isProbe ? answer : status; output.textContent = error.message; if (isProbe) output.classList.add('error'); }
    finally { busy = false; button.disabled = false; button.textContent = previousLabel; answer?.removeAttribute('aria-busy'); host.querySelectorAll('[name=connection_target]').forEach(input => {input.disabled = false;}); }
  });
  panel.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-example')) {
      panel.querySelector('[data-channel-probe] [name=message]').value = agentExamples(integration.agent_slug)[Number(button.dataset.example)];
    }
    if (button.hasAttribute('data-copy-server')) {
      try { await navigator.clipboard.writeText(panel.querySelector('[data-server-code]').textContent); button.textContent = 'Скопировано'; }
      catch { tell('Не удалось скопировать. Скачайте готовый файл.',true); }
    }
    if (button.hasAttribute('data-download-server')) {
      const language = panel.querySelector('[data-server-language]').value;
      const url = URL.createObjectURL(new Blob([serverExample(language,integration.agent_slug)],{type:'text/plain;charset=utf-8'}));
      const link = document.createElement('a'); link.href = url; link.download = language === 'python' ? 'keme-agent.py' : 'keme-agent.mjs'; link.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
    if (button.hasAttribute('data-channel-copy')) {
      const field = button.previousElementSibling?.querySelector('textarea');
      if (!field) return;
      try { await navigator.clipboard.writeText(field.value); button.textContent = 'Скопировано'; }
      catch { field.focus(); field.select(); }
    }
    if (button.hasAttribute('data-widget-preview')) {
      const frame = panel.querySelector('iframe');
      const output = panel.querySelector('.channel-preview-status');
      previewCleanup?.();
      if (!frame.hidden) { frame.hidden = true; output.textContent=''; button.textContent='Предпросмотр'; return; }
      const origin = new URL(frame.src).origin;
      let timer;
      const receive = event => {
        if (event.source !== frame.contentWindow || event.origin !== origin || event.data?.type !== 'keme-widget-ready') return;
        frame.style.visibility='visible'; output.textContent=''; previewCleanup?.();
      };
      previewCleanup = () => { clearTimeout(timer); window.removeEventListener('message',receive); previewCleanup=undefined; };
      window.addEventListener('message',receive);
      frame.style.visibility='hidden'; frame.hidden=false;
      output.textContent='Готовим помощника… Первый запуск может занять около минуты.';
      button.textContent='Скрыть предпросмотр';
      frame.contentWindow?.postMessage({type:'keme-widget-hello'},origin);
      timer=setTimeout(()=>{ frame.hidden=true;output.textContent='Помощник пока недоступен. Попробуйте ещё раз.';button.textContent='Повторить предпросмотр';previewCleanup?.(); },120000);
    }
    if (button.dataset.disableChannel && !busy) {
      busy = true; button.disabled = true;
      try {
        await request(`/integrations/${integration.id}/channels/${button.dataset.disableChannel}`, {method:'DELETE'});
        generation++;
        channelConfigs = channelConfigs.filter(item => item.kind !== button.dataset.disableChannel);
        render(); tell('Канал отключён.');
      } catch (error) { panel.querySelector('.channel-status').textContent = error.message; button.disabled = false; }
      finally {busy = false;}
    }
  });
  return async (row, issuedKey) => {
    const version = ++generation;
    const same = Boolean(row && integration?.id === row.id);
    integration = row; key = issuedKey || (same ? key : undefined);
    if (!same) { channelConfigs = []; render(); }
    if (!row) return;
    try {
      const data = await request(`/integrations/${row.id}/channels`);
      if (version !== generation || !panel.isConnected) return;
      channelConfigs = data.channels;
      const config = channelConfigs.find(item => item.kind === selected && item.enabled);
      if (config) {
        showResult(config); panel.querySelector('.pill').textContent = 'Настройки сохранены';
        const form = panel.querySelector('[data-channel-form]');
        if (form && !form.dataset.edited) {
          if (selected === 'website') {
            form.elements.origin.value = config.origins[0] || '';
            form.elements.title.value = config.title;
            form.elements.accent.value = config.accent || '#1656d8';
          }
          if (selected === 'whatsapp') form.elements.phone_number_id.value = config.phone_number_id;
        }
      }
    } catch (error) {
      if (version === generation && panel.isConnected) panel.querySelector('.channel-status').textContent = error.message;
    }
  };
}
