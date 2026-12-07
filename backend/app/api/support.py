"""Поддержка (Вариант A — админ-инбокс).

Студент пишет из виджета; менеджер отвечает в админке; ответ доставляется
студенту по WebSocket. Внешних каналов (email/Telegram) нет.
"""
from __future__ import annotations

import base64

from typing import List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db
from app.middleware.auth_middleware import get_current_user, require_admin
from app.middleware.rate_limiter import support_limiter
from app.models.support_message import SENDER_STUDENT, SupportMessage
from app.models.support_thread import STATUS_OPEN, SupportThread
from app.models.user import User
from app.services.email_service import dispatch_support_alert
from app.schemas.support import (
    AdminSupportThreadDetailOut,
    AdminSupportThreadOut,
    SupportMessageCreate,
    SupportMessageOut,
    SupportThreadOut,
    UnreadCountOut,
)
from app.services import support_service

router = APIRouter()

_PREVIEW_LEN = 120
_ALLOWED_ATTACHMENT_TYPES = {"image/png", "image/jpeg", "image/webp", "image/gif"}
_MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024
_MAX_ATTACHMENTS = 5
_MAX_TOTAL_ATTACHMENT_SIZE = 10 * 1024 * 1024
_MAX_MESSAGE_LENGTH = 4000


def _guard_not_guest(user: User) -> None:
    if user.is_guest:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Чат поддержки доступен только зарегистрированным пользователям.",
        )


# ---------------------------------------------------------------- студент

@router.post("/support/messages", response_model=SupportMessageOut, status_code=201)
async def send_message(
    body: SupportMessageCreate,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    _guard_not_guest(user)
    allowed, _ = support_limiter.check("ratelimit:support:{}".format(user.id))
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Слишком много сообщений. Подождите немного.",
        )
    text = body.body.strip()
    if not text:
        raise HTTPException(status_code=422, detail="Сообщение не может быть пустым")
    message = await support_service.post_student_message(db, user.id, text)
    # Email-алерт менеджерам — в фоне, не блокирует ответ и не ломает отправку.
    background_tasks.add_task(dispatch_support_alert, user.full_name or user.login, text)
    return message


async def _save_student_message(
    db: AsyncSession,
    background_tasks: BackgroundTasks,
    user: User,
    text: str,
    files: List[UploadFile],
) -> SupportMessage:
    _guard_not_guest(user)
    allowed, _ = support_limiter.check("ratelimit:support:{}".format(user.id))
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Слишком много сообщений. Подождите немного.",
        )

    text = text.strip()
    if len(text) > _MAX_MESSAGE_LENGTH:
        raise HTTPException(status_code=422, detail="Сообщение не должно превышать 4000 символов")
    if not text and not files:
        raise HTTPException(status_code=422, detail="Сообщение или изображение обязательно")
    if len(files) > _MAX_ATTACHMENTS:
        raise HTTPException(status_code=400, detail=f"Можно прикрепить не более {_MAX_ATTACHMENTS} изображений")

    attachments = []
    total_size = 0
    for file in files:
        if file.content_type not in _ALLOWED_ATTACHMENT_TYPES:
            raise HTTPException(status_code=400, detail="Разрешены только PNG, JPEG, WEBP и GIF")
        data = await file.read()
        total_size += len(data)
        if len(data) > _MAX_ATTACHMENT_SIZE:
            raise HTTPException(status_code=400, detail="Размер одного изображения не должен превышать 5 МБ")
        if total_size > _MAX_TOTAL_ATTACHMENT_SIZE:
            raise HTTPException(status_code=400, detail="Общий размер изображений не должен превышать 10 МБ")
        valid_signature = {
            "image/png": data.startswith(b"\x89PNG\r\n\x1a\n"),
            "image/jpeg": data.startswith(b"\xff\xd8\xff"),
            "image/gif": data.startswith((b"GIF87a", b"GIF89a")),
            "image/webp": len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP",
        }[file.content_type]
        if not valid_signature:
            raise HTTPException(status_code=400, detail="Файл не является корректным изображением")
        encoded = base64.b64encode(data).decode("ascii")
        attachments.append({
            "name": file.filename or "image",
            "content_type": file.content_type,
            "data_url": f"data:{file.content_type};base64,{encoded}",
        })

    message = await support_service.post_student_message(
        db, user.id, text, attachments=attachments
    )
    background_tasks.add_task(dispatch_support_alert, user.full_name or user.login, text or "Изображение")
    return message


@router.post("/support/messages/with-attachments", response_model=SupportMessageOut, status_code=201)
async def send_message_with_attachments(
    background_tasks: BackgroundTasks,
    body: str = Form(""),
    files: List[UploadFile] = File(default=[]),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return await _save_student_message(db, background_tasks, user, body, files)


@router.get("/support/thread", response_model=Optional[SupportThreadOut])
async def my_thread(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    _guard_not_guest(user)
    thread = await support_service.get_thread_with_messages(db, user.id)
    return thread


@router.post("/support/thread/read", status_code=204)
async def mark_my_thread_read(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    _guard_not_guest(user)
    thread = await support_service.get_thread_with_messages(db, user.id)
    if thread is not None:
        await support_service.mark_read_for_student(db, thread)


# ---------------------------------------------------------------- админ

@router.get("/admin/support/unread-count", response_model=UnreadCountOut)
async def admin_unread_count(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    return UnreadCountOut(unread=await support_service.admin_unread_count(db))


@router.get("/admin/support/threads", response_model=List[AdminSupportThreadOut])
async def admin_list_threads(
    unread_only: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    stmt = (
        select(SupportThread)
        .options(selectinload(SupportThread.user))
        .order_by(
            SupportThread.unread_for_admin.desc(),
            SupportThread.last_message_at.desc().nullslast(),
        )
    )
    if unread_only:
        stmt = stmt.where(SupportThread.unread_for_admin.is_(True))
    threads = (await db.execute(stmt)).scalars().all()

    if not threads:
        return []

    # Превью последнего сообщения по каждому треду — одним запросом.
    thread_ids = [t.id for t in threads]
    msgs = (
        await db.execute(
            select(SupportMessage)
            .where(SupportMessage.thread_id.in_(thread_ids))
            .order_by(SupportMessage.thread_id, SupportMessage.created_at.desc())
        )
    ).scalars().all()
    last_by_thread: dict[int, SupportMessage] = {}
    for m in msgs:
        last_by_thread.setdefault(m.thread_id, m)  # первый = самый свежий

    out: List[AdminSupportThreadOut] = []
    for t in threads:
        last = last_by_thread.get(t.id)
        preview = None
        if last is not None:
            preview = last.body[:_PREVIEW_LEN]
        out.append(
            AdminSupportThreadOut(
                id=t.id,
                user_id=t.user_id,
                user_login=t.user.login if t.user else "",
                user_full_name=t.user.full_name if t.user else None,
                status=t.status,
                unread_for_admin=t.unread_for_admin,
                last_message_at=t.last_message_at,
                last_message_preview=preview,
            )
        )
    return out


async def _get_thread_or_404(db: AsyncSession, thread_id: int) -> SupportThread:
    result = await db.execute(
        select(SupportThread)
        .options(selectinload(SupportThread.user), selectinload(SupportThread.messages))
        .where(SupportThread.id == thread_id)
    )
    thread = result.scalar_one_or_none()
    if thread is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Тред не найден")
    return thread


@router.get(
    "/admin/support/threads/{thread_id}", response_model=AdminSupportThreadDetailOut
)
async def admin_get_thread(
    thread_id: int,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    thread = await _get_thread_or_404(db, thread_id)
    await support_service.mark_read_for_admin(db, thread)
    return AdminSupportThreadDetailOut(
        id=thread.id,
        user_id=thread.user_id,
        user_login=thread.user.login if thread.user else "",
        user_full_name=thread.user.full_name if thread.user else None,
        status=thread.status,
        messages=[SupportMessageOut.model_validate(m) for m in thread.messages],
    )


@router.post(
    "/admin/support/threads/{thread_id}/reply",
    response_model=SupportMessageOut,
    status_code=201,
)
async def admin_reply(
    thread_id: int,
    body: SupportMessageCreate,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
):
    thread = await _get_thread_or_404(db, thread_id)
    message = await support_service.post_manager_reply(
        db, thread, admin.id, body.body.strip()
    )
    return message


@router.post("/admin/support/threads/{thread_id}/close", status_code=204)
async def admin_close(
    thread_id: int,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    thread = await _get_thread_or_404(db, thread_id)
    await support_service.close_thread(db, thread)
