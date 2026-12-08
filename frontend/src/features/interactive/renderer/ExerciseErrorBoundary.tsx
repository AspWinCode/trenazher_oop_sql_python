import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  mechanic?: string | null;
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

/** Keeps one malformed legacy exercise from blanking the whole task page. */
export default class ExerciseErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Interactive exercise render failed', { error, info, mechanic: this.props.mechanic });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
          Не удалось отобразить это упражнение: его конфигурация неполная или повреждена. Вернитесь назад и сообщите об ошибке преподавателю.
        </div>
      );
    }
    return this.props.children;
  }
}
