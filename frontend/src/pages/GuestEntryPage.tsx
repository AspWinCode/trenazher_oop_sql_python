import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { authApi } from '../api';
import { useAuthStore } from '../store/auth';

export default function GuestEntryPage() {
  const setAuth = useAuthStore((state) => state.setAuth);
  const navigate = useNavigate();
  const started = useRef(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const enterAsGuest = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await authApi.guestLogin();
      setAuth(data.token, data.refresh_token, data.user);
      navigate('/courses', { replace: true });
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Не удалось войти в демо-режим. Попробуйте ещё раз.');
    } finally {
      setLoading(false);
    }
  }, [navigate, setAuth]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void enterAsGuest();
  }, [enterAsGuest]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-surface-50 p-4">
      <div className="card max-w-md w-full text-center">
        {loading ? (
          <>
            <div className="w-10 h-10 mx-auto mb-4 border-2 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
            <p className="text-surface-500">Входим в демо-режим…</p>
          </>
        ) : (
          <>
            <h1 className="text-xl font-semibold text-dark-900">Демо-режим недоступен</h1>
            <p className="text-sm text-surface-500 mt-2">{error}</p>
            <button type="button" className="btn-primary w-full mt-5" onClick={() => void enterAsGuest()}>
              Попробовать ещё раз
            </button>
            <Link to="/login" className="inline-block text-sm text-primary-600 hover:underline mt-4">
              Перейти ко входу
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
