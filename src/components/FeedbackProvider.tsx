import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import {
  ConfirmOptions,
  FeedbackContext,
  FeedbackContextValue,
  ToastType,
} from './feedbackContext';

interface ToastItem {
  id: string;
  type: ToastType;
  title?: string;
  message: string;
}

export const FeedbackProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<
    (ConfirmOptions & { resolve: (value: boolean) => void }) | null
  >(null);
  const [typedConfirm, setTypedConfirm] = useState('');
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (type: ToastType, message: string, title?: string) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, title, message }]);

      const duration = type === 'error' || type === 'warning' ? 6000 : 4000;
      const timer = setTimeout(() => {
        dismissToast(id);
      }, duration);
      timersRef.current.set(id, timer);
    },
    [dismissToast]
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const confirmDialog = useCallback((options: ConfirmOptions) => {
    setTypedConfirm('');
    return new Promise<boolean>((resolve) => {
      setConfirmState({ ...options, resolve });
    });
  }, []);

  const closeConfirm = useCallback(
    (result: boolean) => {
      setConfirmState((prev) => {
        if (prev) prev.resolve(result);
        return null;
      });
      setTypedConfirm('');
    },
    []
  );

  useEffect(() => {
    if (!confirmState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeConfirm(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmState, closeConfirm]);

  const value = useMemo<FeedbackContextValue>(
    () => ({
      toast: {
        success: (message, title) => pushToast('success', message, title),
        error: (message, title) => pushToast('error', message, title),
        warning: (message, title) => pushToast('warning', message, title),
        info: (message, title) => pushToast('info', message, title),
      },
      confirmDialog,
    }),
    [pushToast, confirmDialog]
  );

  const canConfirmTyped =
    !confirmState?.requireTypedText ||
    typedConfirm.trim() === confirmState.requireTypedText.trim();

  return (
    <FeedbackContext.Provider value={value}>
      {children}

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div
          className="fixed top-4 right-4 left-4 sm:left-auto sm:w-96 z-[100] flex flex-col gap-2 pointer-events-none"
          aria-live="polite"
          aria-relevant="additions"
        >
          {toasts.map((t) => {
            const styles =
              t.type === 'success'
                ? 'border-emerald-500/40 bg-slate-900/95 text-emerald-100 shadow-emerald-950/50'
                : t.type === 'error'
                ? 'border-rose-500/40 bg-slate-900/95 text-rose-100 shadow-rose-950/50'
                : t.type === 'warning'
                ? 'border-amber-500/40 bg-slate-900/95 text-amber-100 shadow-amber-950/50'
                : 'border-sky-500/40 bg-slate-900/95 text-sky-100 shadow-sky-950/50';

            const Icon =
              t.type === 'success'
                ? CheckCircle2
                : t.type === 'error'
                ? XCircle
                : t.type === 'warning'
                ? AlertTriangle
                : Info;

            const iconColor =
              t.type === 'success'
                ? 'text-emerald-400'
                : t.type === 'error'
                ? 'text-rose-400'
                : t.type === 'warning'
                ? 'text-amber-400'
                : 'text-sky-400';

            return (
              <div
                key={t.id}
                role={t.type === 'error' ? 'alert' : 'status'}
                className={`pointer-events-auto rounded-2xl border backdrop-blur-xl p-3.5 shadow-2xl flex items-start gap-2.5 animate-in fade-in slide-in-from-top-2 duration-200 ${styles}`}
              >
                <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
                <div className="flex-1 min-w-0 text-xs leading-relaxed">
                  {t.title && <div className="font-bold text-white mb-0.5">{t.title}</div>}
                  <div className="whitespace-pre-line break-words text-slate-200">{t.message}</div>
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  className="p-0.5 text-slate-400 hover:text-white shrink-0"
                  aria-label="Dismiss notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmState && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
          onClick={() => closeConfirm(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl glass-panel border border-white/10 p-5 sm:p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div
                className={`p-2.5 rounded-2xl border shrink-0 ${
                  confirmState.tone === 'danger'
                    ? 'bg-rose-500/15 border-rose-500/30 text-rose-400'
                    : 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0 space-y-1">
                <h3 id="confirm-dialog-title" className="text-sm font-black text-white">
                  {confirmState.title}
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                  {confirmState.message}
                </p>
              </div>
            </div>

            {confirmState.requireTypedText && (
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-400">
                  Type <span className="text-white font-mono">{confirmState.requireTypedText}</span> to confirm:
                </label>
                <input
                  type="text"
                  autoFocus
                  value={typedConfirm}
                  onChange={(e) => setTypedConfirm(e.target.value)}
                  placeholder={confirmState.requireTypedText}
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white focus:outline-none focus:border-rose-400 font-mono"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => closeConfirm(false)}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-xs font-bold text-slate-200 transition-all"
              >
                {confirmState.cancelLabel || 'Cancel'}
              </button>
              <button
                type="button"
                disabled={!canConfirmTyped}
                onClick={() => closeConfirm(true)}
                className={`px-4 py-2.5 rounded-xl text-xs font-black transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed ${
                  confirmState.tone === 'danger'
                    ? 'bg-rose-500 hover:bg-rose-400 text-white shadow-lg shadow-rose-500/20'
                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-lg shadow-amber-500/20'
                }`}
              >
                {confirmState.confirmLabel || 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </FeedbackContext.Provider>
  );
};
