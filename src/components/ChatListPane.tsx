import React, { useState } from 'react';
import {
  FilePenLine,
  History,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ArchiveChat } from '../types/archive';
import { formatShortDate, formatTime } from '../utils/formatters';
import { useInfiniteSentinel } from '../hooks/useInfiniteSentinel';
import { Avatar } from './Avatar';
import { ReceiptIcon } from './ReceiptIcon';

export type ChatFilter = 'all' | 'edited' | 'deleted' | 'groups';

interface ChatListPaneProps {
  chats: ArchiveChat[];
  totalChats?: number;
  hasMore?: boolean;
  loading?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  selectedChatId: string | null;
  onSelectChat: (chatId: string) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  filter: ChatFilter;
  onFilterChange: (f: ChatFilter) => void;
  sourceLabel: string;
  auditCount?: number;
  onOpenAudit?: () => void;
  onOpenSourceConfig?: () => void;
}

const FILTERS: Array<{ id: ChatFilter; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'edited', label: 'Editados' },
  { id: 'deleted', label: 'Eliminados' },
  { id: 'groups', label: 'Grupos' },
];

function getLastPreview(chat: ArchiveChat): string {
  const last =
    chat.last_message ?? chat.messages[chat.messages.length - 1] ?? null;
  if (!last) return 'Sin mensajes almacenados';
  const prefix = last.from_me
    ? 'Tú: '
    : chat.is_group && last.sender_name
    ? `${last.sender_name}: `
    : '';

  if (last.is_deleted) {
    return last.revocation?.preserved_text
      ? `${prefix}Eliminado: ${last.revocation.preserved_text}`
      : `${prefix}Mensaje eliminado (preservado)`;
  }
  if (last.kind === 'video') {
    return `${prefix}Video · ${last.media?.caption ?? last.media?.filename ?? 'Video'}`;
  }
  if (last.kind === 'image') {
    return `${prefix}Foto · ${last.media?.caption ?? last.media?.filename ?? 'Imagen'}`;
  }
  if (last.kind === 'sticker') {
    return `${prefix}Sticker`;
  }
  if (last.kind === 'view_once') {
    return `${prefix}Ver una sola vez`;
  }
  if (last.kind === 'audio') return `${prefix}Nota de voz`;
  if (last.kind === 'document') {
    return `${prefix}Documento · ${last.media?.filename ?? 'Archivo'}`;
  }
  if (last.kind === 'location') {
    return `${prefix}Ubicación · ${last.location?.label ?? 'Coordenadas'}`;
  }
  return `${prefix}${last.text || 'Mensaje sin texto'}`;
}

function getTimeLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return formatTime(iso);
  const diffDays = Math.floor((now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays === 1) return 'Ayer';
  return formatShortDate(iso);
}

export const ChatListPane: React.FC<ChatListPaneProps> = ({
  chats,
  totalChats,
  hasMore = false,
  loading = false,
  loadingMore = false,
  onLoadMore,
  selectedChatId,
  onSelectChat,
  searchQuery,
  onSearchChange,
  filter,
  onFilterChange,
  sourceLabel,
  auditCount = 0,
  onOpenAudit,
  onOpenSourceConfig,
}) => {
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);

  const sentinelRef = useInfiniteSentinel<HTMLDivElement>({
    hasMore: Boolean(hasMore && onLoadMore),
    loading: loading || loadingMore,
    onLoadMore: () => onLoadMore?.(),
    root: scrollRoot,
    rootMargin: '220px',
  });

  const displayTotal = totalChats ?? chats.length;

  return (
    <section
      aria-label="Lista de conversaciones"
      className="flex flex-col h-full w-full md:w-[332px] lg:w-[356px] shrink-0 bg-white dark:bg-[#111917] border-r border-[#dde5e0] dark:border-[#1f2d29]"
    >
      {/* Cabecera */}
      <div className="px-4 pt-5 pb-3 border-b border-[#eaf0ec] dark:border-[#1b2723]">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-display text-xl font-semibold tracking-tight text-[#10201b] dark:text-[#eaf2ef]">
            Chats
          </h1>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenAudit && auditCount > 0 && (
              <button
                type="button"
                onClick={onOpenAudit}
                title="Ver resumen global de ediciones y eliminaciones"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-[#0a5e49] dark:text-[#5ad6b2] bg-[#e9f4f0] dark:bg-[#152e27] hover:bg-[#dceee7] dark:hover:bg-[#1b3a31] transition-colors cursor-pointer whitespace-nowrap"
              >
                <History className="w-3 h-3" />
                <span>Cambios ({auditCount})</span>
              </button>
            )}
            <span className="text-[11px] font-mono tabular-nums text-[#5c716a] dark:text-[#849b93]">
              {hasMore ? `${chats.length}/${displayTotal}` : displayTotal}
            </span>
          </div>
        </div>
        {onOpenSourceConfig ? (
          <button
            type="button"
            onClick={onOpenSourceConfig}
            title="Cambiar base de datos o carpeta data"
            className="mt-0.5 text-[12px] text-[#0d7a5f] dark:text-[#44cfab] hover:underline truncate max-w-full text-left cursor-pointer"
          >
            {sourceLabel}
          </button>
        ) : (
          <p className="mt-0.5 text-[12px] text-[#5c716a] dark:text-[#849b93] truncate">
            {sourceLabel}
          </p>
        )}

        {/* Búsqueda global (incluye texto original editado y eliminado) */}
        <div className="relative mt-3.5">
          <Search className="w-4 h-4 text-[#6d827a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Buscar chat, texto u original..."
            className="w-full h-9 pl-9 pr-8 rounded-lg bg-[#f3f6f4] dark:bg-[#16211e] border border-transparent focus:border-[#0d7a5f] dark:focus:border-[#2fb892] text-sm text-[#10201b] dark:text-[#eaf2ef] placeholder:text-[#758a82] focus:outline-none transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Limpiar búsqueda"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#6d827a] hover:text-[#10201b] dark:hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filtros segmentados interactivos */}
        <div
          role="tablist"
          aria-label="Filtrar conversaciones"
          className="mt-3 flex items-center gap-1 p-1 rounded-lg bg-[#f1f5f3] dark:bg-[#15201d]"
        >
          {FILTERS.map((f) => {
            const active = filter === f.id;
            return (
              <button
                key={f.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => onFilterChange(f.id)}
                className={`flex-1 py-1.5 px-1.5 text-[11.5px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-[#21312c] text-[#10201b] dark:text-[#eaf2ef] shadow-xs'
                    : 'text-[#52665f] dark:text-[#89a098] hover:text-[#10201b] dark:hover:text-white'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Listado con infinite scroll */}
      <div
        ref={setScrollRoot}
        className="flex-1 overflow-y-auto slim-scroll pb-20 md:pb-4"
      >
        {loading && chats.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[#5c716a] dark:text-[#849b93]">
            <Loader2 className="w-5 h-5 animate-spin text-[#0d7a5f] dark:text-[#44cfab]" />
            <span>Cargando chats recientes...</span>
          </div>
        ) : chats.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-[#283c36] dark:text-[#c7dad3]">
              Sin coincidencias
            </p>
            <p className="mt-1 text-xs text-[#5c716a] dark:text-[#849b93]">
              Ninguna conversación coincide con el filtro o búsqueda actual.
            </p>
            <button
              type="button"
              onClick={() => {
                onSearchChange('');
                onFilterChange('all');
              }}
              className="mt-4 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#cfd9d3] dark:border-[#24342f] text-[#10201b] dark:text-[#eaf2ef] hover:bg-[#f2f6f4] dark:hover:bg-[#1a2622] cursor-pointer"
            >
              Restablecer filtros
            </button>
          </div>
        ) : (
          <>
            <ul className="divide-y divide-[#eff3f1] dark:divide-[#192420]">
              {chats.map((chat) => {
                const selected = chat.id === selectedChatId;
                const msgCount = chat.message_count ?? chat.messages.length;
                const editedCount =
                  chat.edited_count ??
                  chat.messages.filter((m) => m.is_edited).length;
                const deletedCount =
                  chat.deleted_count ??
                  chat.messages.filter((m) => m.is_deleted).length;
                const lastMsg =
                  chat.last_message ??
                  chat.messages[chat.messages.length - 1];

                return (
                  <li key={chat.id}>
                    <button
                      type="button"
                      onClick={() => onSelectChat(chat.id)}
                      className={`w-full text-left px-4 py-3.5 flex items-start gap-3 transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#eaf3ef] dark:bg-[#162823]'
                          : 'hover:bg-[#f6f9f7] dark:hover:bg-[#15201d]'
                      }`}
                    >
                      <Avatar
                        name={chat.name}
                        src={chat.avatar_url}
                        isGroup={chat.is_group}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span
                            className={`text-sm font-semibold truncate ${
                              selected
                                ? 'text-[#084737] dark:text-[#eaf7f2]'
                                : 'text-[#10201b] dark:text-[#eaf2ef]'
                            }`}
                          >
                            {chat.name}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-[#637870] dark:text-[#849b93] shrink-0">
                            {getTimeLabel(chat.last_activity)}
                          </span>
                        </div>

                        <p
                          className={`mt-1 text-[12.5px] flex items-center gap-1 min-w-0 ${
                            lastMsg?.is_deleted
                              ? 'text-rose-700/85 dark:text-rose-300/85 italic'
                              : 'text-[#52665f] dark:text-[#91a8a0]'
                          }`}
                        >
                          {lastMsg?.from_me &&
                            lastMsg.receipts?.state &&
                            lastMsg.receipts.state !== 'unknown' && (
                              <ReceiptIcon
                                state={lastMsg.receipts.state}
                                className="shrink-0"
                              />
                            )}
                          <span className="truncate">{getLastPreview(chat)}</span>
                        </p>

                        {/* Metadata limpia sin pills */}
                        <div className="mt-1.5 flex items-center gap-2 text-[11px] text-[#637870] dark:text-[#80978f] font-mono tabular-nums">
                          <span>{msgCount} msgs</span>
                          {editedCount > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                                <FilePenLine className="w-3 h-3" />
                                {editedCount} edit.
                              </span>
                            </>
                          )}
                          {deletedCount > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400">
                                <Trash2 className="w-3 h-3" />
                                {deletedCount} elim.
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>

            {hasMore && (
              <div
                ref={sentinelRef}
                className="py-4 flex items-center justify-center gap-2 text-xs text-[#5c716a] dark:text-[#849b93]"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0d7a5f] dark:text-[#44cfab]" />
                    <span>Cargando chats anteriores...</span>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => onLoadMore?.()}
                    className="text-[#0d7a5f] dark:text-[#44cfab] hover:underline cursor-pointer"
                  >
                    Cargar más chats ({displayTotal - chats.length} restantes)
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
};
