"""Fix Business Analytics course order and ambiguous exercises."""
from typing import Sequence, Union

from alembic import op


revision: str = "022"
down_revision: Union[str, None] = "021"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Keep the published course order deterministic.  The old data used the
    # same sort_order for the first two roots, so PostgreSQL/ORM ordering by id
    # placed the development section before the introduction.
    op.execute(
        """
        UPDATE course_nodes AS n
        SET sort_order = CASE n.title
            WHEN 'Введение в бизнес-анализ. Сбор требований' THEN 0
            WHEN 'Взаимодействие с разработкой' THEN 1
            WHEN 'Документация' THEN 2
            WHEN 'Описание бизнес-процессов' THEN 3
            ELSE n.sort_order
        END
        FROM courses AS c
        WHERE n.course_id = c.id
          AND c.title = 'Бизнес Аналитика'
          AND n.parent_id IS NULL
          AND n.title IN (
              'Введение в бизнес-анализ. Сбор требований',
              'Взаимодействие с разработкой',
              'Документация',
              'Описание бизнес-процессов'
          )
        """
    )

    # The card labels previously disclosed the answer ("Почему 1", ...),
    # turning the ordering exercise into a visual copy task.
    op.execute(
        """
        UPDATE tasks
        SET interactive_config = jsonb_build_object(
            'items', jsonb_build_array(
                jsonb_build_object('id', 'step_0', 'text', 'Клиенты стали чаще писать негативные отзывы о сервисе'),
                jsonb_build_object('id', 'step_1', 'text', 'Клиенты долго ждут ответа в чате'),
                jsonb_build_object('id', 'step_2', 'text', 'Обращений больше, чем доступных операторов'),
                jsonb_build_object('id', 'step_3', 'text', 'Ошибка в планировании штата поддержки'),
                jsonb_build_object('id', 'step_4', 'text', 'Не учли планы продаж и продвижения'),
                jsonb_build_object('id', 'step_5', 'text', 'Нет системы информирования поддержки о планах бизнеса'),
                jsonb_build_object('id', 'step_6', 'text', 'Отделы живут отдельно и не передают друг другу изменения')
            ),
            'correct_order', jsonb_build_array('step_0', 'step_1', 'step_2', 'step_3', 'step_4', 'step_5', 'step_6')
        )
        WHERE title = 'Восстанови цепочку «5 почему»'
          AND mechanic = 'ordering'
        """
    )

    # Make the requested correction explicit and accept harmless punctuation
    # variants, while keeping the exercise focused on Include versus Extend.
    op.execute(
        """
        UPDATE tasks
        SET interactive_config = jsonb_build_object(
            'prompt', 'В исходном предложении замените только неправильный термин Include на Extend. Остальной текст сохраните.',
            'case_sensitive', false,
            'initial_content', '«Include — это расширение по условию: дополнительный сценарий подключается только в нужной ситуации и не выполняется всегда».',
            'correct_values', jsonb_build_array(
                'Extend — это расширение по условию: дополнительный сценарий подключается только в нужной ситуации и не выполняется всегда.',
                'Extend — это расширение по условию: дополнительный сценарий подключается только в нужной ситуации и не выполняется всегда',
                '«Extend — это расширение по условию: дополнительный сценарий подключается только в нужной ситуации и не выполняется всегда».',
                '«Extend — это расширение по условию: дополнительный сценарий подключается только в нужной ситуации и не выполняется всегда».'
            )
        )
        WHERE title = 'Исправь перепутанное определение'
          AND mechanic = 'solution_correction'
        """
    )


def downgrade() -> None:
    # Content corrections are intentionally not reverted: reverting would
    # restore an exercise that reveals its answer and misleads learners.
    pass
