import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Trash2,
  X,
} from 'lucide-react';
import { ArchivedStatus } from '../types/archive';
import { formatDateTime, formatTime } from '../utils/formatters';
import { Avatar } from './Avatar';

interface StatusesViewProps {
  statuses: ArchivedStatus[];
}

type StatusFilter = 'all' | 'image' | 'text' | 'deleted';

export const StatusesView: React.FC<StatusesViewProps> = ({ statuses }) => {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [showJson, setShowJson] = useState(false);

  const filtered = useMemo(() => {
    return statuses.filter((s) => {
      if (filter === 'image') return s.kind === 'image';
      if (filter === 'text') return s.kind === 'text';
      if (filter === 'deleted') return s.deleted_early;
      return true;
    });
  }, [statuses, filter]);

  useEffect(() => {
    if (activeIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveIndex(null);
      if (e.key === 'ArrowRight') {
        setActiveIndex((prev) =>
          prev === null ? null : (prev + 1) % filtered.length
        );
      }
      if (e.key === 'ArrowLeft') {
        setActiveIndex((prev) =>
          prev === null ? null : (prev - 1 + filtered.length) % filtered.length
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, filtered.length]);

  const activeStatus = activeIndex !== null ? filtered[activeIndex] : null;
  const earlyDeletedCount = statuses.filter((s) => s.deleted_early).length;

  return (
    <div className="flex-1 h-full overflow-y-auto slim-scroll bg-[#f4f7f5] dark:bg-[#0b1110] pb-24 md:pb-10">
      <div className="max-w-6xl mx-auto px-5 sm:px-8 lg:px-10 py-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#dde5e0] dark:border-[#1f2d29]">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
              Estados almacenados
            </h1>
            <p className="mt-1.5 text-sm text-[#4a5d56] dark:text-[#8ca39b]">
              {statuses.length} capturas archivadas antes de expirar
              {earlyDeletedCount > 0
                ? ` · ${earlyDeletedCount} eliminados anticipadamente por su autor`
                : ''}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Filtrar estados"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#e8efeb] dark:bg-[#141f1c] self-start"
          >
            {(
              [
                ['all', 'Todos'],
                ['image', 'Imágenes'],
                ['text', 'Texto'],
                ['deleted', 'Eliminados'],
              ] as Array<[StatusFilter, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={filter === id}
                type="button"
                onClick={() => {
                  setFilter(id);
                  setActiveIndex(null);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  filter === id
                    ? 'bg-white dark:bg-[#21312c] text-[#10201b] dark:text-[#eaf2ef] shadow-xs'
                    : 'text-[#52665f] dark:text-[#89a098] hover:text-[#10201b] dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="py-20 text-center">
            <p className="text-sm font-medium">No hay estados en esta categoría</p>
            <p className="mt-1 text-xs text-[#5c716a] dark:text-[#849b93]">
              Prueba otra pestaña o importa un respaldo que incluya la colección statuses.
            </p>
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filtered.map((status, idx) => (
              <article
                key={status.id}
                className="group rounded-2xl overflow-hidden bg-white dark:bg-[#111917] border border-[#dde5e0] dark:border-[#1f2d29] flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveIndex(idx);
                    setShowJson(false);
                  }}
                  className="relative aspect-[4/3] w-full overflow-hidden text-left cursor-pointer"
                >
                  {status.kind === 'image' && status.media_url ? (
                    <>
                      <img
                        src={status.media_url}
                        alt={status.text}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                      <p className="absolute bottom-3 left-3.5 right-3.5 text-sm text-white leading-snug line-clamp-2">
                        {status.text}
                      </p>
                    </>
                  ) : (
                    <div
                      style={{ backgroundColor: status.background_hex ?? '#0D5C48' }}
                      className="w-full h-full p-6 flex items-center justify-center text-center"
                    >
                      <p className="font-display text-lg font-medium text-white leading-snug line-clamp-4">
                        {status.text}
                      </p>
                    </div>
                  )}
                </button>

                <div className="p-4 flex items-start gap-3">
                  <Avatar
                    name={status.contact_name}
                    src={status.avatar_url}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-sm font-semibold truncate">
                        {status.contact_name}
                      </h3>
                      <span className="text-[11px] font-mono tabular-nums text-[#5c716a] dark:text-[#849b93] shrink-0">
                        {formatTime(status.posted_at)}
                      </span>
                    </div>

                    <div className="mt-1 flex items-center gap-2 text-[11.5px] text-[#52665f] dark:text-[#89a098] font-mono tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Eye className="w-3 h-3" />
                        {status.view_count}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{status.kind === 'image' ? 'Imagen' : 'Texto'}</span>
                    </div>

                    {status.deleted_early && status.deleted_at && (
                      <p className="mt-2 inline-flex items-center gap-1 text-[11.5px] font-medium text-rose-700 dark:text-rose-400">
                        <Trash2 className="w-3 h-3 shrink-0" />
                        <span>Eliminado a las {formatTime(status.deleted_at)}</span>
                      </p>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Modal visor de estado */}
      {activeStatus && activeIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Estado de ${activeStatus.contact_name}`}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActiveIndex(null)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl overflow-hidden bg-[#101816] border border-white/10 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar
                  name={activeStatus.contact_name}
                  src={activeStatus.avatar_url}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">
                    {activeStatus.contact_name}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-white/65">
                    Publicado {formatDateTime(activeStatus.posted_at)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowJson((p) => !p)}
                  className="px-2.5 py-1.5 text-xs rounded-md bg-white/10 hover:bg-white/20 cursor-pointer"
                >
                  {showJson ? 'Ver estado' : 'JSON'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveIndex(null)}
                  aria-label="Cerrar estado"
                  className="p-2 rounded-md hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {showJson ? (
              <pre className="p-5 text-xs font-mono text-emerald-200 overflow-x-auto max-h-[60vh] slim-scroll">
                {JSON.stringify(activeStatus, null, 2)}
              </pre>
            ) : (
              <div className="relative">
                {activeStatus.kind === 'image' && activeStatus.media_url ? (
                  <img
                    src={activeStatus.media_url}
                    alt={activeStatus.text}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-[58vh] object-contain bg-black"
                  />
                ) : (
                  <div
                    style={{ backgroundColor: activeStatus.background_hex ?? '#0D5C48' }}
                    className="h-[340px] px-10 flex items-center justify-center text-center"
                  >
                    <p className="font-display text-2xl font-medium leading-snug">
                      {activeStatus.text}
                    </p>
                  </div>
                )}

                {filtered.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveIndex(
                          (activeIndex - 1 + filtered.length) % filtered.length
                        )
                      }
                      aria-label="Estado anterior"
                      className="absolute left-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/55 hover:bg-black/80 cursor-pointer"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveIndex((activeIndex + 1) % filtered.length)
                      }
                      aria-label="Siguiente estado"
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/55 hover:bg-black/80 cursor-pointer"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  </>
                )}
              </div>
            )}

            <div className="px-5 py-4 border-t border-white/10 space-y-2">
              {activeStatus.kind === 'image' && (
                <p className="text-sm text-white/90">{activeStatus.text}</p>
              )}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] font-mono tabular-nums text-white/65">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  Capturado {formatDateTime(activeStatus.captured_at)}
                </span>
                <span>{activeStatus.view_count} vistas</span>
                <span className="truncate">{activeStatus.storage_path}</span>
              </div>
              {activeStatus.deleted_early && activeStatus.deleted_at && (
                <p className="text-xs text-rose-300 inline-flex items-center gap-1.5">
                  <Trash2 className="w-3.5 h-3.5" />
                  El autor eliminó este estado antes de expirar ({formatDateTime(activeStatus.deleted_at)}).
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
