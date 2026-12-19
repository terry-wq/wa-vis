/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquareText } from 'lucide-react';
import { SAMPLE_ARCHIVE } from './data/sampleArchive';
import {
  AppSection,
  ArchiveChat,
  ArchiveMessage,
  AuditEvent,
  DataSourceConfig,
  MediaGalleryItem,
  StorageMetadata,
  WaArchive,
} from './types/archive';
import {
  IndexedMediaFolder,
  revokeIndexedMedia,
} from './utils/mediaFolder';
import { ChatFilter, ChatListPane } from './components/ChatListPane';
import { ChatThreadPane } from './components/ChatThreadPane';
import { InspectorPane } from './components/InspectorPane';
import { LoginScreen } from './components/LoginScreen';
import { NavRail } from './components/NavRail';
import { StatusesView } from './components/StatusesView';
import { AuditView } from './components/AuditView';
import { ProfilesView } from './components/ProfilesView';
import {
  SchemaImportView,
  ServerSourceInfoClient,
} from './components/SchemaImportView';
import { ImageLightbox } from './components/ImageLightbox';

const THEME_KEY = 'archivo_wa_theme';
const CUSTOM_ARCHIVE_KEY = 'archivo_wa_custom_archive';
const SOURCE_CONFIG_KEY = 'archivo_wa_source_config';
const CHATS_PAGE_SIZE = 25;

const DEFAULT_SOURCE_CONFIG: DataSourceConfig = {
  dbPath: './data/historial.db',
  dataFolderPath: './data',
  readMode: 'snapshot_memory',
};

export default function App() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem(THEME_KEY) === 'dark';
  });

  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [serverSourceInfo, setServerSourceInfo] =
    useState<ServerSourceInfoClient | null>(null);
  const [serverLoadError, setServerLoadError] = useState<string | null>(null);
  const [serverLoading, setServerLoading] = useState(false);

  // Modo paginado directo contra el servidor (.env DATA_DIR/historial.db)
  const [serverPaged, setServerPaged] = useState(false);
  const [srvChats, setSrvChats] = useState<ArchiveChat[]>([]);
  const [srvChatsTotal, setSrvChatsTotal] = useState(0);
  const [srvChatsHasMore, setSrvChatsHasMore] = useState(false);
  const [srvChatsOffset, setSrvChatsOffset] = useState(0);
  const [srvChatsLoading, setSrvChatsLoading] = useState(false);
  const [srvChatsLoadingMore, setSrvChatsLoadingMore] = useState(false);
  const [srvStats, setSrvStats] = useState({
    messages: 0,
    statuses: 0,
    profileEvents: 0,
    auditEvents: 0,
  });
  const lastFetchedKeyRef = useRef<string | null>(null);

  const [archive, setArchive] = useState<WaArchive>(() => {
    if (typeof window === 'undefined') return SAMPLE_ARCHIVE;
    try {
      const saved = localStorage.getItem(CUSTOM_ARCHIVE_KEY);
      if (saved) return JSON.parse(saved) as WaArchive;
    } catch {
      // ignora JSON inválido
    }
    return SAMPLE_ARCHIVE;
  });

  const [isUsingCustomData, setIsUsingCustomData] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(localStorage.getItem(CUSTOM_ARCHIVE_KEY));
  });

  const [sourceConfig, setSourceConfig] = useState<DataSourceConfig>(() => {
    if (typeof window === 'undefined') return DEFAULT_SOURCE_CONFIG;
    try {
      const saved = localStorage.getItem(SOURCE_CONFIG_KEY);
      if (saved) return { ...DEFAULT_SOURCE_CONFIG, ...JSON.parse(saved) };
    } catch {
      // ignora JSON inválido
    }
    return DEFAULT_SOURCE_CONFIG;
  });

  const [mediaFolder, setMediaFolder] = useState<IndexedMediaFolder | null>(null);

  const [section, setSection] = useState<AppSection>('chats');
  const [selectedChatId, setSelectedChatId] = useState<string | null>(
    archive.chats[0]?.id ?? null
  );
  const [mobileThreadOpen, setMobileThreadOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedChatQuery, setDebouncedChatQuery] = useState('');
  const [chatFilter, setChatFilter] = useState<ChatFilter>('all');
  const [localChatsLimit, setLocalChatsLimit] = useState(CHATS_PAGE_SIZE);

  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [selectedMessage, setSelectedMessage] = useState<ArchiveMessage | null>(
    null
  );
  const [loadedChatMessages, setLoadedChatMessages] = useState<ArchiveMessage[]>([]);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(
    null
  );
  const [gallery, setGallery] = useState<{
    items: MediaGalleryItem[];
    index: number;
    loadingAll?: boolean;
  } | null>(null);
  const galleryReqRef = useRef(0);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
  }, [isDark]);

  useEffect(() => {
    const t = window.setTimeout(
      () => setDebouncedChatQuery(searchQuery.trim()),
      250
    );
    return () => window.clearTimeout(t);
  }, [searchQuery]);

  // Limpia resaltado temporal después de 3.2s
  useEffect(() => {
    if (!highlightedMessageId) return;
    const t = window.setTimeout(() => setHighlightedMessageId(null), 3200);
    return () => window.clearTimeout(t);
  }, [highlightedMessageId]);

  // Eventos globales de auditoría (solo modo local/ejemplo)
  const auditEvents = useMemo<AuditEvent[]>(() => {
    if (serverPaged) return [];
    const items: AuditEvent[] = [];
    archive.chats.forEach((chat) => {
      chat.messages.forEach((msg) => {
        if (msg.is_deleted) {
          items.push({
            id: `${msg.id}_del`,
            type: 'deleted',
            timestamp: msg.revocation?.revoked_at ?? msg.timestamp,
            original_timestamp: msg.timestamp,
            chat_id: chat.id,
            chat_name: chat.name,
            is_group: chat.is_group,
            message_id: msg.id,
            sender_name: msg.sender_name,
            sender_jid: msg.sender_jid,
            from_me: msg.from_me,
            original_text: msg.revocation?.preserved_text ?? msg.text,
            current_text: '',
            version_count: msg.versions?.length ?? 1,
            message: msg,
          });
        } else if (msg.is_edited) {
          const versions = msg.versions ?? [];
          const firstVer = versions[0];
          const lastVer = versions[versions.length - 1];
          items.push({
            id: `${msg.id}_edit`,
            type: 'edited',
            timestamp: lastVer?.recorded_at ?? msg.timestamp,
            original_timestamp: firstVer?.recorded_at ?? msg.timestamp,
            chat_id: chat.id,
            chat_name: chat.name,
            is_group: chat.is_group,
            message_id: msg.id,
            sender_name: msg.sender_name,
            sender_jid: msg.sender_jid,
            from_me: msg.from_me,
            original_text: firstVer?.text ?? msg.text,
            current_text: msg.text,
            version_count: Math.max(versions.length, 2),
            message: msg,
          });
        }
      });
    });

    return items.sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }, [serverPaged, archive.chats]);

  // Filtro local (modo ejemplo/importado, ordenado más reciente primero)
  const localFilteredChatsAll = useMemo(() => {
    if (serverPaged) return [];
    const q = debouncedChatQuery.toLowerCase();
    return archive.chats
      .filter((chat) => {
        if (chatFilter === 'edited' && !chat.messages.some((m) => m.is_edited)) {
          return false;
        }
        if (
          chatFilter === 'deleted' &&
          !chat.messages.some((m) => m.is_deleted)
        ) {
          return false;
        }
        if (chatFilter === 'groups' && !chat.is_group) return false;
        if (!q) return true;

        if (chat.name.toLowerCase().includes(q)) return true;
        if (chat.id.toLowerCase().includes(q)) return true;
        return chat.messages.some((m) => {
          if (m.text.toLowerCase().includes(q)) return true;
          if ((m.revocation?.preserved_text ?? '').toLowerCase().includes(q)) {
            return true;
          }
          return (m.versions ?? []).some((v) =>
            v.text.toLowerCase().includes(q)
          );
        });
      })
      .sort(
        (a, b) =>
          new Date(b.last_activity).getTime() -
          new Date(a.last_activity).getTime()
      );
  }, [serverPaged, archive.chats, debouncedChatQuery, chatFilter]);

  const fetchServerChatsPage = useCallback(
    async (
      token: string,
      offset: number,
      append: boolean,
      q: string,
      filter: ChatFilter
    ) => {
      if (append) {
        setSrvChatsLoadingMore(true);
      } else {
        setSrvChatsLoading(true);
      }

      try {
        const params = new URLSearchParams({
          limit: String(CHATS_PAGE_SIZE),
          offset: String(offset),
          q,
          filter,
        });
        const res = await fetch(`/api/chats?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            errBody.error ??
              'No se pudieron cargar los chats paginados desde el servidor.'
          );
        }
        const data = (await res.json()) as {
          chats: ArchiveChat[];
          total: number;
          hasMore: boolean;
          nextOffset: number;
          stats: {
            messages: number;
            statuses: number;
            profileEvents: number;
            auditEvents: number;
          };
          metadata: StorageMetadata;
        };

        setServerPaged(true);
        if (!append) {
          lastFetchedKeyRef.current = `${token}|${q}|${filter}`;
        }
        setIsUsingCustomData(true);
        setSrvChats((prev) => {
          if (!append) return data.chats;
          const seen = new Set(prev.map((c) => c.id));
          return [...prev, ...data.chats.filter((c) => !seen.has(c.id))];
        });
        setSrvChatsTotal(data.total);
        setSrvChatsHasMore(data.hasMore);
        setSrvChatsOffset(data.nextOffset);
        if (data.stats) setSrvStats(data.stats);
        if (data.metadata) {
          setArchive((prev) => ({
            ...prev,
            metadata: data.metadata,
          }));
        }
        if (!append && data.chats.length > 0) {
          setSelectedChatId((prevId) =>
            prevId && data.chats.some((c) => c.id === prevId)
              ? prevId
              : data.chats[0].id
          );
        }
        setServerLoadError(null);
      } catch (err) {
        if (!append) {
          setServerLoadError(
            err instanceof Error
              ? err.message
              : 'Error al consultar chats en historial.db.'
          );
        }
      } finally {
        setSrvChatsLoading(false);
        setSrvChatsLoadingMore(false);
      }
    },
    []
  );

  // Recarga primera página al cambiar búsqueda o filtro en modo servidor
  useEffect(() => {
    setLocalChatsLimit(CHATS_PAGE_SIZE);
    if (!serverPaged || !authToken) return;
    const key = `${authToken}|${debouncedChatQuery}|${chatFilter}`;
    if (lastFetchedKeyRef.current === key) return;
    void fetchServerChatsPage(authToken, 0, false, debouncedChatQuery, chatFilter);
  }, [serverPaged, authToken, debouncedChatQuery, chatFilter, fetchServerChatsPage]);

  const loadFromServerEnv = async (token: string, silentIfMissing = false) => {
    setServerLoading(true);
    setServerLoadError(null);
    const headers = { Authorization: `Bearer ${token}` };

    try {
      const infoRes = await fetch('/api/source-info', { headers });
      if (infoRes.ok) {
        const info = (await infoRes.json()) as ServerSourceInfoClient;
        setServerSourceInfo(info);
        if (!info.historyDbFound && silentIfMissing) {
          setServerLoadError(
            `No se encontró historial.db dentro de DATA_DIR ("${info.dataDirDisplay}"). Se muestran datos de ejemplo hasta configurar la ruta en .env.`
          );
          return;
        }
      }

      // Carga únicamente los 25 chats más recientes (sin volcar toda la BD)
      await fetchServerChatsPage(token, 0, false, '', 'all');
    } catch {
      setServerLoadError('Error de conexión al leer DATA_DIR del servidor.');
    } finally {
      setServerLoading(false);
    }
  };

  const handleLoadMoreChats = useCallback(() => {
    if (serverPaged && authToken) {
      if (!srvChatsHasMore || srvChatsLoadingMore || srvChatsLoading) return;
      void fetchServerChatsPage(
        authToken,
        srvChatsOffset,
        true,
        debouncedChatQuery,
        chatFilter
      );
      return;
    }
    if (localChatsLimit < localFilteredChatsAll.length) {
      setLocalChatsLimit((p) => p + CHATS_PAGE_SIZE);
    }
  }, [
    serverPaged,
    authToken,
    srvChatsHasMore,
    srvChatsLoadingMore,
    srvChatsLoading,
    srvChatsOffset,
    debouncedChatQuery,
    chatFilter,
    fetchServerChatsPage,
    localChatsLimit,
    localFilteredChatsAll.length,
  ]);

  const visibleChats = serverPaged
    ? srvChats
    : localFilteredChatsAll.slice(0, localChatsLimit);
  const chatsTotalCount = serverPaged
    ? srvChatsTotal
    : localFilteredChatsAll.length;
  const chatsHasMore = serverPaged
    ? srvChatsHasMore
    : localChatsLimit < localFilteredChatsAll.length;

  const selectedChat = useMemo(() => {
    const source = serverPaged ? srvChats : archive.chats;
    return source.find((c) => c.id === selectedChatId) ?? null;
  }, [serverPaged, srvChats, archive.chats, selectedChatId]);

  const handleLogin = (session: { email: string; token: string }) => {
    setSessionEmail(session.email);
    setAuthToken(session.token);
    void loadFromServerEnv(session.token, true);
  };

  const handleLogout = () => {
    if (authToken) {
      void fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
    }
    setAuthToken(null);
    setSessionEmail(null);
    setServerPaged(false);
    lastFetchedKeyRef.current = null;
    setSrvChats([]);
    setServerSourceInfo(null);
    setServerLoadError(null);
  };

  const handleSelectChat = (chatId: string) => {
    setSelectedChatId(chatId);
    setSelectedMessage(null);
    setLoadedChatMessages([]);
    setInspectorOpen(false);
    setHighlightedMessageId(null);
    setMobileThreadOpen(true);
  };

  const handleInspectMessage = (msg: ArchiveMessage) => {
    setSelectedMessage(msg);
    setInspectorOpen(true);
  };

  const handleOpenSingleImage = useCallback((url: string, caption: string) => {
    galleryReqRef.current += 1;
    setGallery({
      items: [{ id: url, type: 'image', url, caption }],
      index: 0,
      loadingAll: false,
    });
  }, []);

  const handleOpenGallery = useCallback(
    (items: MediaGalleryItem[], startIndex: number, chatId?: string) => {
      if (items.length === 0) return;
      const clampedIdx = Math.min(Math.max(startIndex, 0), items.length - 1);
      const activeId = items[clampedIdx]?.id;
      const reqId = ++galleryReqRef.current;

      setGallery({
        items,
        index: clampedIdx,
        loadingAll: Boolean(serverPaged && authToken && chatId),
      });

      // Hidrata toda la galería de imágenes y videos del chat en segundo plano
      if (serverPaged && authToken && chatId) {
        fetch(`/api/chats/${encodeURIComponent(chatId)}/media?limit=300`, {
          headers: { Authorization: `Bearer ${authToken}` },
        })
          .then(async (res) => {
            if (!res.ok) return null;
            return (await res.json()) as { items?: MediaGalleryItem[] };
          })
          .then((data) => {
            if (galleryReqRef.current !== reqId) return;
            const fullItems = data?.items ?? [];
            if (fullItems.length === 0) {
              setGallery((prev) => (prev ? { ...prev, loadingAll: false } : null));
              return;
            }
            setGallery((prev) => {
              if (!prev) return null;
              const currentItemId = prev.items[prev.index]?.id ?? activeId;
              const nextIdx = fullItems.findIndex((it) => it.id === currentItemId);
              if (nextIdx === -1) {
                return { ...prev, loadingAll: false };
              }
              return {
                items: fullItems,
                index: nextIdx,
                loadingAll: false,
              };
            });
          })
          .catch(() => {
            if (galleryReqRef.current !== reqId) return;
            setGallery((prev) => (prev ? { ...prev, loadingAll: false } : null));
          });
      }
    },
    [serverPaged, authToken]
  );

  const handleJumpToEvent = (chatId: string, messageId: string) => {
    setSection('chats');
    setSelectedChatId(chatId);
    setMobileThreadOpen(true);
    setHighlightedMessageId(messageId);
    if (!serverPaged) {
      const chat = archive.chats.find((c) => c.id === chatId);
      const foundMsg = chat?.messages.find((m) => m.id === messageId) ?? null;
      setSelectedMessage(foundMsg);
      if (window.innerWidth >= 1280) {
        setInspectorOpen(Boolean(foundMsg));
      }
    }
    window.setTimeout(() => {
      document
        .getElementById(`msg-${messageId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
  };

  const handleUpdateSourceConfig = (next: DataSourceConfig) => {
    setSourceConfig(next);
    try {
      localStorage.setItem(SOURCE_CONFIG_KEY, JSON.stringify(next));
    } catch {
      // ignora error de almacenamiento
    }
  };

  const handleSetMediaFolder = (nextFolder: IndexedMediaFolder) => {
    setMediaFolder((prev) => {
      if (prev) revokeIndexedMedia(prev);
      return nextFolder;
    });
  };

  const handleImportArchive = (nextArchive: WaArchive, openChats = false) => {
    setServerPaged(false);
    setArchive(nextArchive);
    setIsUsingCustomData(true);
    const sorted = [...nextArchive.chats].sort(
      (a, b) =>
        new Date(b.last_activity).getTime() -
        new Date(a.last_activity).getTime()
    );
    setSelectedChatId(sorted[0]?.id ?? null);
    setSelectedMessage(null);
    setInspectorOpen(false);
    if (openChats) {
      setSection('chats');
      setMobileThreadOpen(false);
    }
    const hasBlobUrls = nextArchive.chats.some((c) =>
      c.messages.some((m) => m.media?.url?.startsWith('blob:'))
    );
    if (!hasBlobUrls) {
      try {
        localStorage.setItem(CUSTOM_ARCHIVE_KEY, JSON.stringify(nextArchive));
      } catch {
        // ignora si excede cuota de localStorage
      }
    }
  };

  const handleResetSample = () => {
    localStorage.removeItem(CUSTOM_ARCHIVE_KEY);
    setServerPaged(false);
    setSrvChats([]);
    setMediaFolder((prev) => {
      if (prev) revokeIndexedMedia(prev);
      return null;
    });
    setArchive(SAMPLE_ARCHIVE);
    setIsUsingCustomData(false);
    setSelectedChatId(SAMPLE_ARCHIVE.chats[0]?.id ?? null);
    setSelectedMessage(null);
    setInspectorOpen(false);
  };

  if (!sessionEmail || !authToken) {
    return (
      <LoginScreen
        onLogin={handleLogin}
        isDark={isDark}
        onToggleTheme={() => setIsDark((p) => !p)}
      />
    );
  }

  const auditBadgeCount = serverPaged ? srvStats.auditEvents : auditEvents.length;
  const statusBadgeCount = serverPaged
    ? srvStats.statuses
    : archive.statuses.length;

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#f4f7f5] dark:bg-[#0b1110] text-[#10201b] dark:text-[#eaf2ef]">
      <NavRail
        active={section}
        onSelect={(next) => {
          setSection(next);
          if (next !== 'chats') {
            setInspectorOpen(false);
          }
        }}
        isDark={isDark}
        onToggleTheme={() => setIsDark((p) => !p)}
        onLogout={handleLogout}
        auditCount={auditBadgeCount}
        statusCount={statusBadgeCount}
      />

      <main className="flex-1 flex min-w-0 h-full overflow-hidden">
        {section === 'chats' && (
          <>
            <div
              className={`${
                mobileThreadOpen ? 'hidden md:flex' : 'flex'
              } w-full md:w-auto h-full shrink-0`}
            >
              <ChatListPane
                chats={visibleChats}
                totalChats={chatsTotalCount}
                hasMore={chatsHasMore}
                loading={srvChatsLoading}
                loadingMore={srvChatsLoadingMore}
                onLoadMore={handleLoadMoreChats}
                selectedChatId={selectedChatId}
                onSelectChat={handleSelectChat}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                filter={chatFilter}
                onFilterChange={setChatFilter}
                sourceLabel={archive.metadata.source_label}
                auditCount={auditBadgeCount}
                onOpenAudit={() => setSection('audit')}
                onOpenSourceConfig={() => setSection('schema')}
              />
            </div>

            <div
              className={`${
                mobileThreadOpen ? 'flex' : 'hidden md:flex'
              } flex-1 min-w-0 h-full`}
            >
              {selectedChat ? (
                <ChatThreadPane
                  chat={selectedChat}
                  authToken={authToken}
                  serverPaged={serverPaged}
                  selectedMessageId={selectedMessage?.id ?? null}
                  highlightedMessageId={highlightedMessageId}
                  onInspectMessage={handleInspectMessage}
                  onOpenChatInfo={() => {
                    setSelectedMessage(null);
                    setInspectorOpen(true);
                  }}
                  onBackMobile={() => setMobileThreadOpen(false)}
                  onHighlightMessage={setHighlightedMessageId}
                  onOpenImage={handleOpenSingleImage}
                  onOpenGallery={handleOpenGallery}
                  onLoadedMessagesChange={setLoadedChatMessages}
                />
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center chat-canvas-pattern">
                  <div className="w-12 h-12 rounded-2xl bg-white dark:bg-[#16221e] border border-[#dde5e0] dark:border-[#24342f] flex items-center justify-center text-[#0d7a5f] dark:text-[#44cfab]">
                    <MessageSquareText className="w-6 h-6" />
                  </div>
                  <h2 className="mt-4 font-display text-xl font-semibold">
                    Selecciona una conversación
                  </h2>
                  <p className="mt-1.5 text-sm text-[#4a5d56] dark:text-[#8ca39b] max-w-sm">
                    Los chats y mensajes más recientes aparecen primero con carga progresiva al hacer scroll.
                  </p>
                </div>
              )}
            </div>

            {inspectorOpen && selectedChat && (
              <InspectorPane
                chat={selectedChat}
                loadedMessages={loadedChatMessages}
                selectedMessage={selectedMessage}
                onClose={() => setInspectorOpen(false)}
                onClearMessage={() => setSelectedMessage(null)}
                onOpenImage={handleOpenSingleImage}
                onOpenGallery={handleOpenGallery}
              />
            )}
          </>
        )}

        {section === 'statuses' && (
          <StatusesView
            statuses={archive.statuses}
            authToken={authToken}
            serverPaged={serverPaged}
          />
        )}

        {section === 'audit' && (
          <AuditView
            events={auditEvents}
            authToken={authToken}
            serverPaged={serverPaged}
            onJumpToEvent={handleJumpToEvent}
          />
        )}

        {section === 'profiles' && (
          <ProfilesView
            contacts={archive.trackedContacts ?? []}
            events={archive.profileEvents ?? []}
            authToken={authToken}
            serverPaged={serverPaged}
            onOpenImage={handleOpenSingleImage}
            onOpenGallery={(items, idx) => handleOpenGallery(items, idx)}
          />
        )}

        {section === 'schema' && (
          <SchemaImportView
            archive={archive}
            isUsingCustomData={isUsingCustomData}
            sourceConfig={sourceConfig}
            mediaFolder={mediaFolder}
            serverSourceInfo={serverSourceInfo}
            serverLoadError={serverLoadError}
            serverLoading={serverLoading}
            userEmail={sessionEmail}
            isDark={isDark}
            onToggleTheme={() => setIsDark((p) => !p)}
            onLogout={handleLogout}
            onReloadFromServer={() => {
              if (authToken) void loadFromServerEnv(authToken, false);
            }}
            onUpdateSourceConfig={handleUpdateSourceConfig}
            onSetMediaFolder={handleSetMediaFolder}
            onImportArchive={handleImportArchive}
            onResetSample={handleResetSample}
          />
        )}
      </main>

      <ImageLightbox
        items={gallery?.items ?? []}
        index={gallery?.index ?? -1}
        loadingAll={gallery?.loadingAll}
        onIndexChange={(nextIndex) =>
          setGallery((prev) => (prev ? { ...prev, index: nextIndex } : null))
        }
        onClose={() => {
          galleryReqRef.current += 1;
          setGallery(null);
        }}
      />
    </div>
  );
}
