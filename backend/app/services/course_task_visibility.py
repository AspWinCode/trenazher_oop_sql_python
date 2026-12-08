"""Shared rules for tasks that may be shown to a student in a course."""

from app.models.task import Task, TaskStatus, TaskType


def is_usable_published_task(task: Task | None) -> bool:
    """Return whether a published task can be listed in a student's course.

    Older interactive tasks were created before every mechanic had the same
    strict server-side config validator.  Hiding such a task from the course
    tree makes a published lesson silently disappear, even though its renderer
    can still display it (and the submission endpoint remains authoritative).
    Visibility therefore checks publication and the minimum data needed by the
    renderer.  Detailed config validation belongs to grading, not navigation.
    """
    if task is None or task.status != TaskStatus.published:
        return False
    # Interactive tasks are normally marked with task_type=interactive, but
    # older imported records may have a stale task_type while still carrying
    # a mechanic/config.  Keep those records visible as long as their
    # mechanic is supported and the renderer has a config object.
    if task.task_type != TaskType.interactive and not task.mechanic and task.interactive_config is None:
        return True
    if not task.mechanic or not isinstance(task.interactive_config, dict):
        return False
    try:
        from app.services.interactive import get_checker

        # Ensure the mechanic is supported, but keep legacy configs visible.
        # The checker still validates the submitted answer during grading.
        get_checker(task.mechanic)
    except Exception:
        # Unknown mechanics cannot be rendered safely.
        return False
    return True
