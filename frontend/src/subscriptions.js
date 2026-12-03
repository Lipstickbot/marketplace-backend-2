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
  dialog.innerHTML = `<div class="subscription-heading"><h2>Выберите подписку</h2><button type="button" class="btn btn--secondary" data-close-plans aria-label="Закрыть">×</button></div>
    <div class="subscription-content" aria-busy="true"></div><p class="subscription-message" role="status">Загружаем тарифы…</p>`;
  const host = dialog;
  document.body.append(host);
  host.addEventListener("close", () => host.remove(), { once: true });
  host.addEventListener("click", (event) => {
    if (event.target === host || event.target.closest("[data-close-plans]")) host.close();
  });
  host.showModal();
  const content = host.querySelector(".subscription-content");
  const message = host.querySelector(".subscription-message");
  try {
    const data = await request("/subscriptions/plans", { auth: false });
    if (!host.isConnected) return;
    const descriptions = {
      free: "Marketing, Support и HR",
      plus: "Всё из Free и Бизнес-аналитик",
      pro: "Все опубликованные агенты, включая ARCHITECT",
    };
    content.innerHTML = data.plans.map((plan) => `<article class="subscription-plan">
      <h3>${plan.name}</h3><p class="subscription-price">${plan.price_minor
        ? new Intl.NumberFormat("ru", { maximumFractionDigits: 0 }).format(plan.price_minor / 100) + " ₸<span>/месяц</span>"
        : "Бесплатно"}</p><p>${descriptions[plan.id]}</p>
      <p>API-ключи до ${plan.api_key_days} дней</p>
      <button type="button" class="btn ${plan.id === "plus" ? "btn--primary" : "btn--secondary"}" data-plan="${plan.id}">${plan.id === "free" ? "Продолжить бесплатно" : "Выбрать " + plan.name}</button>
      ${plan.id === "free" ? "" : '<p class="subscription-note">Приём оплаты подключается</p>'}
    </article>`).join("");
    message.textContent = "";
    content.addEventListener("click", async (event) => {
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
