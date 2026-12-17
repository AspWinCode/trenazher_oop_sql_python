export type LoginRecoveryReason = 'session-ended';

export function safeTaskReturnPath(raw: string | null): string | null {
  if (!raw) return null;
  const question = raw.indexOf('?');
  const pathname = question < 0 ? raw : raw.slice(0, question);
  if (/^\/task\/[1-9]\d*$/.test(pathname)) return pathname;
  if (!/^\/course\/[1-9]\d*$/.test(pathname)) return null;
  const task = new URLSearchParams(question < 0 ? '' : raw.slice(question + 1)).get('task');
  return task && /^[1-9]\d*$/.test(task) ? `${pathname}?task=${task}` : pathname;
}

export function taskLoginHref(path: string, reason?: LoginRecoveryReason): string {
  const next = safeTaskReturnPath(path);
  if (!next) return '/login';
  const params = new URLSearchParams({ next });
  if (reason) params.set('reason', reason);
  return `/login?${params}`;
}

export function taskAccessMessage(status: number | null, isGuest: boolean) {
  if (status === 401) {
    return {
      text: 'Требуется повторный вход.',
      next: 'Войдите снова или откройте ссылку на тренажёр из исходного урока.',
    };
  }
  if (status === 403) {
    return {
      text: 'Нет доступа к курсу под текущей учётной записью.',
      next: 'Если доступ входит в ваш курс, вернитесь к исходному уроку и откройте тренажёр оттуда.',
    };
  }
  if (status === 404) {
    return {
      text: isGuest ? 'Задание недоступно в текущем гостевом сеансе.' : 'Задание недоступно.',
      next: 'Если задание должно быть доступно, откройте тренажёр из исходного урока на учебной платформе.',
    };
  }
  return {
    text: 'Не удалось загрузить задание.',
    next: 'Проверьте подключение и повторите попытку.',
  };
}
