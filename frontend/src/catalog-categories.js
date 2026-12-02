import { LANGS } from "./i18n.js";

const names = {
  operations: ["Операции", "Операциялар", "Operations"],
  hr: ["HR и найм", "HR және жалдау", "HR & hiring"],
  analytics: ["Аналитика", "Аналитика", "Analytics"],
  documents: ["Документы", "Құжаттар", "Documents"],
  customer_support: ["Поддержка", "Қолдау", "Support"],
  marketing: ["Маркетинг", "Маркетинг", "Marketing"],
  finance: ["Финансы", "Қаржы", "Finance"],
  sales: ["Продажи", "Сатылым", "Sales"],
  productivity: ["Продуктивность", "Өнімділік", "Productivity"],
};

export const categories = Object.keys(names);

export function categoryLabel(key, lang) {
  const labels = Object.hasOwn(names, key) ? names[key] : undefined;
  return labels?.[LANGS.indexOf(lang)] ?? labels?.[0] ?? key;
}
