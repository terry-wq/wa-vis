import React from 'react';
import { Check, CheckCheck } from 'lucide-react';
import { ReceiptState } from '../types/archive';

interface ReceiptIconProps {
  state: ReceiptState;
  className?: string;
}

export const ReceiptIcon: React.FC<ReceiptIconProps> = ({ state, className = '' }) => {
  if (state === 'unknown') {
    return null;
  }
  if (state === 'sent') {
    return (
      <span title="Enviado" className={`inline-flex items-center text-slate-400 dark:text-slate-500 ${className}`}>
        <Check className="w-3.5 h-3.5" strokeWidth={2.2} />
      </span>
    );
  }
  if (state === 'delivered') {
    return (
      <span title="Entregado" className={`inline-flex items-center text-slate-400 dark:text-slate-500 ${className}`}>
        <CheckCheck className="w-3.5 h-3.5" strokeWidth={2.2} />
      </span>
    );
  }
  return (
    <span title="Leído" className={`inline-flex items-center text-emerald-600 dark:text-emerald-400 ${className}`}>
      <CheckCheck className="w-3.5 h-3.5" strokeWidth={2.2} />
    </span>
  );
};
