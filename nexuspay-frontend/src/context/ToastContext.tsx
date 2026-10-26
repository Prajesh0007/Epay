import { createContext, useContext, useState, useCallback } from 'react';
import type { ReactNode } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: (string | undefined | null | false)[]) {
  return twMerge(clsx(inputs));
}

type ToastType = 'success' | 'error' | 'info';

interface Toast {
  id: string;
  message: string;
  type: ToastType;
}

interface ToastContextType {
  addToast: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = useCallback((message: string, type: ToastType = 'info') => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev, { id, message, type }]);

    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  return (
    <ToastContext.Provider value={{ addToast }}>
      {children}
      <div className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 pointer-events-none">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={cn(
              'px-md py-sm rounded border shadow-lg transition-all transform flex items-center gap-xs font-body-sm text-body-sm pointer-events-auto',
              toast.type === 'success' && 'bg-[#e6f4ea] text-[#137333] border-[#ceead6]',
              toast.type === 'error' && 'bg-error-container text-on-error-container border-error',
              toast.type === 'info' && 'bg-surface-container-high text-on-surface border-outline-variant'
            )}
          >
            {toast.type === 'success' && <span className="material-symbols-outlined text-[18px]">check_circle</span>}
            {toast.type === 'error' && <span className="material-symbols-outlined text-[18px]">error</span>}
            {toast.type === 'info' && <span className="material-symbols-outlined text-[18px]">info</span>}
            {toast.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (context === undefined) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
}
