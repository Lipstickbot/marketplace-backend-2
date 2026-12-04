const form = document.querySelector('form');
const messages = document.querySelector('#messages');
const status = document.querySelector('#status');
const history = [];
function add(role, text) {
  const item = document.createElement('p');
  item.className = 'message ' + role;
  item.textContent = text;
  messages.append(item);
  messages.scrollTop = messages.scrollHeight;
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  const text = form.elements.message.value.trim();
  if (!text || form.querySelector('button').disabled) return;
  form.querySelector('button').disabled = true;
  status.textContent = 'Помощник готовит ответ…';
  add('user', text);
  try {
    const response = await fetch(location.pathname + '/message', {method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({messages:[...history.slice(-10),{role:'user',content:text}]}), signal:AbortSignal.timeout(200000)});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || 'Ответ пока недоступен. Попробуйте позже.');
    const answer = data.choices[0].message.content;
    add('assistant', answer);
    history.push({role:'user',content:text},{role:'assistant',content:answer.slice(0,4000)});
    form.reset();
    status.textContent = data.keme?.mode === 'mock' ? 'Демонстрационный ответ' : '';
  } catch (error) { status.textContent = error.name === 'TimeoutError' ? 'Ответ занял слишком много времени. Попробуйте позже.' : error.message; }
  finally { form.querySelector('button').disabled = false; form.elements.message.focus(); }
});
