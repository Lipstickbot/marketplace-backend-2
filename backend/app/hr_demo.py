"""Keep demo output useful while preserving its provenance."""

import re

from .engine_models import Execution
from .errors import APIError

_EMPTY_TEMPLATE = re.compile(r"\[(?:about the company|responsibility|requirement|salary, ₸|schedule|contact)\]", re.I)
_ACCOUNTANT_VACANCY = re.compile(r"\bваканси[юия]\s+(?:на\s+должность\s+)?бухгалтер[а]?\b", re.I)
_MARKETING_TEMPLATE = re.compile(r"\[(?:укажите данные|дерек енгізіңіз|insert data)\]", re.I)
_MOCK_BANNER = re.compile(r"^⚠️?\s*MOCK[ -](?:РЕЖИМІ?|MODE):[^\n]*\n+", re.I)

_COFFEE_PLAN = """Контент-план для кофейни в Алматы

• Понедельник. Снимите короткое видео с приготовлением капучино. В подписи спросите, какой кофе гости выбирают утром.
• Вторник. Покажите интерьер и ближайший ориентир, чтобы новым гостям было проще вас найти.
• Среда. Сделайте опрос в историях. Предложите выбрать один из двух напитков, которые уже есть в меню.
• Четверг. Познакомьте гостей с бариста. Попросите его рассказать об одном любимом сочетании кофе и десерта.
• Пятница. Опубликуйте подборку напитков к выходным с актуальными ценами из меню.
• Суббота. Покажите кофейню утром и напомните фактические часы работы.
• Воскресенье. Соберите вопросы подписчиков и ответьте на самые частые в коротком видео.

Через неделю сравните сохранения, ответы на истории и переходы в профиль. Повторите формат, который вызвал больше всего интереса."""

_SALES_INTERVIEW = """Вопросы для собеседования с менеджером по продажам

1. Расскажите о сделке, которую вы вели от первого контакта до оплаты. Как вы выяснили, что нужно клиенту?
2. Как вы ответите клиенту, который считает предложение слишком дорогим? Приведите пример диалога.
3. Что вы сделаете, если клиент перестал отвечать после получения предложения?
4. У вас десять открытых сделок. Как вы решите, кому позвонить первым, и что зафиксируете в CRM?
5. Вспомните месяц, когда вы не выполнили план. Какие показатели вы разобрали и что изменили в работе?

В ответах обращайте внимание на конкретные действия, объяснение выбора и результат. Решение о найме принимает человек."""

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


def prepare_demo_response(result: Execution, message: str) -> Execution:
    if result.mode != "mock" or result.agent not in {"hr", "marketing", "support"}:
        return result

    question = message.rsplit("\n\nЗапрос:\n", 1)[-1].strip().casefold().rstrip(".!?")
    if result.status == "success" and result.language == "ru":
        example = None
        if result.agent == "marketing" and question == "составь контент-план на неделю для небольшой кофейни в алматы":
            example = _COFFEE_PLAN
        if result.agent == "hr" and question == "составь 5 вопросов для собеседования с менеджером по продажам":
            example = _SALES_INTERVIEW
        if example:
            return result.model_copy(update={"response": "Пример ответа\n\n" + example,
                "data": {"example": True}, "warnings": [*result.warnings, "static_agent_example"]})

    if result.agent == "marketing" and result.status == "success" and _MARKETING_TEMPLATE.search(result.response):
        raise APIError(503, "marketing_generation_unavailable",
                       "Для подготовки нового текста нужна языковая модель. Пока доступен пример контент-плана кофейни.")

    result = complete_hr_demo(result, message)
    # The interface and API metadata already label the operating mode.
    response = _MOCK_BANNER.sub("", result.response, count=1).strip()
    if result.agent == "support" and result.status == "escalation_required" and not result.sources:
        notices = {
            "ru": "В выбранных документах нет ответа на этот вопрос. Добавьте актуальную базу знаний в настройках агента и отметьте нужный документ для этой задачи.",
            "kk": "Таңдалған құжаттарда бұл сұрақтың жауабы жоқ. Агент баптауларына білім қорын қосып, осы тапсырмаға қажетті құжатты таңдаңыз.",
            "en": "The selected documents do not answer this question. Add a current knowledge base in the agent settings and select the relevant document for this task.",
        }
        response = notices.get(result.language, notices["ru"])
    if response == result.response:
        return result
    return result.model_copy(update={"response": response})
