import { useEffect, useMemo, useCallback, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  courseStudentApi,
  coursesApi,
  guestApi,
  type CourseNodeTree,
  type NodeTaskProgress,
} from '../api';
import { useAuthStore } from '../store/auth';
import CodeEditor from '../components/CodeEditor';
import Markdown from '../components/Markdown';
import VerdictBadge from '../components/VerdictBadge';
import SubmissionDetailLink from '../components/SubmissionDetailLink';
import TestResultCard from '../components/TestResultCard';
import PaymentModal from '../components/PaymentModal';
import PaymentInlinePage from '../components/PaymentInlinePage';
import { useTaskData } from '../features/task/hooks/useTaskData';
import TaskAccessNotice from '../components/TaskAccessNotice';
import { useSubmissionWatcher } from '../features/task/hooks/useSubmissionWatcher';
import ExerciseRenderer from '../features/interactive/renderer/ExerciseRenderer';
import { useCourseLearnStore, type CourseSidebarItem } from '../store/courseLearn';
import type { Course } from '../types';
import GuestFirstTaskTour from '../features/onboarding/GuestFirstTaskTour';
import { useTourSeen } from '../features/onboarding/useTourSeen';
import { GUEST_TOUR_ENABLED, TOUR_TASK_TYPES } from '../features/onboarding/tourContent';

// ── Утилиты ───────────────────────────────────────────────────────────────────

function collectNodeIds(nodes: CourseNodeTree[]): number[] {
  const ids: number[] = [];
  nodes.forEach((n) => {
    ids.push(n.id);
    if (n.children.length > 0) ids.push(...collectNodeIds(n.children));
  });
  return ids;
}

function flattenTree(
  nodes: CourseNodeTree[],
  nodeTasks: Record<number, NodeTaskProgress[]>,
  prefix = '',
  depth = 0,
): CourseSidebarItem[] {
  const items: CourseSidebarItem[] = [];
  nodes.forEach((node, idx) => {
    const num = prefix ? `${prefix}.${idx + 1}` : `${idx + 1}`;
    items.push({ kind: 'section', nodeId: node.id, number: num, label: node.title, depth });
    const tasks = nodeTasks[node.id] ?? [];
    tasks.forEach((t, ti) => {
      items.push({
        kind: 'task',
        nodeId: node.id,
        taskId: t.task_id,
        nodeTaskId: t.node_task_id,
        number: `${num}.${ti + 1}`,
        label: t.task_title || `Задача #${t.task_id}`,
        status: t.status,
        depth: depth + 1,
      });
    });
    if (node.children.length > 0) {
      items.push(...flattenTree(node.children, nodeTasks, num, depth + 1));
    }
  });
  return items;
}

// ── Решатель задачи ───────────────────────────────────────────────────────────
function TaskSolver({
  taskId,
  taskNumber,
  totalTasks,
  onNext,
  onPrev,
  onSolved,
  isLastDemoTask,
  onLastDemoTaskSubmitted,
  isGuest,
}: {
  taskId: string;
  taskNumber: number;
  totalTasks: number;
  onNext: () => void;
  onPrev: () => void;
  onSolved?: () => void;
  isLastDemoTask?: boolean;
  onLastDemoTaskSubmitted?: () => void;
  isGuest?: boolean;
}) {
  const {
    task, code, setCode, interactiveAnswer, setInteractiveAnswer, history, hints, loading, errorStatus,
    showHints, setShowHints, refreshHistory, refreshHints,
    draftSavedAt, clearDraft,
  } = useTaskData(taskId);

  const { submission, submitting, submitSolution } = useSubmissionWatcher({
    refreshHistory,
    refreshHints,
  });

  const { tourSeen, markTourSeen } = useTourSeen();

  // Помечаем html.sf-has-task, пока открыт решатель задачи — на мобильном
  // это отключает внешние отступы страницы и растягивает вьюпорт на весь экран.
  useEffect(() => {
    document.documentElement.classList.add('sf-has-task');
    return () => document.documentElement.classList.remove('sf-has-task');
  }, []);

  const [saveFlash, setSaveFlash] = useState(false);
  const handleSave = useCallback(() => {
    setCode(code);
    setSaveFlash(true);
    setTimeout(() => setSaveFlash(false), 2000);
  }, [code, setCode]);

  const [submitError, setSubmitError] = useState<string | null>(null);
  const isInteractive = task?.task_type === 'interactive';

  const handleSubmit = useCallback(() => {
    if (!task) return;
    if (isInteractive) {
      if (interactiveAnswer == null) {
        setSubmitError('Сначала дайте ответ на задание.');
        return;
      }
      setSubmitError(null);
      submitSolution(task.id, { answer_data: interactiveAnswer });
    } else {
      submitSolution(task.id, { code });
    }
  }, [task, isInteractive, interactiveAnswer, code, submitSolution]);

  // При успешном решении (AC) обновляем сайдбар курса
  useEffect(() => {
    if (submission?.status === 'finished' && submission?.verdict === 'AC' && onSolved) {
      onSolved();
    }
  }, [submission?.status, submission?.verdict, onSolved]);

  // Показываем диалог покупки после любого сабмита на последней демо-задаче
  useEffect(() => {
    if (isLastDemoTask && submission?.status === 'finished' && onLastDemoTaskSubmitted) {
      onLastDemoTaskSubmitted();
    }
  }, [isLastDemoTask, submission?.status, onLastDemoTaskSubmitted]);

  if (loading)
    return (
      <div className="flex items-center justify-center h-full text-surface-400 gap-2">
        <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
        </svg>
        Загрузка задачи...
      </div>
    );
  if (!task) return <TaskAccessNotice status={errorStatus} isGuest={Boolean(isGuest)} fullHeight />;

  const langMap: Record<string, string> = { sql_query: 'sql', cpp_io: 'cpp', js_io: 'javascript' };
  const lang = langMap[task.task_type] || 'python';
  const publicTests = task.tests?.filter((t) => t.test_type === 'public') ?? [];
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
  const isCorrect = submission?.verdict === 'AC';
  const completedCount = history.filter((s) => s.verdict === 'AC').length;

  return (
    <div className="sf-task-shell flex flex-col h-full overflow-hidden">
      {/* Топбар */}
      <div className="sf-task-header shrink-0 px-4 sm:px-6 py-3 border-b border-surface-100 bg-white flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-sm font-semibold text-dark-700 truncate">{task.title}</span>
          <span className="badge-blue shrink-0">{isInteractive ? task.mechanic : task.task_type}</span>
        </div>
        <div className="flex items-center gap-3 shrink-0 text-sm text-surface-400">
          {history.length > 0 && (
            <span className="hidden sm:inline">{completedCount > 0 ? '✅' : '🔄'} {history.length} попыток</span>
          )}
          <span className="text-surface-300">Задача {taskNumber} из {totalTasks}</span>
        </div>
      </div>

      {/* Основной контент — это и есть реальный scroll-контейнер страницы
          задачи (не window/html): у .sf-task-viewport фиксированная высота
          100dvh, а внутри него скроллится именно этот div. GuestFirstTaskTour
          опирается на data-tour-scroll-root, чтобы скроллить/измерять
          координаты относительно НЕГО, а не window. */}
      <div className="flex-1 overflow-y-auto" data-tour-scroll-root>
        <div className="sf-task-grid px-4 sm:px-6 py-5 grid grid-cols-1 xl:grid-cols-2 gap-6">

          {/* ── Левая колонка: условие + примеры + подсказки + история ── */}
          <div className="space-y-4">
            {task.description && (
              <div className="prose prose-sm max-w-none" data-tour="condition">
                <Markdown content={task.description} />
              </div>
            )}

            {task.task_type === 'sql_query' && (task.sql_schema || task.sql_seed) && (
              <div className="card" data-tour="schema">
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
              <div className="space-y-3" data-tour="sample">
                {examples.map((e) => (
                  <div key={e.id} className="rounded-xl border border-surface-100 overflow-hidden text-sm">
                    {e.input && (
                      <div className="px-4 py-2.5 bg-surface-50 border-b border-surface-100">
                        <div className="text-xs font-semibold text-surface-400 uppercase tracking-wide mb-1">Sample Input:</div>
                        <code className="text-dark-700 font-mono whitespace-pre-wrap">{e.input}</code>
                      </div>
                    )}
                    {e.output && (
                      <div className="px-4 py-2.5 bg-white">
                        <div className="text-xs font-semibold text-surface-400 uppercase tracking-wide mb-1">Sample Output:</div>
                        <code className="text-dark-700 font-mono whitespace-pre-wrap">{e.output}</code>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {hints.length > 0 && (
              <div data-tour="hints">
                <button
                  onClick={() => setShowHints(!showHints)}
                  className="text-sm text-primary-500 hover:text-primary-600 font-medium"
                >
                  {showHints ? 'Скрыть подсказки' : `💡 Подсказки (${hints.length})`}
                </button>
                {showHints && (
                  <div className="space-y-2 mt-2" data-tour="hint-content">
                    {hints.map((h) => (
                      <div key={h.id} className="bg-warning-50 border border-warning-200 rounded-xl p-3 text-sm">
                        <div className="font-semibold text-warning-800 mb-1">Подсказка {h.hint_level}</div>
                        <div className="text-warning-700">{h.content}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {history.length > 0 && (
              <details>
                <summary className="text-sm text-surface-400 cursor-pointer hover:text-surface-500 select-none">
                  История отправок ({history.length})
                </summary>
                <div className="mt-2 space-y-1">
                  {history.slice(0, 10).map((s) => (
                    <Link
                      key={s.id}
                      to={`/submissions/${s.id}`}
                      className="flex items-center justify-between text-sm py-1.5 border-b border-surface-100 last:border-0 hover:bg-surface-50 rounded transition-colors px-1 -mx-1"
                    >
                      <span className="text-surface-400 text-xs">#{s.id}</span>
                      <VerdictBadge verdict={s.verdict} />
                      <span className="flex items-center gap-1 text-xs text-surface-400">
                        {new Date(s.created_at).toLocaleString('ru')}
                        <svg className="w-3.5 h-3.5 text-surface-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                        </svg>
                      </span>
                    </Link>
                  ))}
                </div>
              </details>
            )}
          </div>

          {/* ── Правая колонка: редактор с кнопкой + результат ── */}
          <div className="space-y-3">
            {/* Редактор */}
            <div className="sf-editor-card rounded-xl border border-surface-200 overflow-hidden shadow-sm" data-tour="editor">
              <div className="sf-editor-toolbar px-4 py-2.5 bg-dark-900 text-white text-sm font-medium flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <div className="flex items-center gap-3">
                  <span>{isInteractive ? 'Выполните задание' : `Напишите программу${lang !== 'python' ? ` (${lang})` : ''}`}</span>
                  {!isInteractive && draftSavedAt && (
                    <span className="text-xs text-green-400 flex items-center gap-1">
                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                      Черновик сохранён
                    </span>
                  )}
                </div>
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
              </div>
              {isInteractive ? (
                <div className="p-4 bg-white">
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
                <CodeEditor value={code} onChange={setCode} language={lang} height="320px" />
              )}
              {/* Кнопки сохранения и отправки */}
              <div className="sf-editor-actions px-4 py-3 bg-dark-800 border-t border-dark-700 flex items-center gap-2 sm:gap-3 flex-wrap">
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
                <button
                  data-tour="submit"
                  onClick={handleSubmit}
                  disabled={submitting}
                  className="btn-primary flex-1"
                >
                  {submitting
                    ? <><svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg> Проверка...</>
                    : '▶  Отправить решение'}
                </button>
                {isCorrect && taskNumber < totalTasks && (
                  <button onClick={onNext} className="btn-success">
                    Следующий шаг →
                  </button>
                )}
              </div>
            </div>

            {/* Результат проверки */}
            {submission && (
              <div data-tour="result" className={`rounded-xl border p-4 text-sm ${
                isCorrect
                  ? 'border-accent-300 bg-accent-50'
                  : submission.status !== 'finished'
                  ? 'border-sky-200 bg-sky-50'
                  : 'border-red-200 bg-red-50'
              }`}>
                <div data-tour="result-summary">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      {submission.status !== 'finished' && (
                        <svg className="w-4 h-4 animate-spin text-primary-500" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
                        </svg>
                      )}
                      <span className={`font-semibold ${isCorrect ? 'text-accent-700' : submission.status !== 'finished' ? 'text-primary-600' : 'text-red-600'}`}>
                        {isCorrect ? 'Верно! ✅'
                          : submission.status !== 'finished'
                          ? (submission.status === 'queued' ? 'В очереди...' : 'Выполняется...')
                          : 'Неверно ❌'}
                      </span>
                    </div>
                    <VerdictBadge verdict={submission.verdict} />
                  </div>
                  {submission.runtime != null && (
                    <div className="text-xs text-surface-400 mb-2">Время: {submission.runtime.toFixed(3)}с</div>
                  )}
                </div>
                {isInteractive && submission.status === 'finished' && submission.max_score != null && (
                  <div className="text-xs text-surface-400 mb-2">
                    Выполнено: {Math.round(((submission.score ?? 0) / submission.max_score) * 100)}%
                  </div>
                )}
                {submission.error_output && (
                  <details className="mt-2" open>
                    <summary className="cursor-pointer text-xs font-medium text-red-600 mb-1">
                      Подробности ошибки (трассировка)
                    </summary>
                    <pre className="bg-white border border-red-100 text-red-800 text-xs p-3 rounded-lg overflow-auto max-h-36 font-mono">
                      {submission.error_output}
                    </pre>
                  </details>
                )}
                {submission.test_results && submission.test_results.length > 0 && (
                  <div className="space-y-3 mt-3">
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
          </div>

        </div>
      </div>

      {/* Нижняя панель — только навигация */}
      <div className="sf-task-footer shrink-0 px-4 sm:px-6 py-3 border-t border-surface-100 bg-white flex items-center justify-between gap-2">
        <span className="text-xs text-surface-400 hidden sm:inline">Задача {taskNumber} из {totalTasks}</span>
        <div className="flex items-center gap-2 flex-1 sm:flex-none">
          <button onClick={onPrev} disabled={taskNumber <= 1} className="btn-secondary btn-sm disabled:opacity-40 flex-1 sm:flex-none justify-center">
            ← Назад
          </button>
          <button onClick={onNext} disabled={taskNumber >= totalTasks} className="btn-secondary btn-sm disabled:opacity-40 flex-1 sm:flex-none justify-center">
            Вперёд →
          </button>
        </div>
      </div>

      {GUEST_TOUR_ENABLED && isGuest && taskNumber === 1 && !tourSeen
        && TOUR_TASK_TYPES.includes(task.task_type) && (
          <GuestFirstTaskTour
            task={task}
            code={code}
            setCode={setCode}
            submission={submission}
            submitting={submitting}
            submitSolution={submitSolution}
            hints={hints}
            showHints={showHints}
            setShowHints={setShowHints}
            onFinish={markTourSeen}
          />
      )}
    </div>
  );
}

// ── Главная страница ──────────────────────────────────────────────────────────
export default function CourseLearnPage() {
  const { courseId } = useParams<{ courseId: string }>();
  const isGuest = useAuthStore((s) => s.user?.is_guest ?? false);
  const userId = useAuthStore((s) => s.user?.id);
  const [deniedCourse, setDeniedCourse] = useState<number | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [reloadTrigger, setReloadTrigger] = useState(0);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [upgradeDialogShown, setUpgradeDialogShown] = useState(false);
  const [allCourses, setAllCourses] = useState<Course[]>([]);

  const { setCourseData, setSelectedTaskId, clear, courseTitle } = useCourseLearnStore();
  const selectedTaskId = searchParams.get('task') ? Number(searchParams.get('task')) : null;

  const reloadCourseData = useCallback(() => {
    setReloadTrigger((n) => n + 1);
  }, []);

  // Очистка стора при уходе со страницы курса
  useEffect(() => {
    return () => { clear(); };
  }, []);

  // Список курсов нужен для PaymentModal
  useEffect(() => {
    if (isGuest) {
      coursesApi.list().then(({ data }) => setAllCourses(data)).catch(() => {});
    }
  }, [isGuest]);

  // Загрузка курса + дерева + задач всех узлов
  useEffect(() => {
    if (!courseId) return;
    const id = Number(courseId);

    let cancelled = false;
    setDeniedCourse(null);
    const treeRequest = courseStudentApi.getTree(id).catch((error: { response?: { status?: number } }) => {
      if (!cancelled && error.response?.status === 403) setDeniedCourse(id);
      throw error;
    });

    Promise.all([coursesApi.get(id), treeRequest])
      .then(async ([cRes, tRes]) => {
        if (cancelled) return;
        const course = cRes.data;
        const tree: CourseNodeTree[] = tRes.data;
        const allNodeIds = collectNodeIds(tree);

        // Параллельно грузим задачи всех узлов
        const results = await Promise.allSettled(
          allNodeIds.map((nid) =>
            courseStudentApi.getNodeTasks(nid).then((r) => ({ nid, tasks: r.data })),
          ),
        );
        const nodeTasks: Record<number, NodeTaskProgress[]> = {};
        results.forEach((r) => {
          if (r.status === 'fulfilled') nodeTasks[r.value.nid] = r.value.tasks;
        });

        const items = flattenTree(tree, nodeTasks);

        // Для гостя блокируем задачи сверх лимита (первые N в порядке курса доступны).
        if (isGuest) {
          let limit = 0;
          try {
            limit = (await guestApi.getConfig()).data.task_limit;
          } catch {
            limit = 0;
          }
          let taskIdx = 0;
          items.forEach((it) => {
            if (it.kind === 'task') {
              it.locked = taskIdx >= limit;
              taskIdx += 1;
            }
          });
        }

        const taskItems = items.filter((i) => i.kind === 'task');
        const completed = taskItems.filter((i) => i.status === 'completed').length;

        if (cancelled) return;
        setCourseData(id, course.title, items, completed, taskItems.length, course.price ?? null);

        // Авто-выбор первой задачи (только при первой загрузке)
        if (reloadTrigger === 0 && !searchParams.get('task') && taskItems.length > 0 && taskItems[0].taskId) {
          setSearchParams({ task: String(taskItems[0].taskId) }, { replace: true });
        }
      })
      .catch((error) => { if (!cancelled) console.error(error); });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, reloadTrigger, userId, isGuest]);

  // Синхронизируем выбранную задачу со store
  useEffect(() => {
    setSelectedTaskId(selectedTaskId);
  }, [selectedTaskId, setSelectedTaskId]);

  // Список задач для навигации
  const { sidebarItems } = useCourseLearnStore();
  const taskItems = useMemo(
    () => sidebarItems.filter((i) => i.kind === 'task'),
    [sidebarItems],
  );
  const currentIndex = taskItems.findIndex((t) => t.taskId === selectedTaskId);
  const selectedLocked = currentIndex >= 0 && !!taskItems[currentIndex]?.locked;

  // Последняя незаблокированная задача (для триггера диалога)
  const lastAllowedIndex = useMemo(() => {
    if (!isGuest) return -1;
    let last = -1;
    taskItems.forEach((t, i) => { if (!t.locked) last = i; });
    return last;
  }, [taskItems, isGuest]);
  const isLastDemoTask = isGuest && currentIndex !== -1 && currentIndex === lastAllowedIndex;

  const handleLastDemoTaskSubmitted = useCallback(() => {
    setUpgradeDialogShown((prev) => {
      if (!prev) setShowPaymentModal(true);
      return true;
    });
  }, []);

  const selectTask = useCallback(
    (taskId: number) => {
      setSearchParams({ task: String(taskId) });
    },
    [setSearchParams],
  );

  const goNext = useCallback(() => {
    if (currentIndex < taskItems.length - 1 && taskItems[currentIndex + 1].taskId)
      selectTask(taskItems[currentIndex + 1].taskId!);
  }, [currentIndex, taskItems, selectTask]);

  const goPrev = useCallback(() => {
    if (currentIndex > 0 && taskItems[currentIndex - 1].taskId)
      selectTask(taskItems[currentIndex - 1].taskId!);
  }, [currentIndex, taskItems, selectTask]);

  if (!courseId)
    return (
      <div className="p-8 text-center">
        <Link to="/courses" className="btn-secondary">← К курсам</Link>
      </div>
    );

  return (
    <div className="sf-task-viewport -mx-4 -my-4 sm:-mx-6 sm:-my-6 lg:-mx-8 lg:-my-8 overflow-hidden bg-surface-50 h-[calc(100vh-3.5rem)] md:h-screen">
      {deniedCourse === Number(courseId) ? (
        <TaskAccessNotice status={403} isGuest={isGuest} fullHeight />
      ) : selectedTaskId && selectedLocked ? (
        <PaymentInlinePage courses={allCourses} />
      ) : selectedTaskId ? (
        <TaskSolver
          key={selectedTaskId}
          taskId={String(selectedTaskId)}
          taskNumber={currentIndex + 1}
          totalTasks={taskItems.length}
          onNext={goNext}
          onPrev={goPrev}
          onSolved={reloadCourseData}
          isLastDemoTask={isLastDemoTask}
          onLastDemoTaskSubmitted={handleLastDemoTaskSubmitted}
          isGuest={isGuest}
        />
      ) : (
        <div className="flex flex-col items-center justify-center h-full gap-3 text-surface-400">
          <span className="text-5xl">📚</span>
          <p className="font-medium text-surface-500">
            {taskItems.length === 0 ? 'В курсе пока нет задач' : 'Выберите задачу в списке слева'}
          </p>
        </div>
      )}

      {/* Floating widget: демо-баннер справа снизу */}
      {isGuest && (
        <div className="sf-demo-banner">
          <div className="sf-demo-banner__icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <rect x="5" y="10" width="14" height="10" rx="3" stroke="currentColor" strokeWidth="1.8" />
              <path d="M8 10V7.8A4.2 4.2 0 0 1 16.4 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              <path d="M12 14v2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </div>
          <div className="sf-demo-banner__content">
            <div className="sf-demo-banner__title">Вы используете демо-версию</div>
            <div className="sf-demo-banner__text">
              Получите полный доступ ко всем задачам и сохраняйте результаты обучения.
            </div>
            <button
              type="button"
              className="sf-demo-banner__button"
              onClick={() => setShowPaymentModal(true)}
            >
              Получить полный доступ
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M4 10h11M11 6l4 4-4 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        </div>
      )}

      {showPaymentModal && (
        <PaymentModal
          courses={allCourses}
          onClose={() => setShowPaymentModal(false)}
        />
      )}
    </div>
  );
}
