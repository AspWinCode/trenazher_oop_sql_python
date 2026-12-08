from app.models.task import Task, TaskStatus, TaskType, RunnerType
from app.services.course_task_visibility import is_usable_published_task


def _task(**kwargs):
    values = {
        "status": TaskStatus.published,
        "task_type": TaskType.interactive,
        "runner_type": RunnerType.interactive_runner,
        "mechanic": "multiple_choice",
        "interactive_config": {
            "mode": "single",
            "options": [{"id": "a", "text": "A"}, {"id": "b", "text": "B"}],
            "correct_option_ids": ["a"],
        },
    }
    values.update(kwargs)
    return Task(title="test", **values)


def test_keeps_legacy_config_visible_when_mechanic_is_supported():
    task = _task(interactive_config={"mode": "single"})

    assert is_usable_published_task(task) is True


def test_hides_interactive_task_without_config():
    task = _task(interactive_config=None)

    assert is_usable_published_task(task) is False


def test_hides_task_with_unknown_mechanic():
    task = _task(mechanic="not_a_mechanic")

    assert is_usable_published_task(task) is False


def test_validates_legacy_task_with_mechanic_even_when_type_is_stale():
    task = _task(task_type=TaskType.python_io)

    assert is_usable_published_task(task) is True


def test_keeps_regular_non_interactive_task_visible():
    task = _task(
        task_type=TaskType.python_io,
        runner_type=RunnerType.stdin_runner,
        mechanic=None,
        interactive_config=None,
    )

    assert is_usable_published_task(task) is True
