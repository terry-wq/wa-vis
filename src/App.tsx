/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from 'react';
import { MessageSquareText } from 'lucide-react';
import { SAMPLE_ARCHIVE } from './data/sampleArchive';
import {
  AppSection,
  ArchiveMessage,
  AuditEvent,
  DataSourceConfig,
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
  const [chatFilter, setChatFilter] = useState<ChatFilter>('all');

  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [selectedMessage, setSelectedMessage] = useState<ArchiveMessage | null>(
    null
  );
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(
    null
  );
  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    caption: string;
  } | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
  }, [isDark]);

  // Limpia resaltado temporal después de 3.2s
  useEffect(() => {
    if (!highlightedMessageId) return;
    const t = window.setTimeout(() => setHighlightedMessageId(null), 3200);
    return () => window.clearTimeout(t);
  }, [highlightedMessageId]);

  // Eventos globales de auditoría (editados y eliminados)
  const auditEvents = useMemo<AuditEvent[]>(() => {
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
  }, [archive.chats]);

  const filteredChats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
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
  }, [archive.chats, searchQuery, chatFilter]);

  const selectedChat = useMemo(
    () => archive.chats.find((c) => c.id === selectedChatId) ?? null,
    [archive.chats, selectedChatId]
  );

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

      const archRes = await fetch('/api/archive', { headers });
      if (archRes.ok) {
        const loaded = (await archRes.json()) as WaArchive;
        setArchive(loaded);
        setIsUsingCustomData(true);
        setSelectedChatId(loaded.chats[0]?.id ?? null);
        setSelectedMessage(null);
        setInspectorOpen(false);
      } else {
        const errBody = (await archRes.json().catch(() => ({}))) as {
          error?: string;
        };
        setServerLoadError(
          errBody.error ??
            'No se pudo cargar historial.db desde el servidor (.env).'
        );
      }
    } catch {
      setServerLoadError('Error de conexión al leer DATA_DIR del servidor.');
    } finally {
      setServerLoading(false);
    }
  };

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
    setServerSourceInfo(null);
    setServerLoadError(null);
  };

  const handleSelectChat = (chatId: string) => {
    setSelectedChatId(chatId);
    setSelectedMessage(null);
    setInspectorOpen(false);
    setHighlightedMessageId(null);
    setMobileThreadOpen(true);
  };

  const handleInspectMessage = (msg: ArchiveMessage) => {
    setSelectedMessage(msg);
    setInspectorOpen(true);
  };

  const handleJumpToEvent = (chatId: string, messageId: string) => {
    setSection('chats');
    setSelectedChatId(chatId);
    setMobileThreadOpen(true);
    setHighlightedMessageId(messageId);
    const chat = archive.chats.find((c) => c.id === chatId);
    const foundMsg = chat?.messages.find((m) => m.id === messageId) ?? null;
    setSelectedMessage(foundMsg);
    if (window.innerWidth >= 1280) {
      setInspectorOpen(Boolean(foundMsg));
    }
    window.setTimeout(() => {
      document
        .getElementById(`msg-${messageId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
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
    setArchive(nextArchive);
    setIsUsingCustomData(true);
    setSelectedChatId(nextArchive.chats[0]?.id ?? null);
    setSelectedMessage(null);
    setInspectorOpen(false);
    if (openChats) {
      setSection('chats');
      setMobileThreadOpen(false);
    }
    // No sobrescribir blobs locales temporales en localStorage si vienen de un ObjectURL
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
        auditCount={auditEvents.length}
        statusCount={archive.statuses.length}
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
                chats={filteredChats}
                selectedChatId={selectedChatId}
                onSelectChat={handleSelectChat}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                filter={chatFilter}
                onFilterChange={setChatFilter}
                sourceLabel={archive.metadata.source_label}
                auditCount={auditEvents.length}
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
                  selectedMessageId={selectedMessage?.id ?? null}
                  highlightedMessageId={highlightedMessageId}
                  onInspectMessage={handleInspectMessage}
                  onOpenChatInfo={() => {
                    setSelectedMessage(null);
                    setInspectorOpen(true);
                  }}
                  onBackMobile={() => setMobileThreadOpen(false)}
                  onHighlightMessage={setHighlightedMessageId}
                  onOpenImage={(url, caption) =>
                    setLightboxImage({ url, caption })
                  }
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
                    Explora mensajes, comparativas de edición, estados y
                    registros eliminados en modo solo lectura.
                  </p>
                </div>
              )}
            </div>

            {inspectorOpen && selectedChat && (
              <InspectorPane
                chat={selectedChat}
                selectedMessage={selectedMessage}
                onClose={() => setInspectorOpen(false)}
                onClearMessage={() => setSelectedMessage(null)}
                onOpenImage={(url, caption) =>
                  setLightboxImage({ url, caption })
                }
              />
            )}
          </>
        )}

        {section === 'statuses' && <StatusesView statuses={archive.statuses} />}

        {section === 'audit' && (
          <AuditView events={auditEvents} onJumpToEvent={handleJumpToEvent} />
        )}

        {section === 'profiles' && (
          <ProfilesView
            contacts={archive.trackedContacts ?? []}
            events={archive.profileEvents ?? []}
            onOpenImage={(url, caption) => setLightboxImage({ url, caption })}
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
        image={lightboxImage}
        onClose={() => setLightboxImage(null)}
      />
    </div>
  );
}
