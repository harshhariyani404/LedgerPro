import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export default function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-2xl',
  footer = null,
}) {
  const backdropPressRef = useRef(false);

  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      onMouseDown={(e) => {
        backdropPressRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdropPressRef.current && e.target === e.currentTarget) {
          onClose?.();
        }
        backdropPressRef.current = false;
      }}
      className="fixed inset-0 !mt-0 z-50 flex items-center justify-center p-4 bg-[#091510]/55 backdrop-blur-sm"
    >
      <div
        className={`w-full ${maxWidth} bg-white dark:bg-[#0F2419] rounded-3xl shadow-2xl border border-[#8FBC8F]/45 dark:border-[#1E3A2B] flex flex-col max-h-[92vh] overflow-hidden`}
      >
        <div className="flex items-start justify-between px-6 py-4 bg-[#F0FFF0]/65 dark:bg-[#142D20] border-b border-[#8FBC8F]/35 dark:border-[#1E3A2B]">
          <div>
            <h3 className="text-lg font-bold tracking-tight text-[#1E5638] dark:text-white">
              {title}
            </h3>
            {subtitle && (
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-[#2E8B57] dark:hover:text-white hover:bg-white dark:hover:bg-[#1E3A2B] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto flex-1">{children}</div>
        {footer && (
          <div className="px-6 py-4 border-t border-[#8FBC8F]/35 dark:border-[#1E3A2B] bg-[#F0FFF0]/45 dark:bg-[#142D20] flex items-center justify-end gap-3">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
