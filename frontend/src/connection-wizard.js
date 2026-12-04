import { request } from './api.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const targets = [
  ['website','Сайт','Чат-виджет для посетителей'],
  ['telegram','Telegram','Бот для общения с клиентами'],
  ['whatsapp','WhatsApp','Бизнес-номер через Meta'],
  ['claude','Claude','Инструмент в чате Claude'],
  ['claude-code','Claude Code','Инструмент для работы с кодом'],
  ['api','Приложение','Подключение по API'],
];

export function targetPicker() {
  return `<fieldset class="connection-targets"><legend>1. Куда подключить агента?</legend><div class="connection-target-grid">${targets.map(([id,name,description], index) => `<label class="connection-target"><input type="radio" name="connection_target" value="${id}" ${index === 0 ? 'checked' : ''}><span><strong>${name}</strong><small>${description}</small></span></label>`).join('')}</div></fieldset>`;
}

const consent = '<label class="channel-consent"><input name="publish" type="checkbox" required><span>Разрешаю агенту отвечать посетителям этого канала по выбранным инструкциям и документам. Использую только данные, которые можно показывать клиентам.</span></label>';
const copyBlock = (label, value) => `<label class="channel-copy-label">${label}<textarea class="channel-copy-value" readonly rows="3">${escape(value)}</textarea></label><button type="button" class="btn btn--secondary" data-channel-copy>Копировать</button>`;

export function setupConnectionWizard(host, agent, tell, integrationBase) {
  const panel = host.querySelector('#connection-setup');
  let selected = 'website', integration, key, generation = 0, busy = false;
  let channelConfigs = [];

  function render() {
    if (!integration) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    const target = targets.find(([id]) => id === selected);
    const config = channelConfigs.find(item => item.kind === selected && item.enabled);
    const base = integrationBase(integration.agent_slug);
    const mcp = base.replace(/\/v1$/, '/mcp');
    panel.innerHTML = `<div class="channel-heading"><div><span class="channel-eyebrow">3. Подключение к продукту</span><h2>${target[1]}</h2></div><span class="pill">${config ? 'Настройки сохранены' : 'Нужна настройка'}</span></div><div class="channel-body"></div><p class="channel-status" role="status"></p><div class="channel-result"></div>
      <details class="channel-probe"><summary>Проверить ответ агента</summary><form class="work-form" data-channel-probe><label>Тестовый вопрос<textarea name="message" maxlength="4000" required>Здравствуйте! Чем вы можете помочь?</textarea></label><button class="btn btn--secondary" type="submit">Получить ответ</button></form><p class="channel-probe-answer" role="status"></p></details>`;
    const body = panel.querySelector('.channel-body');
    if (selected === 'website') {
      body.innerHTML = `<p class="muted">Плавающий чат в отдельном окне. Его стили изолированы от сайта; оформление страницы остаётся вашим.</p><form class="work-form" data-channel-form><label>Адрес сайта<input type="url" name="origin" placeholder="https://example.kz" value="${escape(config?.origins?.[0] || '')}" required></label><label>Название помощника<input name="title" maxlength="60" value="${escape(config?.title || agent.name)}" required></label><label>Цвет под ваш сайт<input type="color" name="accent" value="${escape(config?.accent || '#1656d8')}"></label>${consent}<button class="btn btn--primary" type="submit">${config ? 'Обновить виджет' : 'Создать виджет'}</button></form>`;
      if (config) showResult(config);
    } else if (selected === 'telegram') {
      body.innerHTML = `<p class="muted">Создайте своего бота через <a class="link" href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">@BotFather</a> и вставьте его токен. Keme AI настроит приём сообщений и ответы агента в личных чатах.</p><form class="work-form" data-channel-form><label>Токен бота<input type="password" name="telegram_token" autocomplete="new-password" placeholder="Токен от BotFather" required></label><label class="channel-consent"><input name="replace_webhook" type="checkbox"><span>Заменить существующее подключение бота, если он уже работает с другим сервисом.</span></label>${consent}<button class="btn btn--primary" type="submit">Подключить Telegram</button></form>`;
      if (config) showResult(config);
    } else if (selected === 'whatsapp') {
      body.innerHTML = `<p class="muted">Подключите свой бизнес-номер из <a class="link" href="https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/" target="_blank" rel="noopener noreferrer">Meta WhatsApp Cloud API</a>. Завершение настройки webhook выполняется в Meta. Доступ для универсальных ИИ-ассистентов ограничен <a class="link" href="https://www.whatsapp.com/legal/business-solution-terms/" target="_blank" rel="noopener noreferrer">правилами WhatsApp</a>.</p><form class="work-form" data-channel-form><label>Phone Number ID<input name="phone_number_id" inputmode="numeric" pattern="[0-9]{5,30}" value="${escape(config?.phone_number_id || '')}" required></label><label>Access Token<input type="password" name="whatsapp_token" autocomplete="new-password" required></label><label>App Secret<input type="password" name="app_secret" autocomplete="new-password" required></label>${consent}<button class="btn btn--primary" type="submit">Проверить номер и сохранить</button></form>`;
      if (config) showResult(config);
    } else if (selected === 'claude' || selected === 'claude-code') {
      panel.querySelector('.pill').textContent = 'MCP доступен';
      body.innerHTML = `<p class="muted">Агент добавляется как инструмент <strong>ask_agent</strong>. Он отвечает на переданный запрос и сам не меняет файлы или интерфейс продукта.</p>${copyBlock('URL MCP-сервера', mcp)}`;
      if (selected === 'claude') body.innerHTML += `<ol class="channel-checklist"><li>В Claude откройте настройки → Connectors → Add custom connector.</li><li>Вставьте URL MCP-сервера выше.</li><li>В Request headers добавьте <code>Authorization</code> со значением <code>Bearer YOUR_KEME_API_KEY</code>, заменив шаблон своим ключом.</li><li>Подключите инструмент в чате и попросите Claude обратиться к агенту Keme AI.</li></ol><a class="link" href="https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp" target="_blank" rel="noopener noreferrer">Настройки подключения Claude ↗</a>`;
      else body.innerHTML += `${copyBlock('Команда для терминала Claude Code', `claude mcp add --transport http --scope user keme-${integration.agent_slug} ${mcp} --header "Authorization: Bearer YOUR_KEME_API_KEY"`)}<p class="muted">Замените YOUR_KEME_API_KEY своим ключом и выполните команду. В Claude Code откройте /mcp и проверьте соединение. Команда добавляет сервер в ваш профиль, а не в файлы проекта.</p>`;
      body.innerHTML += `<p class="muted">${key ? 'Ключ только что создан — скопируйте его из параметров подключения выше.' : 'Используйте сохранённый при создании ключ. Если он потерян, создайте новое подключение.'} Не добавляйте секретный ключ в адрес сервера или открытый репозиторий.</p>`;
    } else {
      panel.querySelector('.pill').textContent = 'API доступен';
      body.innerHTML = `<p class="muted">Укажите параметры подключения выше в своём приложении: Base URL, Model и API key. Для OpenAI-compatible клиента выключите streaming. Текст ответа находится в <code>choices[0].message.content</code>.</p><p class="muted">Ключ хранится на сервере вашего приложения. Пример cURL доступен в параметрах подключения.</p>`;
    }
  }

  function showResult(config) {
    const result = panel.querySelector('.channel-result');
    if (config.kind === 'website') {
      const source = new URL('/api/channels/widget-loader.js', config.widget_url).href;
      const snippet = `<script src="${source}" data-keme-widget="${config.widget_url}" data-keme-accent="${config.accent || '#1656d8'}" defer></script>`;
      result.innerHTML = `<h3>Виджет подготовлен</h3><p>Вставьте этот код перед закрывающим тегом &lt;/body&gt; на своём сайте. Затем откройте сайт и задайте вопрос помощнику. Если у сайта настроена CSP, разрешите загрузку скрипта и iframe с ${escape(new URL(source).origin)}.</p>${copyBlock('Код виджета — без секретного API key', snippet)}<button class="btn btn--secondary" type="button" data-widget-preview>Предпросмотр</button><iframe title="Предпросмотр помощника" class="channel-widget-preview" src="${escape(config.widget_url)}" sandbox="allow-scripts allow-same-origin allow-forms" loading="lazy" hidden></iframe>`;
    } else if (config.kind === 'telegram') {
      result.innerHTML = `<h3>Telegram подключён</h3><p>Откройте <a class="link" href="https://t.me/${escape(config.bot_username)}" target="_blank" rel="noopener noreferrer">@${escape(config.bot_username)}</a>, нажмите Start и отправьте свой вопрос. Ответит настроенный агент.</p>`;
    } else {
      result.innerHTML = `<h3>Номер проверен. Завершите настройку в Meta</h3><p>В настройках Webhooks приложения Meta укажите Callback URL и Verify token ниже, затем подпишитесь на поле messages. После этого отправьте сообщение на бизнес-номер.</p>${copyBlock('Callback URL', config.webhook_url)}${config.verify_token ? copyBlock('Verify token — скопируйте сейчас', config.verify_token) : '<p>Verify token показывается после сохранения настроек. Если он потерян, сохраните настройки заново и обновите webhook в Meta.</p>'}`;
    }
    result.innerHTML += `<button type="button" class="btn btn--secondary" data-disable-channel="${config.kind}">Отключить канал</button>`;
  }

  host.addEventListener('change', event => {
    if (event.target.name !== 'connection_target') return;
    selected = event.target.value;
    render();
  });
  panel.addEventListener('submit', async event => {
    const form = event.target;
    if (!form.matches('[data-channel-form], [data-channel-probe]')) return;
    event.preventDefault(); event.stopPropagation();
    if (busy || !integration) return;
    busy = true;
    host.querySelectorAll('[name=connection_target]').forEach(input => {input.disabled = true;});
    const status = panel.querySelector('.channel-status');
    const button = form.querySelector('button');
    button.disabled = true;
    status.textContent = 'Проверяем настройки…';
    const current = integration.id;
    try {
      const fields = new FormData(form);
      if (form.hasAttribute('data-channel-probe')) {
        const reply = await request(`/integrations/${current}/probe`, {method:'POST',body:{message:fields.get('message')}});
        panel.querySelector('.channel-probe-answer').textContent = `${reply.keme.mode === 'mock' ? 'Демонстрационный ответ: ' : ''}${reply.choices[0].message.content}`;
        status.textContent = reply.keme.audit_saved ? 'Агент ответил. Проверка записана в журнал запусков.' : 'Агент ответил, но запись журнала пока не подтверждена.';
      } else {
        const body = {kind:selected, publish_to_visitors:fields.get('publish') === 'on'};
        if (selected === 'website') Object.assign(body,{origins:[fields.get('origin')], title:fields.get('title'), accent:fields.get('accent')});
        if (selected === 'telegram') Object.assign(body,{telegram_token:fields.get('telegram_token'), replace_webhook:fields.get('replace_webhook') === 'on'});
        if (selected === 'whatsapp') Object.assign(body,{phone_number_id:fields.get('phone_number_id'), whatsapp_token:fields.get('whatsapp_token'), app_secret:fields.get('app_secret')});
        const configured = await request(`/integrations/${current}/channels`, {method:'POST',body});
        if (integration?.id !== current) return;
        form.querySelectorAll('input[type=password]').forEach(input => {input.value = '';});
        channelConfigs = [...channelConfigs.filter(item => item.kind !== selected), configured];
        panel.querySelector('.pill').textContent = 'Настройки сохранены';
        showResult(configured);
        status.textContent = selected === 'whatsapp' ? 'Данные проверены. Остался шаг в Meta.' : 'Настройка сохранена.';
      }
    } catch (error) { status.textContent = error.message; }
    finally { busy = false; button.disabled = false; host.querySelectorAll('[name=connection_target]').forEach(input => {input.disabled = false;}); }
  });
  panel.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-channel-copy')) {
      const field = button.previousElementSibling?.querySelector('textarea');
      if (!field) return;
      try { await navigator.clipboard.writeText(field.value); button.textContent = 'Скопировано'; }
      catch { field.focus(); field.select(); }
    }
    if (button.hasAttribute('data-widget-preview')) {
      const frame = panel.querySelector('iframe');
      frame.hidden = !frame.hidden;
      button.textContent = frame.hidden ? 'Предпросмотр' : 'Скрыть предпросмотр';
    }
    if (button.dataset.disableChannel && !busy) {
      busy = true; button.disabled = true;
      try {
        await request(`/integrations/${integration.id}/channels/${button.dataset.disableChannel}`, {method:'DELETE'});
        channelConfigs = channelConfigs.filter(item => item.kind !== button.dataset.disableChannel);
        render(); tell('Канал отключён.');
      } catch (error) { panel.querySelector('.channel-status').textContent = error.message; button.disabled = false; }
      finally {busy = false;}
    }
  });
  return async (row, issuedKey) => {
    const version = ++generation;
    integration = row; key = issuedKey;
    channelConfigs = [];
    render();
    if (!row) return;
    try {
      const data = await request(`/integrations/${row.id}/channels`);
      if (version !== generation || !panel.isConnected) return;
      channelConfigs = data.channels;
      render();
    } catch (error) {
      if (version === generation && panel.isConnected) panel.querySelector('.channel-status').textContent = error.message;
    }
  };
}
