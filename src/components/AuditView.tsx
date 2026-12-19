import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Download,
  FilePenLine,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { AuditEvent } from '../types/archive';
import { downloadTextFile, formatDateTime } from '../utils/formatters';
import { useInfiniteSentinel } from '../hooks/useInfiniteSentinel';
import { DiffText } from './DiffText';

interface AuditViewProps {
  events: AuditEvent[];
  authToken?: string | null;
  serverPaged?: boolean;
  onJumpToEvent: (chatId: string, messageId: string) => void;
}

type EventFilter = 'all' | 'edited' | 'deleted';

const AUDIT_PAGE_SIZE = 30;

export const AuditView: React.FC<AuditViewProps> = ({
  events,
  authToken = null,
  serverPaged = false,
  onJumpToEvent,
}) => {
  const [filter, setFilter] = useState<EventFilter>('all');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  // Paginación servidor
  const [srvEvents, setSrvEvents] = useState<AuditEvent[]>([]);
  const [srvTotal, setSrvTotal] = useState(0);
  const [srvEditedTotal, setSrvEditedTotal] = useState(0);
  const [srvDeletedTotal, setSrvDeletedTotal] = useState(0);
  const [srvHasMore, setSrvHasMore] = useState(false);
  const [srvOffset, setSrvOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Paginación local
  const [localLimit, setLocalLimit] = useState(AUDIT_PAGE_SIZE);
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => window.clearTimeout(t);
  }, [query]);

  const localFilteredAll = useMemo(() => {
    if (serverPaged) return [];
    const q = debouncedQuery.toLowerCase();
    return events
      .filter((ev) => {
        if (filter !== 'all' && ev.type !== filter) return false;
        if (!q) return true;
        return (
          ev.chat_name.toLowerCase().includes(q) ||
          ev.sender_name.toLowerCase().includes(q) ||
          ev.original_text.toLowerCase().includes(q) ||
          ev.current_text.toLowerCase().includes(q) ||
          ev.message_id.toLowerCase().includes(q)
        );
      })
      .sort(
        (a, b) =>
          new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );
  }, [serverPaged, events, filter, debouncedQuery]);

  useEffect(() => {
    setLocalLimit(AUDIT_PAGE_SIZE);
    if (!serverPaged || !authToken) return;

    let cancelled = false;
    setLoading(true);
    setSrvEvents([]);
    setSrvOffset(0);
    setSrvHasMore(false);

    const params = new URLSearchParams({
      limit: String(AUDIT_PAGE_SIZE),
      offset: '0',
      type: filter,
      q: debouncedQuery,
    });

    fetch(`/api/audit?${params.toString()}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((r) => r.json())
      .then(
        (data: {
          events: AuditEvent[];
          total: number;
          editedTotal: number;
          deletedTotal: number;
          hasMore: boolean;
          nextOffset: number;
        }) => {
          if (cancelled) return;
          setSrvEvents(data.events ?? []);
          setSrvTotal(data.total ?? 0);
          setSrvEditedTotal(data.editedTotal ?? 0);
          setSrvDeletedTotal(data.deletedTotal ?? 0);
          setSrvHasMore(Boolean(data.hasMore));
          setSrvOffset(data.nextOffset ?? 0);
        }
      )
      .catch(() => {
        if (!cancelled) setSrvEvents([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [serverPaged, authToken, filter, debouncedQuery]);

  const loadMore = useCallback(() => {
    if (loading || loadingMore) return;
    if (!serverPaged || !authToken) {
      if (localLimit < localFilteredAll.length) {
        setLocalLimit((p) => p + AUDIT_PAGE_SIZE);
      }
      return;
    }
    if (!srvHasMore) return;

    setLoadingMore(true);
    const params = new URLSearchParams({
      limit: String(AUDIT_PAGE_SIZE),
      offset: String(srvOffset),
      type: filter,
      q: debouncedQuery,
    });

    fetch(`/api/audit?${params.toString()}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((r) => r.json())
      .then(
        (data: {
          events: AuditEvent[];
          total: number;
          hasMore: boolean;
          nextOffset: number;
        }) => {
          setSrvEvents((prev) => {
            const seen = new Set(prev.map((e) => e.id));
            return [...prev, ...(data.events ?? []).filter((e) => !seen.has(e.id))];
          });
          setSrvTotal(data.total ?? 0);
          setSrvHasMore(Boolean(data.hasMore));
          setSrvOffset(data.nextOffset ?? 0);
        }
      )
      .finally(() => setLoadingMore(false));
  }, [
    loading,
    loadingMore,
    serverPaged,
    authToken,
    localLimit,
    localFilteredAll.length,
    srvHasMore,
    srvOffset,
    filter,
    debouncedQuery,
  ]);

  const visibleEvents = serverPaged
    ? srvEvents
    : localFilteredAll.slice(0, localLimit);
  const hasMore = serverPaged
    ? srvHasMore
    : localLimit < localFilteredAll.length;
  const totalCount = serverPaged ? srvTotal : localFilteredAll.length;

  const editedTotal = serverPaged
    ? srvEditedTotal
    : events.filter((e) => e.type === 'edited').length;
  const deletedTotal = serverPaged
    ? srvDeletedTotal
    : events.filter((e) => e.type === 'deleted').length;

  const sentinelRef = useInfiniteSentinel<HTMLDivElement>({
    hasMore,
    loading: loading || loadingMore,
    onLoadMore: loadMore,
    root: scrollRoot,
  });

  const handleExportJson = () => {
    const payload = visibleEvents.map((e) => ({
      tipo: e.type,
      fecha_evento: e.timestamp,
      fecha_original: e.original_timestamp,
      chat: e.chat_name,
      remitente: e.sender_name,
      id_mensaje: e.message_id,
      versiones: e.version_count,
      texto_original: e.original_text,
      texto_actual: e.current_text,
    }));
    downloadTextFile(
      'archivo_wa_historial_cambios.json',
      JSON.stringify(payload, null, 2)
    );
  };

  const handleExportCsv = () => {
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const headers = [
      'Tipo',
      'Fecha evento',
      'Chat',
      'Remitente',
      'ID mensaje',
      'Versiones',
      'Texto original',
      'Texto actual',
    ];
    const rows = visibleEvents.map((e) => [
      e.type === 'edited' ? 'Editado' : 'Eliminado',
      e.timestamp,
      escape(e.chat_name),
      escape(e.sender_name),
      e.message_id,
      String(e.version_count),
      escape(e.original_text),
      escape(e.current_text),
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    downloadTextFile(
      'archivo_wa_historial_cambios.csv',
      csv,
      'text/csv;charset=utf-8'
    );
  };

  return (
    <div
      ref={setScrollRoot}
      className="flex-1 h-full overflow-y-auto slim-scroll bg-[#f4f7f5] dark:bg-[#0b1110] pb-24 md:pb-10"
    >
      <div className="max-w-6xl mx-auto px-5 sm:px-8 lg:px-10 py-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pb-6 border-b border-[#dde5e0] dark:border-[#1f2d29]">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
              Historial de ediciones y eliminaciones
            </h1>
            <p className="mt-1.5 text-sm text-[#4a5d56] dark:text-[#8ca39b] font-mono tabular-nums">
              {editedTotal + deletedTotal} eventos · {editedTotal} editados ·{' '}
              {deletedTotal} eliminados
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#cfd9d3] dark:border-[#24342f] bg-white dark:bg-[#111917] hover:bg-[#edf2ef] dark:hover:bg-[#1a2622] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar CSV
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#0d7a5f] hover:bg-[#0a634d] dark:bg-[#2fb892] dark:hover:bg-[#26a07e] text-white dark:text-[#081310] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar JSON
            </button>
          </div>
        </div>

        <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#6d827a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por contacto, chat, ID o texto original..."
              className="w-full h-10 pl-9 pr-8 rounded-lg bg-white dark:bg-[#111917] border border-[#d6e0da] dark:border-[#24342f] text-sm focus:outline-none focus:border-[#0d7a5f] dark:focus:border-[#2fb892]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#6d827a] hover:text-[#10201b] dark:hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Tipo de evento"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#e8efeb] dark:bg-[#141f1c] self-start sm:self-auto"
          >
            {(
              [
                ['all', 'Todos'],
                ['edited', 'Editados'],
                ['deleted', 'Eliminados'],
              ] as Array<[EventFilter, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={filter === id}
                type="button"
                onClick={() => setFilter(id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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

        <div className="mt-6 space-y-3.5">
          {loading && visibleEvents.length === 0 ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[#5c716a] dark:text-[#849b93]">
              <Loader2 className="w-5 h-5 animate-spin text-[#0d7a5f] dark:text-[#44cfab]" />
              <span>Cargando eventos recientes...</span>
            </div>
          ) : visibleEvents.length === 0 ? (
            <div className="py-16 text-center bg-white dark:bg-[#111917] rounded-2xl border border-[#dde5e0] dark:border-[#1f2d29]">
              <p className="text-sm font-medium">Sin eventos encontrados</p>
              <p className="mt-1 text-xs text-[#5c716a] dark:text-[#849b93]">
                Ajusta los filtros o limpia el texto de búsqueda.
              </p>
            </div>
          ) : (
            <>
              {visibleEvents.map((ev) => (
                <article
                  key={ev.id}
                  className="rounded-2xl bg-white dark:bg-[#111917] border border-[#dde5e0] dark:border-[#1f2d29] p-5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#eff3f1] dark:border-[#192420]">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                      <span
                        className={`inline-flex items-center gap-1.5 font-semibold ${
                          ev.type === 'deleted'
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {ev.type === 'deleted' ? (
                          <Trash2 className="w-3.5 h-3.5" />
                        ) : (
                          <FilePenLine className="w-3.5 h-3.5" />
                        )}
                        {ev.type === 'deleted'
                          ? 'Eliminado'
                          : `Editado (${ev.version_count} versiones)`}
                      </span>
                      <span aria-hidden="true" className="text-[#a0b0a9]">
                        ·
                      </span>
                      <span className="font-semibold text-[#10201b] dark:text-[#eaf2ef]">
                        {ev.chat_name}
                      </span>
                      <span aria-hidden="true" className="text-[#a0b0a9]">
                        ·
                      </span>
                      <span className="text-[#4a5d56] dark:text-[#96ada5]">
                        {ev.from_me ? 'Tú' : ev.sender_name}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-[11px] font-mono tabular-nums text-[#5c716a] dark:text-[#849b93]">
                        {ev.type === 'deleted' && !ev.message.revocation?.revoked_at
                          ? `Enviado ${formatDateTime(ev.original_timestamp)}`
                          : formatDateTime(ev.timestamp)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onJumpToEvent(ev.chat_id, ev.message_id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#0d7a5f] dark:text-[#44cfab] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <span>Ver en chat</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {ev.type === 'edited' ? (
                    <div className="mt-3.5 grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <p className="text-[11px] font-mono text-[#5c716a] dark:text-[#849b93] mb-1">
                          Texto original (v1)
                        </p>
                        <p className="text-sm leading-relaxed text-[#3a4f47] dark:text-[#c0d3cc] p-3 rounded-xl bg-[#f6f9f7] dark:bg-[#15201d]">
                          {ev.original_text}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] font-mono text-[#5c716a] dark:text-[#849b93] mb-1">
                          Comparativa final (v{ev.version_count})
                        </p>
                        <div className="text-sm leading-relaxed p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-900/40">
                          <DiffText
                            before={ev.original_text}
                            after={ev.current_text}
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3.5">
                      <p className="text-[11px] font-mono text-rose-700/80 dark:text-rose-400/90 mb-1">
                        Contenido recuperado antes de revocación
                      </p>
                      <p className="text-sm leading-relaxed p-3 rounded-xl bg-rose-50/80 dark:bg-rose-950/25 border border-rose-200/70 dark:border-rose-900/40">
                        {ev.original_text || 'Mensaje eliminado sin texto capturado.'}
                      </p>
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-[#637870] dark:text-[#80978f]">
                    <span>ID: {ev.message_id}</span>
                    <span aria-hidden="true">·</span>
                    <span>Origen: {ev.message.storage_source}</span>
                  </div>
                </article>
              ))}

              {hasMore && (
                <div
                  ref={sentinelRef}
                  className="py-5 flex items-center justify-center gap-2 text-xs text-[#5c716a] dark:text-[#849b93]"
                >
                  {loadingMore ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-[#0d7a5f] dark:text-[#44cfab]" />
                      <span>Cargando eventos anteriores...</span>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={loadMore}
                      className="px-4 py-1.5 rounded-lg border border-[#d6e0da] dark:border-[#24342f] bg-white dark:bg-[#111917] text-[#0d7a5f] dark:text-[#44cfab] cursor-pointer"
                    >
                      Cargar más ({totalCount - visibleEvents.length} restantes)
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
