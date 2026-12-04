from uuid import uuid4

import pytest

from backend.app.engine_models import Execution
from backend.app.errors import APIError
from backend.app.hr_demo import complete_hr_demo


def vacancy(**changes):
    fields = dict(run_id=uuid4(), agent='hr', agent_version='1.0.0', status='success',
                  response='### Обязанности\n- [responsibility]\n- [salary, ₸]', language='ru',
                  sources=[], usage=dict(input_tokens=0, output_tokens=0, total_tokens=0, currency='USD'),
                  execution_time_ms=1, mode='mock', model='mock', data={'task': 'job_description'}, warnings=[])
    return Execution.model_validate(fields | changes)


def test_accountant_preview_is_complete_and_labelled_without_inventing_terms():
    result = complete_hr_demo(vacancy(), 'Напиши описание вакансии бухгалтера для небольшой компании.')
    assert 'первичными документами' in result.response and 'Что пригодится' in result.response
    assert 'Перед публикацией добавьте' in result.response
    assert '[responsibility]' not in result.response and '[salary' not in result.response
    assert result.mode == 'mock' and 'static_vacancy_example' in result.warnings


@pytest.mark.parametrize('message', [
    'Напиши вакансию кассира.',
    'Напиши вакансию помощника бухгалтера.',
    'Задача и инструкции:\nНапиши вакансию бухгалтера.\n\nЗапрос:\nНапиши вакансию кассира.',
])
def test_empty_templates_for_other_roles_are_not_returned(message):
    with pytest.raises(APIError) as caught:
        complete_hr_demo(vacancy(), message)
    assert caught.value.code == 'hr_vacancy_generation_unavailable'


def test_real_and_blocked_responses_are_preserved():
    for result in (vacancy(mode='gemini'), vacancy(status='blocked'), vacancy(agent='support')):
        assert complete_hr_demo(result, 'Напиши вакансию бухгалтера.') is result
