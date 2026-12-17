import { Link } from 'react-router-dom';
import { taskAccessMessage } from '../services/taskAccess';

export default function TaskAccessNotice({
  status,
  isGuest,
  fullHeight = false,
}: {
  status: number | null;
  isGuest: boolean;
  fullHeight?: boolean;
}) {
  const { text, next } = taskAccessMessage(status, isGuest);
  return (
    <div role="status" className={`text-center px-6 py-12 ${fullHeight ? 'flex h-full flex-col items-center justify-center' : ''}`}>
      <p className="font-medium text-dark-800">{text}</p>
      <p className="mt-2 text-sm text-surface-500">{next}</p>
      <Link to="/courses" className="btn-secondary mt-4 inline-flex">К списку курсов</Link>
    </div>
  );
}
