import { useEffect, useState, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import { tasksApi } from '../api';
import type { TaskCourseContext } from '../api';
import CodeEditor from '../components/CodeEditor';
import Markdown from '../components/Markdown';
import VerdictBadge from '../components/VerdictBadge';
import SubmissionDetailLink from '../components/SubmissionDetailLink';
import TestResultCard from '../components/TestResultCard';
import ExerciseRenderer from '../features/interactive/renderer/ExerciseRenderer';
import { useSubmissionWatcher } from '../features/task/hooks/useSubmissionWatcher';
import { useTaskData } from '../features/task/hooks/useTaskData';

export default function TaskPage() {
  const { taskId } = useParams<{ taskId: string }>();
  const [courseContext, setCourseContext] = useState<TaskCourseContext[]>([]);

  useEffect(() => {
    if (!taskId) return;
    tasksApi.getCourseContext(Number(taskId))
      .then(({ data }) => setCourseContext(data))
      .catch(() => {});
  }, [taskId]);

  const {
    task,
    code,
    setCode,
    interactiveAnswer,
    setInteractiveAnswer,
    history,
    hints,
    loading,
    errorStatus,
    showHints,
    setShowHints,
    refreshHistory,
    refreshHints,
    draftSavedAt,
    clearDraft,
  } = useTaskData(taskId);

  const { submission, submitting, submitSolution } = useSubmissionWatcher({
    refreshHistory,
    refreshHints,
  });

  const [saveFlash, setSaveFlash] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const isInteractive = task?.task_type === 'interactive';

  const handleSubmit = async () => {
    if (!task) return;
    if (isInteractive) {
      if (interactiveAnswer == null) {
        setSubmitError('Сначала дайте ответ на задание.');
        return;
      }
      setSubmitError(null);
      await submitSolution(task.id, { answer_data: interactiveAnswer });
    } else {
      await submitSolution(task.id, { code });
    }
  };

  const handleSave = useCallback(() => {
    setCode(code); // triggers localStorage save
    setSaveFlash(true);
    setTimeout(() => setSaveFlash(false), 2000);
  }, [code, setCode]);

  if (loading) return <div className="text-center py-20 text-surface-300">Загрузка...</div>;
  if (!task) {
    const message = errorStatus === 403
      ? 'У вас нет доступа к этому курсу. Откройте его через учебную платформу.'
      : errorStatus === 404
        ? 'Задача недоступна: она удалена, не опубликована или больше не входит в курс.'
        : 'Не удалось загрузить задачу. Проверьте подключение и повторите попытку.';
    return <div className="text-center py-20 px-6 text-red-500">{message}</div>;
  }

  const langMap: Record<string, string> = { sql_query: 'sql', cpp_io: 'cpp', js_io: 'javascript' };
  const lang = langMap[task.task_type] || 'python';
  const publicTests = task.tests?.filter((t) => t.test_type === 'public') || [];
  // Для pytest/SQL задач expected_output — это код теста (скрыт), поэтому берём витринные example_*.
  const isCodeTest = task.task_type === 'python_oop'
    || task.task_type === 'python_numpy'
    || task.task_type === 'sql_query';
  const examples = publicTests
    .map((t) => ({
      id: t.id,
      input: isCodeTest ? t.example_input : t.input_data,
      output: isCodeTest ? t.example_output : t.expected_output,
    }))
    .filter((e) => e.input || e.output);

  return (
    <div>
      <div className="flex items-center gap-3 flex-wrap mb-1">
        <Link to="/tasks" className="text-sm text-primary-600 hover:underline">&larr; К задачам</Link>
        {courseContext.map((ctx) => (
          <Link
            key={ctx.course_id}
            to={`/course/${ctx.course_id}`}
            className="text-sm text-surface-400 hover:text-primary-600 flex items-center gap-1"
          >
            <span>📚</span>
            <span>{ctx.course_title}</span>
            {ctx.node_title && <span className="text-surface-300">› {ctx.node_title}</span>}
          </Link>
        ))}
      </div>
      <div className="mt-3 flex items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold">{task.title}</h1>
          <div className="flex gap-2 mt-1">
            <span className="badge-blue">{isInteractive ? task.mechanic : task.task_type}</span>
            <span className="badge-gray">v{task.version}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="space-y-6">
          {task.description && (
            <div className="card">
              <h2 className="text-sm font-semibold text-dark-700 mb-3">Описание</h2>
              <Markdown content={task.description} />
            </div>
          )}
          {task.task_type === 'sql_query' && (task.sql_schema || task.sql_seed) && (
            <div className="card">
              <h2 className="text-sm font-semibold text-dark-700 mb-3">Структура базы данных</h2>
              {task.sql_schema && (
                <div className="mb-3">
                  <div className="text-xs text-surface-400 mb-1 font-medium">Схема таблиц:</div>
                  <pre className="bg-dark-900 text-green-400 rounded-lg p-3 text-xs font-mono overflow-auto whitespace-pre-wrap">{task.sql_schema}</pre>
                </div>
              )}
              {task.sql_seed && (
                <div>
                  <div className="text-xs text-surface-400 mb-1 font-medium">Начальные данные:</div>
                  <pre className="bg-dark-900 text-blue-300 rounded-lg p-3 text-xs font-mono overflow-auto whitespace-pre-wrap">{task.sql_seed}</pre>
                </div>
              )}
            </div>
          )}
          {examples.length > 0 && (
            <div className="card">
              <h2 className="text-sm font-semibold text-dark-700 mb-3">Примеры</h2>
              <div className="space-y-3">
                {examples.map((e, i) => (
                  <div key={e.id} className="bg-surface-50 rounded-lg p-3 text-sm">
                    <div className="font-medium text-dark-700 mb-1">Пример {i + 1}</div>
                    {e.input && <div><span className="text-surface-300">Вход:</span> <code className="bg-surface-200 px-1 rounded whitespace-pre-wrap">{e.input}</code></div>}
                    {e.output && <div className="mt-1"><span className="text-surface-300">Ожидаемый выход:</span> <code className="bg-surface-200 px-1 rounded whitespace-pre-wrap">{e.output}</code></div>}
                  </div>
                ))}
              </div>
            </div>
          )}
          {task.lectures && task.lectures.length > 0 && (
            <div className="card">
              <h2 className="text-sm font-semibold text-dark-700 mb-3">Материалы</h2>
              {task.lectures.map((l) => (
                <Markdown key={l.id} content={l.content} />
              ))}
            </div>
          )}
          {hints.length > 0 && (
            <div className="card">
              <button onClick={() => setShowHints(!showHints)} className="text-sm font-semibold text-primary-600 hover:underline">
                {showHints ? 'Скрыть подсказки' : `Показать подсказки (${hints.length})`}
              </button>
              {showHints && (
                <div className="space-y-2 mt-3">
                  {hints.map((h) => (
                    <div key={h.id} className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 text-sm">
                      <div className="font-medium text-yellow-800">Подсказка {h.hint_level}</div>
                      <div className="text-yellow-700 mt-1">{h.content}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="space-y-6">
          <div className="sf-editor-card card p-0 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 bg-dark-800 text-white">
              <div className="flex items-center gap-3">
                <span className="text-sm font-medium">Решение</span>
                {!isInteractive && draftSavedAt && (
                  <span className="text-xs text-green-400 flex items-center gap-1">
                    <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                    Черновик сохранён
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {!isInteractive && draftSavedAt && (
                  <button
                    type="button"
                    onClick={clearDraft}
                    className="text-xs text-surface-400 hover:text-white transition-colors"
                    title="Сбросить код к начальному шаблону"
                  >
                    Сбросить
                  </button>
                )}
                {!isInteractive && (
                  <button
                    type="button"
                    onClick={handleSave}
                    className={`btn-sm border transition-all ${
                      saveFlash
                        ? 'border-green-400 text-green-400'
                        : 'border-surface-500 text-surface-300 hover:text-white hover:border-white'
                    }`}
                  >
                    {saveFlash ? '✓ Сохранено' : 'Сохранить'}
                  </button>
                )}
                <button onClick={handleSubmit} disabled={submitting} className="btn-primary btn-sm">
                  {submitting ? 'Проверка...' : 'Отправить'}
                </button>
              </div>
            </div>
            {isInteractive ? (
              <div className="p-4">
                {submitError && <div className="text-sm text-red-600 mb-3">{submitError}</div>}
                <ExerciseRenderer
                  key={task.id}
                  mechanic={task.mechanic}
                  config={task.interactive_config}
                  value={interactiveAnswer}
                  onAnswerChange={setInteractiveAnswer}
                  disabled={submitting}
                />
              </div>
            ) : (
              <CodeEditor value={code} onChange={setCode} language={lang} height="350px" />
            )}
          </div>

          {submission && (
            <div className="card">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-dark-700">Результат</h2>
                <div className="flex items-center gap-2">
                  {submission.status !== 'finished' && (
                    <div className="flex items-center gap-1 text-sm text-primary-600">
                      <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                      </svg>
                      {submission.status === 'queued' ? 'В очереди...' : 'Выполняется...'}
                    </div>
                  )}
                  <VerdictBadge verdict={submission.verdict} />
                </div>
              </div>
              {submission.runtime != null && (
                <div className="text-xs text-surface-300 mb-3">Время: {submission.runtime.toFixed(3)}s</div>
              )}
              {submission.error_output && (
                <details className="mb-2" open>
                  <summary className="cursor-pointer text-xs font-medium text-red-600 mb-1">
                    Подробности ошибки (трассировка)
                  </summary>
                  <pre className="bg-red-50 text-red-800 text-xs p-3 rounded-lg overflow-auto max-h-40">{submission.error_output}</pre>
                </details>
              )}
              {isInteractive && submission.status === 'finished' && submission.max_score != null && (
                <div className="text-sm text-surface-400 mb-3">
                  Выполнено: {Math.round(((submission.score ?? 0) / submission.max_score) * 100)}%
                </div>
              )}
              {submission.test_results && submission.test_results.length > 0 && (
                <div className="space-y-3">
                  {submission.test_results.map((tr, i) => (
                    <TestResultCard key={tr.id} index={i} result={tr} taskType={submission.task_type} />
                  ))}
                </div>
              )}
              {submission.status === 'finished' && (
                <SubmissionDetailLink submissionId={submission.id} verdict={submission.verdict} />
              )}
            </div>
          )}

          {history.length > 0 && (
            <div className="card">
              <h2 className="text-sm font-semibold text-dark-700 mb-3">История отправок</h2>
              <div className="space-y-1">
                {history.slice(0, 10).map((s) => (
                  <Link
                    key={s.id}
                    to={`/submissions/${s.id}`}
                    className="flex items-center justify-between text-sm py-1.5 border-b border-surface-100 last:border-0 hover:bg-surface-50 rounded transition-colors px-1 -mx-1"
                  >
                    <span className="text-surface-300">#{s.id}</span>
                    <VerdictBadge verdict={s.verdict} />
                    <span className="flex items-center gap-1 text-xs text-surface-300">
                      {new Date(s.created_at).toLocaleString('ru')}
                      <svg className="w-3.5 h-3.5 text-surface-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                      </svg>
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
