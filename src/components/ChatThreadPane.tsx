import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Info,
  Lock,
  Search,
  X,
} from 'lucide-react';
import { ArchiveChat, ArchiveMessage } from '../types/archive';
import { dayKey, formatDayHeading } from '../utils/formatters';
import { Avatar } from './Avatar';
import { MessageBubble } from './MessageBubble';

interface ChatThreadPaneProps {
  chat: ArchiveChat;
  selectedMessageId: string | null;
  highlightedMessageId: string | null;
  onInspectMessage: (msg: ArchiveMessage) => void;
  onOpenChatInfo: () => void;
  onBackMobile: () => void;
  onHighlightMessage: (messageId: string | null) => void;
  onOpenImage: (url: string, caption: string) => void;
}

export const ChatThreadPane: React.FC<ChatThreadPaneProps> = ({
  chat,
  selectedMessageId,
  highlightedMessageId,
  onInspectMessage,
  onOpenChatInfo,
  onBackMobile,
  onHighlightMessage,
  onOpenImage,
}) => {
  const [threadSearchOpen, setThreadSearchOpen] = useState(false);
  const [threadQuery, setThreadQuery] = useState('');
  const [eventFilter, setEventFilter] = useState<'all' | 'changes'>('all');
  const [eventCursor, setEventCursor] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  const messageMap = useMemo(() => {
    const map = new Map<string, ArchiveMessage>();
    chat.messages.forEach((m) => map.set(m.id, m));
    return map;
  }, [chat.messages]);

  const changeMessages = useMemo(
    () => chat.messages.filter((m) => m.is_edited || m.is_deleted),
    [chat.messages]
  );

  const visibleMessages = useMemo(() => {
    const q = threadQuery.trim().toLowerCase();
    return chat.messages.filter((m) => {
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
    });
  }, [chat.messages, threadQuery, eventFilter]);

  const groupedByDay = useMemo(() => {
    const groups: Array<{ key: string; label: string; items: ArchiveMessage[] }> = [];
    visibleMessages.forEach((msg) => {
      const k = dayKey(msg.timestamp);
      const last = groups[groups.length - 1];
      if (last && last.key === k) {
        last.items.push(msg);
      } else {
        groups.push({ key: k, label: formatDayHeading(msg.timestamp), items: [msg] });
      }
    });
    return groups;
  }, [visibleMessages]);

  useEffect(() => {
    setEventCursor(0);
  }, [chat.id]);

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
      const el = document.getElementById(`msg-${target.id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 30);
  };

  const handleJumpToMessage = (messageId: string) => {
    setEventFilter('all');
    setThreadQuery('');
    onHighlightMessage(messageId);
    window.setTimeout(() => {
      const el = document.getElementById(`msg-${messageId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 40);
  };

  return (
    <div className="flex flex-col flex-1 min-w-0 h-full chat-canvas-pattern">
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
              <p className="text-[12px] text-[#5c716a] dark:text-[#849b93] truncate">
                {chat.is_group
                  ? `${chat.participants.length} participantes · ${chat.messages.length} registros`
                  : `${chat.phone ?? chat.id} · ${chat.messages.length} registros`}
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
            {eventFilter === 'changes' ? 'Solo cambios' : `Cambios (${changeMessages.length})`}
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
              {visibleMessages.length} res.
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

      {/* Stream de mensajes */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto slim-scroll px-4 sm:px-6 lg:px-10 py-6 space-y-6"
      >
        {groupedByDay.length === 0 ? (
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
          groupedByDay.map((group) => (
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
                  />
                ))}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Pie fijo de Solo Lectura + saltador de cambios */}
      <footer className="mb-16 md:mb-0 px-4 sm:px-6 py-3 bg-white/95 dark:bg-[#111917]/95 backdrop-blur-sm border-t border-[#dde5e0] dark:border-[#1f2d29] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 text-xs text-[#4a5d56] dark:text-[#91a8a0] min-w-0">
          <Lock className="w-3.5 h-3.5 text-[#0d7a5f] dark:text-[#44cfab] shrink-0" />
          <span className="truncate">
            Modo solo lectura · No se pueden enviar ni modificar mensajes
          </span>
        </div>

        {changeMessages.length > 0 && (
          <div className="flex items-center gap-1 shrink-0">
            <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-[#5c716a] dark:text-[#849b93] mr-1">
              {changeMessages.length} eventos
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
