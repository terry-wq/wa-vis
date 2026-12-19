import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  Lock,
  Search,
  X,
} from 'lucide-react';
import { ArchiveChat, ArchiveMessage, MediaGalleryItem } from '../types/archive';
import { dayKey, formatDayHeading } from '../utils/formatters';
import { useInfiniteSentinel } from '../hooks/useInfiniteSentinel';
import { Avatar } from './Avatar';
import { MessageBubble } from './MessageBubble';

interface ChatThreadPaneProps {
  chat: ArchiveChat;
  authToken?: string | null;
  serverPaged?: boolean;
  selectedMessageId: string | null;
  highlightedMessageId: string | null;
  onInspectMessage: (msg: ArchiveMessage) => void;
  onOpenChatInfo: () => void;
  onBackMobile: () => void;
  onHighlightMessage: (messageId: string | null) => void;
  onOpenImage: (url: string, caption: string) => void;
  onOpenGallery?: (items: MediaGalleryItem[], startIndex: number, chatId?: string) => void;
  onLoadedMessagesChange?: (messages: ArchiveMessage[]) => void;
}

const MESSAGES_PAGE_SIZE = 35;

export const ChatThreadPane: React.FC<ChatThreadPaneProps> = ({
  chat,
  authToken = null,
  serverPaged = false,
  selectedMessageId,
  highlightedMessageId,
  onInspectMessage,
  onOpenChatInfo,
  onBackMobile,
  onHighlightMessage,
  onOpenImage,
  onOpenGallery,
  onLoadedMessagesChange,
}) => {
  const [threadSearchOpen, setThreadSearchOpen] = useState(false);
  const [threadQuery, setThreadQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [eventFilter, setEventFilter] = useState<'all' | 'changes'>('all');
  const [eventCursor, setEventCursor] = useState(0);

  // Estado de paginación (siempre carga los más recientes primero)
  const [serverMessages, setServerMessages] = useState<ArchiveMessage[]>([]);
  const [serverTotal, setServerTotal] = useState(0);
  const [serverHasMore, setServerHasMore] = useState(false);
  const [serverOffset, setServerOffset] = useState(0);
  const [initialLoading, setInitialLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  // Paginación local cuando no hay modo servidor (.db importado o datos de ejemplo)
  const [localVisibleCount, setLocalVisibleCount] = useState(MESSAGES_PAGE_SIZE);

  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const prevScrollHeightRef = useRef<number | null>(null);
  const shouldScrollToBottomRef = useRef<boolean>(true);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const setContainerRef = useCallback((node: HTMLDivElement | null) => {
    scrollRef.current = node;
    setScrollRoot(node);
  }, []);

  // Debounce búsqueda dentro del hilo
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(threadQuery.trim()), 250);
    return () => window.clearTimeout(t);
  }, [threadQuery]);

  // Orden cronológico para modo local (siempre últimos primero al cortar)
  const localFilteredAll = useMemo(() => {
    if (serverPaged) return [];
    const q = debouncedQuery.toLowerCase();
    return chat.messages
      .filter((m) => {
        if (eventFilter === 'changes' && !m.is_edited && !m.is_deleted) return false;
        if (!q) return true;
        const inText = m.text.toLowerCase().includes(q);
        const inSender = m.sender_name.toLowerCase().includes(q);
        const inVersions = (m.versions ?? []).some((v) =>
          v.text.toLowerCase().includes(q)
        );
        const inDeleted = (m.revocation?.preserved_text ?? '')
          .toLowerCase()
          .includes(q);
        return inText || inSender || inVersions || inDeleted;
      })
      .sort(
        (a, b) =>
          new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );
  }, [serverPaged, chat.messages, debouncedQuery, eventFilter]);

  // Reinicia ventana al cambiar chat, filtro o búsqueda
  useEffect(() => {
    setEventCursor(0);
    shouldScrollToBottomRef.current = true;
    prevScrollHeightRef.current = null;
    setLocalVisibleCount(MESSAGES_PAGE_SIZE);

    if (!serverPaged || !authToken) return;

    let cancelled = false;
    setInitialLoading(true);
    setServerMessages([]);
    setServerHasMore(false);
    setServerOffset(0);

    const params = new URLSearchParams({
      limit: String(MESSAGES_PAGE_SIZE),
      offset: '0',
      filter: eventFilter,
      q: debouncedQuery,
    });

    fetch(
      `/api/chats/${encodeURIComponent(chat.id)}/messages?${params.toString()}`,
      { headers: { Authorization: `Bearer ${authToken}` } }
    )
      .then(async (res) => {
        if (!res.ok) throw new Error('Error cargando mensajes');
        return (await res.json()) as {
          messages: ArchiveMessage[];
          total: number;
          hasMore: boolean;
          nextOffset: number;
        };
      })
      .then((data) => {
        if (cancelled) return;
        setServerMessages(data.messages);
        setServerTotal(data.total);
        setServerHasMore(data.hasMore);
        setServerOffset(data.nextOffset);
      })
      .catch(() => {
        if (cancelled) return;
        setServerMessages([]);
        setServerTotal(0);
        setServerHasMore(false);
      })
      .finally(() => {
        if (!cancelled) setInitialLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [serverPaged, authToken, chat.id, eventFilter, debouncedQuery]);

  const visibleMessages = useMemo(() => {
    if (serverPaged) return serverMessages;
    const start = Math.max(0, localFilteredAll.length - localVisibleCount);
    return localFilteredAll.slice(start);
  }, [serverPaged, serverMessages, localFilteredAll, localVisibleCount]);

  useEffect(() => {
    onLoadedMessagesChange?.(visibleMessages);
  }, [visibleMessages, onLoadedMessagesChange]);

  const galleryItems = useMemo<MediaGalleryItem[]>(() => {
    const videoExtRe = /\.(mp4|m4v|webm|mov|3gp|mkv|avi)(\?|#|$)/i;
    const list: MediaGalleryItem[] = [];
    for (const m of visibleMessages) {
      if (m.is_deleted || !m.media?.url) continue;
      const isVid =
        m.kind === 'video' ||
        (m.kind === 'view_once' &&
          ((m.media.mime_type ?? '').toLowerCase().startsWith('video/') ||
            videoExtRe.test(m.media.filename ?? '') ||
            videoExtRe.test(m.media.storage_path ?? '')));
      const isImg =
        m.kind === 'image' ||
        m.kind === 'sticker' ||
        (m.kind === 'view_once' && !isVid);
      if (!isVid && !isImg) continue;
      list.push({
        id: m.id,
        type: isVid ? 'video' : 'image',
        url: m.media.url,
        caption: m.media.caption || (m.text ? m.text : undefined),
        filename: m.media.filename,
        senderName: m.from_me ? 'Tú' : m.sender_name,
        timestamp: m.timestamp,
        fechaLocal: m.fecha_local,
        sizeBytes: m.media.size_bytes > 0 ? m.media.size_bytes : undefined,
      });
    }
    return list;
  }, [visibleMessages]);

  const handleOpenMedia = useCallback(
    (msg: ArchiveMessage) => {
      if (!msg.media?.url) return;
      if (onOpenGallery && galleryItems.length > 0) {
        const idx = galleryItems.findIndex((item) => item.id === msg.id);
        if (idx !== -1) {
          onOpenGallery(galleryItems, idx, chat.id);
          return;
        }
      }
      onOpenImage(msg.media.url, msg.media.caption || msg.media.filename);
    },
    [onOpenGallery, galleryItems, chat.id, onOpenImage]
  );

  const totalCount = serverPaged ? serverTotal : localFilteredAll.length;
  const hasMoreOlder = serverPaged
    ? serverHasMore
    : localFilteredAll.length > localVisibleCount;

  const loadOlderMessages = useCallback(() => {
    if (!hasMoreOlder || loadingOlder || initialLoading) return;
    const container = scrollRef.current;
    if (container) {
      prevScrollHeightRef.current = container.scrollHeight;
    }

    if (!serverPaged || !authToken) {
      setLoadingOlder(true);
      window.setTimeout(() => {
        setLocalVisibleCount((prev) => prev + MESSAGES_PAGE_SIZE);
        setLoadingOlder(false);
      }, 60);
      return;
    }

    setLoadingOlder(true);
    const params = new URLSearchParams({
      limit: String(MESSAGES_PAGE_SIZE),
      offset: String(serverOffset),
      filter: eventFilter,
      q: debouncedQuery,
    });

    fetch(
      `/api/chats/${encodeURIComponent(chat.id)}/messages?${params.toString()}`,
      { headers: { Authorization: `Bearer ${authToken}` } }
    )
      .then(async (res) => {
        if (!res.ok) throw new Error('Error');
        return (await res.json()) as {
          messages: ArchiveMessage[];
          total: number;
          hasMore: boolean;
          nextOffset: number;
        };
      })
      .then((data) => {
        setServerMessages((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          const olderUnique = data.messages.filter((m) => !existingIds.has(m.id));
          return [...olderUnique, ...prev];
        });
        setServerTotal(data.total);
        setServerHasMore(data.hasMore);
        setServerOffset(data.nextOffset);
      })
      .catch(() => {
        // Conserva mensajes ya cargados si falla un lote
      })
      .finally(() => {
        setLoadingOlder(false);
      });
  }, [
    hasMoreOlder,
    loadingOlder,
    initialLoading,
    serverPaged,
    authToken,
    serverOffset,
    eventFilter,
    debouncedQuery,
    chat.id,
  ]);

  const topSentinelRef = useInfiniteSentinel<HTMLDivElement>({
    hasMore: hasMoreOlder && !initialLoading && !shouldScrollToBottomRef.current,
    loading: loadingOlder,
    onLoadMore: loadOlderMessages,
    root: scrollRoot,
    rootMargin: '160px',
  });

  // Auto-scroll inicial al mensaje MÁS RECIENTE (abajo) y preservación de posición al cargar anteriores arriba
  useLayoutEffect(() => {
    const container = scrollRef.current;
    if (!container) return;

    if (shouldScrollToBottomRef.current && visibleMessages.length > 0 && !initialLoading) {
      container.scrollTop = container.scrollHeight;
      shouldScrollToBottomRef.current = false;
      setShowScrollBottom(false);
      return;
    }

    if (prevScrollHeightRef.current !== null) {
      const delta = container.scrollHeight - prevScrollHeightRef.current;
      if (delta > 0) {
        container.scrollTop += delta;
      }
      prevScrollHeightRef.current = null;
    }
  }, [visibleMessages, initialLoading]);

  const handleScroll = () => {
    const container = scrollRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    setShowScrollBottom(distanceFromBottom > 260);
  };

  const scrollToLatest = () => {
    const container = scrollRef.current;
    if (!container) return;
    container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
  };

  const messageMap = useMemo(() => {
    const map = new Map<string, ArchiveMessage>();
    visibleMessages.forEach((m) => map.set(m.id, m));
    return map;
  }, [visibleMessages]);

  const changeMessages = useMemo(
    () => visibleMessages.filter((m) => m.is_edited || m.is_deleted),
    [visibleMessages]
  );

  const totalChangeCount =
    chat.edited_count !== undefined && chat.deleted_count !== undefined
      ? chat.edited_count + chat.deleted_count
      : changeMessages.length;

  const groupedByDay = useMemo(() => {
    const groups: Array<{ key: string; label: string; items: ArchiveMessage[] }> = [];
    visibleMessages.forEach((msg) => {
      const k = dayKey(msg.timestamp);
      const last = groups[groups.length - 1];
      if (last && last.key === k) {
        last.items.push(msg);
      } else {
        groups.push({
          key: k,
          label: formatDayHeading(msg.timestamp),
          items: [msg],
        });
      }
    });
    return groups;
  }, [visibleMessages]);

  useEffect(() => {
    if (!highlightedMessageId) return;
    const el = document.getElementById(`msg-${highlightedMessageId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedMessageId, chat.id]);

  const handleJumpChange = (direction: 'prev' | 'next') => {
    if (changeMessages.length === 0) return;
    const nextIdx =
      direction === 'next'
        ? (eventCursor + 1) % changeMessages.length
        : (eventCursor - 1 + changeMessages.length) % changeMessages.length;
    setEventCursor(nextIdx);
    const target = changeMessages[nextIdx];
    onHighlightMessage(target.id);
    window.setTimeout(() => {
      document
        .getElementById(`msg-${target.id}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 30);
  };

  const handleJumpToMessage = (messageId: string) => {
    setEventFilter('all');
    setThreadQuery('');
    onHighlightMessage(messageId);
    window.setTimeout(() => {
      document
        .getElementById(`msg-${messageId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 40);
  };

  const displayMsgCount = chat.message_count ?? chat.messages.length;

  return (
    <div className="relative flex flex-col flex-1 min-w-0 h-full chat-canvas-pattern">
      {/* Cabecera */}
      <header className="h-[68px] px-4 sm:px-6 bg-white/95 dark:bg-[#111917]/95 backdrop-blur-sm border-b border-[#dde5e0] dark:border-[#1f2d29] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackMobile}
            aria-label="Volver a conversaciones"
            className="md:hidden p-2 -ml-2 rounded-lg text-[#4a5d56] hover:bg-[#f2f6f4] dark:text-[#96ada5] dark:hover:bg-[#182420] cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={onOpenChatInfo}
            className="flex items-center gap-3 min-w-0 text-left cursor-pointer group"
          >
            <Avatar
              name={chat.name}
              src={chat.avatar_url}
              isGroup={chat.is_group}
              size="md"
            />
            <div className="min-w-0">
              <h2 className="font-display text-[16px] font-semibold leading-tight text-[#10201b] dark:text-[#eaf2ef] truncate group-hover:text-[#0d7a5f] dark:group-hover:text-[#44cfab] transition-colors">
                {chat.name}
              </h2>
              <p className="text-[12px] text-[#5c716a] dark:text-[#849b93] truncate font-mono tabular-nums">
                {chat.is_group
                  ? `${displayMsgCount} registros`
                  : `${chat.phone ?? chat.id} · ${displayMsgCount} registros`}
                {hasMoreOlder
                  ? ` · mostrando ${visibleMessages.length} recientes`
                  : ''}
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() =>
              setEventFilter((prev) => (prev === 'all' ? 'changes' : 'all'))
            }
            className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              eventFilter === 'changes'
                ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200'
                : 'text-[#4a5d56] dark:text-[#96ada5] hover:bg-[#eff4f1] dark:hover:bg-[#1a2622]'
            }`}
          >
            {eventFilter === 'changes'
              ? 'Solo cambios'
              : `Cambios (${totalChangeCount})`}
          </button>

          <button
            type="button"
            onClick={() => setThreadSearchOpen((prev) => !prev)}
            title="Buscar en esta conversación"
            aria-label="Buscar en esta conversación"
            className="p-2 rounded-lg text-[#4a5d56] dark:text-[#96ada5] hover:bg-[#eff4f1] dark:hover:bg-[#1a2622] transition-colors cursor-pointer"
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onOpenChatInfo}
            title="Información de la conversación"
            aria-label="Información de la conversación"
            className="p-2 rounded-lg text-[#4a5d56] dark:text-[#96ada5] hover:bg-[#eff4f1] dark:hover:bg-[#1a2622] transition-colors cursor-pointer"
          >
            <Info className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Barra desplegable de búsqueda en el hilo */}
      {threadSearchOpen && (
        <div className="px-4 sm:px-6 py-2.5 bg-white dark:bg-[#131d1a] border-b border-[#dde5e0] dark:border-[#1f2d29] flex items-center gap-2 shrink-0">
          <Search className="w-4 h-4 text-[#6d827a] shrink-0" />
          <input
            type="text"
            autoFocus
            value={threadQuery}
            onChange={(e) => setThreadQuery(e.target.value)}
            placeholder="Buscar texto actual, editado o eliminado..."
            className="flex-1 bg-transparent text-sm text-[#10201b] dark:text-[#eaf2ef] placeholder:text-[#758a82] focus:outline-none"
          />
          {threadQuery && (
            <span className="text-[11px] font-mono tabular-nums text-[#5c716a] dark:text-[#849b93] shrink-0">
              {totalCount} res.
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setThreadQuery('');
              setThreadSearchOpen(false);
            }}
            aria-label="Cerrar búsqueda"
            className="p-1 text-[#5c716a] hover:text-[#10201b] dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Stream de mensajes (arranca abajo en el MÁS RECIENTE; scroll arriba carga anteriores) */}
      <div
        ref={setContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto slim-scroll px-4 sm:px-6 lg:px-10 py-6 space-y-6"
      >
        {initialLoading ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-[#5c716a] dark:text-[#849b93]">
            <Loader2 className="w-5 h-5 animate-spin text-[#0d7a5f] dark:text-[#44cfab]" />
            <span>Cargando mensajes más recientes...</span>
          </div>
        ) : groupedByDay.length === 0 ? (
          <div className="py-16 text-center max-w-sm mx-auto">
            <p className="text-sm font-medium text-[#283c36] dark:text-[#c7dad3]">
              No hay mensajes que mostrar
            </p>
            <p className="mt-1 text-xs text-[#5c716a] dark:text-[#849b93]">
              Ajusta el filtro o la búsqueda para ver todos los registros de esta conversación.
            </p>
            <button
              type="button"
              onClick={() => {
                setThreadQuery('');
                setEventFilter('all');
              }}
              className="mt-4 px-3.5 py-2 text-xs font-medium rounded-lg bg-white dark:bg-[#172320] border border-[#d6e0da] dark:border-[#253631] cursor-pointer"
            >
              Mostrar todo el historial
            </button>
          </div>
        ) : (
          <>
            {/* Centinela superior para cargar mensajes más antiguos al hacer scroll arriba */}
            {hasMoreOlder ? (
              <div
                ref={topSentinelRef}
                className="py-2 flex items-center justify-center gap-2 text-xs text-[#5c716a] dark:text-[#849b93]"
              >
                {loadingOlder ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0d7a5f] dark:text-[#44cfab]" />
                    <span>Cargando mensajes anteriores...</span>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={loadOlderMessages}
                    className="px-3 py-1 rounded-md bg-white/80 dark:bg-[#172320]/90 border border-[#dde5e0] dark:border-[#23322d] text-[#0d7a5f] dark:text-[#44cfab] hover:bg-white dark:hover:bg-[#1c2b27] cursor-pointer"
                  >
                    Cargar mensajes anteriores ({totalCount - visibleMessages.length} más)
                  </button>
                )}
              </div>
            ) : (
              <p className="text-center text-[11px] font-mono text-[#6a7f77] dark:text-[#7e958d]">
                Inicio del historial registrado
              </p>
            )}

            {groupedByDay.map((group) => (
              <div key={group.key} className="space-y-3">
                <div className="flex justify-center">
                  <span className="px-3 py-1 rounded-md bg-white/85 dark:bg-[#172320]/90 border border-[#dde5e0] dark:border-[#23322d] text-[11px] font-medium text-[#4a5d56] dark:text-[#96ada5] capitalize">
                    {group.label}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {group.items.map((msg) => (
                    <MessageBubble
                      key={msg.id}
                      message={msg}
                      isGroup={chat.is_group}
                      isSelected={selectedMessageId === msg.id}
                      isHighlighted={highlightedMessageId === msg.id}
                      quotedMessage={
                        msg.quoted_message_id
                          ? messageMap.get(msg.quoted_message_id)
                          : undefined
                      }
                      onInspect={onInspectMessage}
                      onJumpToMessage={handleJumpToMessage}
                      onOpenImage={onOpenImage}
                      onOpenMedia={handleOpenMedia}
                    />
                  ))}
                </div>
              </div>
            ))}
          </>
        )}
      </div>

      {/* Botón flotante para volver al mensaje más reciente */}
      {showScrollBottom && (
        <button
          type="button"
          onClick={scrollToLatest}
          title="Ir al mensaje más reciente"
          aria-label="Ir al mensaje más reciente"
          className="absolute right-5 bottom-[76px] md:bottom-[68px] z-20 w-10 h-10 rounded-full bg-white dark:bg-[#1a2824] border border-[#cfe0d9] dark:border-[#284038] shadow-md flex items-center justify-center text-[#0d7a5f] dark:text-[#5ad6b2] hover:bg-[#eff6f3] dark:hover:bg-[#22352f] cursor-pointer"
        >
          <ArrowDown className="w-4 h-4" />
        </button>
      )}

      {/* Pie fijo de Solo Lectura + saltador de cambios */}
      <footer className="mb-16 md:mb-0 px-4 sm:px-6 py-3 bg-white/95 dark:bg-[#111917]/95 backdrop-blur-sm border-t border-[#dde5e0] dark:border-[#1f2d29] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 text-xs text-[#4a5d56] dark:text-[#91a8a0] min-w-0">
          <Lock className="w-3.5 h-3.5 text-[#0d7a5f] dark:text-[#44cfab] shrink-0" />
          <span className="truncate">
            Solo lectura · Los mensajes más recientes se muestran abajo
          </span>
        </div>

        {changeMessages.length > 0 && (
          <div className="flex items-center gap-1 shrink-0">
            <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-[#5c716a] dark:text-[#849b93] mr-1">
              {changeMessages.length} cargados
            </span>
            <button
              type="button"
              onClick={() => handleJumpChange('prev')}
              title="Edición o eliminación anterior"
              aria-label="Evento anterior"
              className="p-1.5 rounded-md border border-[#d6e0da] dark:border-[#24342f] hover:bg-[#f2f6f4] dark:hover:bg-[#1a2622] cursor-pointer"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleJumpChange('next')}
              title="Siguiente edición o eliminación"
              aria-label="Siguiente evento"
              className="p-1.5 rounded-md border border-[#d6e0da] dark:border-[#24342f] hover:bg-[#f2f6f4] dark:hover:bg-[#1a2622] cursor-pointer"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </footer>
    </div>
  );
};
