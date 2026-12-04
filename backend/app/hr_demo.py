"""Replace empty vacancy templates from the demo engine with a usable example."""

import re

from .engine_models import Execution
from .errors import APIError

_EMPTY_TEMPLATE = re.compile(r"\[(?:about the company|responsibility|requirement|salary, ₸|schedule|contact)\]", re.I)
_ACCOUNTANT_VACANCY = re.compile(r"\bваканси[юия]\s+(?:на\s+должность\s+)?бухгалтер[а]?\b", re.I)

_ACCOUNTANT_EXAMPLE = """Бухгалтер в небольшую компанию

Ищем бухгалтера, который будет вести учёт, следить за первичными документами и помогать команде закрывать отчётные периоды.

Чем предстоит заниматься
• Проверять и оформлять счета, акты и накладные.
• Отражать банковские операции и сверять расчёты с поставщиками и покупателями.
• Участвовать в закрытии месяца и готовить данные для отчётности.

Что пригодится
• Опыт работы с первичными документами и знание основ бухгалтерского учёта.
• Уверенная работа с Excel или Google Таблицами. Опыт работы в 1С будет плюсом.
• Внимательность к деталям и умение соблюдать сроки.

Как откликнуться
Отправьте резюме и коротко расскажите, какие участки учёта вы вели самостоятельно.

Перед публикацией добавьте город, формат работы, график, зарплату и контакт для откликов."""


def complete_hr_demo(result: Execution, message: str) -> Execution:
    if (result.agent != "hr" or result.mode != "mock" or result.status != "success"
            or not _EMPTY_TEMPLATE.search(result.response)):
        return result

    # This is a labelled example for a known role, never a simulated model answer.
    # Prefer the actual question over any saved integration instructions.
    question = message.rsplit("\n\nЗапрос:\n", 1)[-1]
    if result.language == "ru" and _ACCOUNTANT_VACANCY.search(question):
        return result.model_copy(update={
            "response": _ACCOUNTANT_EXAMPLE,
            "data": {"task": "job_description", "example": True},
            "warnings": [*result.warnings, "static_vacancy_example"],
        })
    raise APIError(503, "hr_vacancy_generation_unavailable",
                   "Для составления вакансии нужна языковая модель. Она пока отключена. Попробуйте позже.")
