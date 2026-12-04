const guides = {
  website: [
    ['Создайте подключение', 'Опишите задачу агента, затем укажите адрес сайта, имя и цвет чата. Нажмите «Создать виджет».'],
    ['Вставьте код на сайт', 'Скопируйте код виджета и вставьте его перед <code>&lt;/body&gt;</code> или в блок пользовательского HTML.'],
    ['Проверьте чат', 'Откройте предпросмотр в кабинете, затем отправьте тестовый вопрос на своём сайте.'],
  ],
  telegram: [
    ['Создайте бота', 'Откройте <a class="link" href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">@BotFather</a>, отправьте <code>/newbot</code> и скопируйте токен.'],
    ['Подключите бота', 'Создайте подключение в Keme AI, вставьте токен в поле «Токен бота» и нажмите «Подключить Telegram».'],
    ['Проверьте ответ', 'Откройте бота по ссылке из кабинета, нажмите Start и отправьте вопрос в личном чате.'],
  ],
  whatsapp: [
    ['Подготовьте бизнес-номер', 'В <a class="link" href="https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/" target="_blank" rel="noopener noreferrer">Meta WhatsApp Cloud API</a> найдите Phone Number ID, Access Token и App Secret.'],
    ['Сохраните данные в Keme AI', 'Вставьте три значения и нажмите «Проверить номер и сохранить». Скопируйте Callback URL и Verify token.'],
    ['Завершите настройку в Meta', 'Добавьте эти значения в Webhooks, подпишитесь на <code>messages</code> и отправьте тестовое сообщение на бизнес-номер.'],
  ],
  claude: [
    ['Скопируйте адрес и ключ', 'После создания подключения возьмите адрес для Claude и секретный ключ Keme AI.'],
    ['Добавьте коннектор', 'Откройте <a class="link" href="https://claude.ai/customize/connectors" target="_blank" rel="noopener noreferrer">Connectors</a> в Claude и выберите Add custom connector. Вставьте адрес.'],
    ['Настройте доступ и проверьте', 'В Authentication выберите No sign in. В Request headers добавьте <code>Authorization</code> со значением <code>Bearer ВАШ_КЛЮЧ</code>. Включите коннектор в чате и попросите Claude обратиться к агенту.'],
  ],
  'claude-code': [
    ['Создайте подключение', 'Сохраните секретный ключ Keme AI и скопируйте команду из блока Claude Code.'],
    ['Выполните команду', 'Замените <code>YOUR_KEME_API_KEY</code> своим ключом и выполните команду в терминале.'],
    ['Проверьте в Claude Code', 'Откройте <code>/mcp</code>, найдите подключение Keme AI и попросите Claude обратиться к агенту.'],
  ],
  api: [
    ['Добавьте настройки на сервер', 'Скопируйте три переменные окружения из блока «Мой сервер». В <code>KEME_API_KEY</code> вставьте свой секретный ключ.'],
    ['Скачайте пример', 'Выберите Python или Node.js и скачайте готовый файл на свой сервер.'],
    ['Запустите проверку', 'Выполните команду рядом с файлом. После тестового ответа можно передавать в этот код вопросы из своего приложения.'],
  ],
};

export function connectionGuideSteps(target) {
  return guides[target].map(([title, detail]) => `<li><strong>${title}</strong><p>${detail}</p></li>`).join('');
}
