"""Shared rules for tasks that may be shown to a student in a course."""

from app.models.task import Task, TaskStatus, TaskType


def is_usable_published_task(task: Task | None) -> bool:
    """Hide orphaned, unpublished, and malformed interactive tasks from students."""
    if task is None or task.status != TaskStatus.published:
        return False
    # Interactive tasks are normally marked with task_type=interactive, but
    # older imported records may have a stale task_type while still carrying
    # a mechanic/config.  Such records must go through the same validation;
    # otherwise a broken exercise remains in the student tree and progress.
    if task.task_type != TaskType.interactive and not task.mechanic and task.interactive_config is None:
        return True
    if not task.mechanic or task.interactive_config is None:
        return False
    try:
        from app.services.interactive import get_checker

        get_checker(task.mechanic).validate_config(task.interactive_config)
    except Exception:
        # A legacy malformed task must not make the course impossible to finish.
        return False
    return True
