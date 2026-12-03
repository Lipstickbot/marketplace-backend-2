import { request, session } from "./api.js";

const levels = ["free", "plus", "pro"];

export function currentPlan() {
  const profile = session()?.profile;
  if (!profile?.subscription_expires_at || Date.parse(profile.subscription_expires_at) <= Date.now()) return "free";
  return levels.includes(profile.subscription_plan) ? profile.subscription_plan : "free";
}

export function requiredPlan(agent) {
  if (["marketing", "support", "hr"].includes(agent.slug) && agent.engine_slug === agent.slug) return "free";
  if (["business-analytics", "keme-business-analytics"].includes(agent.slug) && agent.engine_slug === agent.slug) return "plus";
  return "pro";
}

export function canUseAgent(agent) {
  return levels.indexOf(currentPlan()) >= levels.indexOf(requiredPlan(agent));
}

export function apiKeyDays() {
  return { free: 30, plus: 90, pro: 365 }[currentPlan()];
}

let dialog;
export async function openPlanPicker() {
  if (dialog?.open) return;
  dialog = document.createElement("dialog");
  dialog.className = "subscription-dialog";
  dialog.setAttribute("aria-labelledby", "subscription-title");
  dialog.setAttribute("aria-describedby", "subscription-description");
  dialog.innerHTML = `<header class="subscription-heading">
      <div><p class="subscription-brand">Keme AI</p><h2 id="subscription-title">Выберите свой тариф</h2>
        <p id="subscription-description">От демо-агентов до аналитики и полного каталога.</p></div>
    </header>
    <div class="subscription-switcher" role="group" aria-label="Тариф"></div>
    <div class="subscription-content" aria-busy="true"></div>
    <footer class="subscription-footer" hidden><p>Оплата Plus и Pro пока недоступна. Подключаем приём платежей.</p></footer>
    <p class="subscription-message" role="status">Загружаем тарифы…</p>`;
  const host = dialog;
  host.dataset.mobilePlan = currentPlan();
  document.body.append(host);
  host.addEventListener("close", () => host.remove(), { once: true });
  host.addEventListener("click", (event) => {
    if (event.target !== host) return;
    const bounds = host.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) host.close();
  });
  host.showModal();
  const content = host.querySelector(".subscription-content");
  const switcher = host.querySelector(".subscription-switcher");
  switcher.addEventListener("click", (event) => {
    const button = event.target.closest("[data-preview-plan]");
    if (!button) return;
    host.dataset.mobilePlan = button.dataset.previewPlan;
    switcher.querySelectorAll("button").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
  });
  const message = host.querySelector(".subscription-message");
  try {
    const data = await request("/subscriptions/plans", { auth: false });
    if (!host.isConnected) return;
    const details = {
      free: {
        intro: "Познакомьтесь с агентами и попробуйте их в работе.",
        includes: "Для первых задач",
        features: [
          ["3 демо-агента", "Marketing, Support и HR"],
          ["Три языка общения", "Русский, қазақша и English"],
          ["Настройка под вашу задачу", "Собственные инструкции агенту"],
          ["Подключение к приложению", "Отдельный API-ключ для каждой задачи"],
          ["Управление доступом", "Отзыв ключа в один клик"],
        ],
      },
      plus: {
        intro: "Агенты и аналитика для повседневной работы бизнеса.",
        includes: "Все возможности Free, а также",
        features: [
          ["Бизнес-аналитик", "Работа с показателями вашей компании"],
          ["Анализ CSV и TSV", "Загрузка таблиц прямо в кабинете"],
          ["Финансовые показатели", "Выручка, прибыль, маржа и ROAS"],
          ["Сравнение данных", "Периоды, регионы, каналы и товары"],
          ["Отчёт на вашем языке", "На русском, казахском или английском"],
        ],
      },
      pro: {
        intro: "Полный доступ к агентам для более сложных задач.",
        includes: "Все возможности Plus, а также",
        features: [
          ["Все опубликованные агенты", "Полный доступ к работающему каталогу"],
          ["Агент ARCHITECT", "Помощь с бизнес- и системным анализом"],
          ["Проработка требований", "Формулировки и критерии приёмки"],
          ["Контекст вашего диалога", "История сообщений в API-запросах"],
          ["Подключения под разные задачи", "Собственные инструкции для каждого"],
        ],
      },
    };
    content.innerHTML = data.plans.map((plan) => {
      const info = details[plan.id];
      const active = session() && currentPlan() === plan.id;
      return `<article class="subscription-plan subscription-plan--${plan.id}">
        <div class="subscription-plan-heading"><h3>${plan.name}</h3>${active ? '<span class="subscription-current">Ваш тариф</span>' : ""}</div>
        <p class="subscription-intro">${info.intro}</p>
        <div class="subscription-price"><span class="subscription-amount">${new Intl.NumberFormat("ru", { maximumFractionDigits: 0 }).format(plan.price_minor / 100)}</span><span class="subscription-currency">₸<span>/ месяц</span></span></div>
        <p class="subscription-billing">${plan.id === "free" ? "Бесплатно" : "Стоимость месячной подписки"}</p>
        <button type="button" class="subscription-choose" data-plan="${plan.id}" ${active && plan.id !== "free" ? "disabled" : ""}>
          ${active && plan.id !== "free" ? "Ваш текущий тариф" : plan.id === "free" ? "Продолжить бесплатно" : "Выбрать " + plan.name}
        </button>
        <div class="subscription-includes"><p>${info.includes}</p>
          <ul class="subscription-features" id="subscription-features-${plan.id}">${info.features.map(([title, description]) =>
            `<li><div><strong>${title}</strong><span>${description}</span></div></li>`).join("")}</ul>
        </div>
        <div class="subscription-key-limit"><span>Срок API-ключа</span><strong>до ${plan.api_key_days} дней</strong></div>
        <button type="button" class="subscription-expand" aria-expanded="false" aria-controls="subscription-features-${plan.id}">Все возможности</button>
      </article>`;
    }).join("");
    switcher.innerHTML = data.plans.map((plan) => `<button type="button" data-preview-plan="${plan.id}" aria-pressed="${host.dataset.mobilePlan === plan.id}">${plan.name}</button>`).join("");
    host.querySelector(".subscription-footer").hidden = data.plans.every((plan) => plan.checkout_available);
    message.textContent = "";
    content.addEventListener("click", async (event) => {
      const expand = event.target.closest(".subscription-expand");
      if (expand) {
        const expanded = expand.getAttribute("aria-expanded") !== "true";
        expand.setAttribute("aria-expanded", String(expanded));
        expand.closest(".subscription-plan").dataset.expanded = String(expanded);
        expand.textContent = expanded ? "Свернуть возможности" : "Все возможности";
        return;
      }
      const button = event.target.closest("[data-plan]");
      if (!button) return;
      if (button.dataset.plan === "free") {
        host.close();
        return;
      }
      if (!session()) {
        try { sessionStorage.setItem("keme-open-plans", "1"); } catch {}
        location.assign("/account/?plans=1");
        return;
      }
      button.disabled = true;
      message.textContent = "Проверяем доступность оплаты…";
      try {
        await request("/subscriptions/checkout/" + button.dataset.plan, { method: "POST" });
      } catch (error) {
        message.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    });
  } catch (error) {
    message.textContent = error.message;
  } finally {
    content.setAttribute("aria-busy", "false");
  }
}
