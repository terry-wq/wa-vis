import React from 'react';
import { computeWordDiff } from '../utils/formatters';

interface DiffTextProps {
  before: string;
  after: string;
  className?: string;
}

export const DiffText: React.FC<DiffTextProps> = ({ before, after, className = '' }) => {
  const tokens = computeWordDiff(before, after);
  return (
    <span className={`leading-relaxed break-words ${className}`}>
      {tokens.map((token, idx) => {
        if (token.type === 'removed') {
          return (
            <del
              key={idx}
              className="bg-rose-500/12 text-rose-800 dark:bg-rose-400/20 dark:text-rose-200 line-through decoration-rose-500/70 rounded px-0.5"
            >
              {token.text}
            </del>
          );
        }
        if (token.type === 'added') {
          return (
            <ins
              key={idx}
              className="no-underline bg-emerald-500/14 text-emerald-900 dark:bg-emerald-400/20 dark:text-emerald-200 rounded px-0.5 font-medium"
            >
              {token.text}
            </ins>
          );
        }
        return <React.Fragment key={idx}>{token.text}</React.Fragment>;
      })}
    </span>
  );
};
