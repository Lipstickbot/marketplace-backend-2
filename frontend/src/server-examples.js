import { agentExamples } from './agent-examples.js';

export function serverEnvironment(base, slug) {
  return `KEME_API_KEY=YOUR_KEME_API_KEY\nKEME_BASE_URL=${base}\nKEME_MODEL=keme/${slug}`;
}

export function serverExample(language, slug = 'marketing') {
  const prompt = JSON.stringify(agentExamples(slug)[0]);
  if (language === 'python') return `import json
import os
import sys
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

key = os.environ.get("KEME_API_KEY", "")
base = os.environ.get("KEME_BASE_URL", "").rstrip("/")
model = os.environ.get("KEME_MODEL", "")
if not key or not base.startswith("https://") or not model:
    sys.exit("Добавьте KEME_API_KEY, KEME_BASE_URL и KEME_MODEL в переменные окружения сервера.")

payload = {"model": model, "messages": [{"role": "user", "content": ${prompt}}], "stream": False}
request = Request(base + "/chat/completions", data=json.dumps(payload).encode("utf-8"),
    headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"})
try:
    with urlopen(request, timeout=220) as response:
        data = json.load(response)
    print(data["choices"][0]["message"]["content"])
except HTTPError as error:
    print("Сервер вернул ошибку:", error.code)
    sys.exit(1)
except URLError:
    sys.exit("Не удалось связаться с Keme AI. Проверьте адрес API и соединение.")
`;
  return `const { KEME_API_KEY: key, KEME_BASE_URL: base, KEME_MODEL: model } = process.env;
if (!key || !base?.startsWith('https://') || !model) {
  throw new Error('Добавьте KEME_API_KEY, KEME_BASE_URL и KEME_MODEL в переменные окружения сервера.');
}

const response = await fetch(base.replace(/\\/$/, '') + '/chat/completions', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
  body: JSON.stringify({ model, messages: [{ role: 'user', content: ${prompt} }], stream: false }),
  signal: AbortSignal.timeout(220000),
});
if (!response.ok) throw new Error('Сервер вернул ошибку: ' + response.status);
const data = await response.json();
console.log(data.choices[0].message.content);
`;
}
