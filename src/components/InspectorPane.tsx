import React, { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FilePenLine,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import { ArchiveChat, ArchiveMessage, MessageKind } from '../types/archive';
import { formatBytes, formatDateTime } from '../utils/formatters';
import { Avatar } from './Avatar';
import { DiffText } from './DiffText';
import { ReceiptIcon } from './ReceiptIcon';

const KIND_LABELS: Record<MessageKind, string> = {
  text: 'Texto',
  image: 'Imagen',
  video: 'Video',
  audio: 'Audio / nota de voz',
  document: 'Documento',
  location: 'Ubicación',
  sticker: 'Sticker',
  view_once: 'Ver una sola vez',
  system: 'Sistema',
};

const VIDEO_EXT_RE = /\.(mp4|m4v|webm|mov|3gp|mkv|avi)(\?|#|$)/i;

function isVideoMsg(m: ArchiveMessage): boolean {
  if (!m.media?.url) return false;
  if (m.kind === 'video') return true;
  if (m.kind === 'view_once') {
    const mime = (m.media.mime_type ?? '').toLowerCase();
    return (
      mime.startsWith('video/') ||
      VIDEO_EXT_RE.test(m.media.filename ?? '') ||
      VIDEO_EXT_RE.test(m.media.storage_path ?? '')
    );
  }
  return false;
}

interface InspectorPaneProps {
  chat: ArchiveChat;
  loadedMessages?: ArchiveMessage[];
  selectedMessage: ArchiveMessage | null;
  onClose: () => void;
  onClearMessage: () => void;
  onOpenImage: (url: string, caption: string) => void;
}

export const InspectorPane: React.FC<InspectorPaneProps> = ({
  chat,
  loadedMessages,
  selectedMessage,
  onClose,
  onClearMessage,
  onOpenImage,
}) => {
  const [copied, setCopied] = useState(false);
  const [activeVideo, setActiveVideo] = useState<{ url: string; caption: string } | null>(
    null
  );

  const handleCopyJson = async () => {
    if (!selectedMessage) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(selectedMessage, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const sourceMessages =
    loadedMessages && loadedMessages.length > 0 ? loadedMessages : chat.messages;

  const totalMessages = chat.message_count ?? sourceMessages.length;
  const editedCount =
    chat.edited_count ?? sourceMessages.filter((m) => m.is_edited).length;
  const deletedCount =
    chat.deleted_count ?? sourceMessages.filter((m) => m.is_deleted).length;
  const mediaMessages = sourceMessages.filter(
    (m) =>
      m.media?.url &&
      (m.kind === 'image' || m.kind === 'video' || m.kind === 'view_once')
  );

  const hasTrackedReceipts = Boolean(
    selectedMessage?.receipts &&
      (selectedMessage.receipts.state !== 'unknown' ||
        selectedMessage.receipts.delivered_at ||
        selectedMessage.receipts.read_at ||
        (selectedMessage.receipts.read_by &&
          selectedMessage.receipts.read_by.length > 0))
  );

  return (
    <aside
      aria-label="Inspector de detalle"
      className="fixed inset-y-0 right-0 z-40 w-full max-w-[380px] xl:static xl:w-[360px] xl:max-w-none shrink-0 bg-white dark:bg-[#111917] border-l border-[#dde5e0] dark:border-[#1f2d29] flex flex-col shadow-xl xl:shadow-none"
    >
      {/* Header */}
      <div className="h-[68px] px-5 border-b border-[#eaf0ec] dark:border-[#1b2723] flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold text-[#10201b] dark:text-[#eaf2ef] truncate">
            {selectedMessage ? 'Detalle del mensaje' : 'Información del chat'}
          </h2>
          {selectedMessage && (
            <button
              type="button"
              onClick={onClearMessage}
              className="text-xs text-[#0d7a5f] dark:text-[#44cfab] hover:underline cursor-pointer"
            >
              Volver a info del chat
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar panel de detalle"
          className="p-2 rounded-lg text-[#52665f] hover:bg-[#f2f6f4] hover:text-[#10201b] dark:text-[#89a098] dark:hover:bg-[#182420] dark:hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto slim-scroll p-5 space-y-6 pb-24 md:pb-8">
        {!selectedMessage ? (
          <>
            <div className="flex items-center gap-3.5">
              <Avatar
                name={chat.name}
                src={chat.avatar_url}
                isGroup={chat.is_group}
                size="lg"
              />
              <div className="min-w-0">
                <h3 className="font-display text-lg font-semibold truncate">
                  {chat.name}
                </h3>
                <p className="text-xs font-mono text-[#5c716a] dark:text-[#849b93] truncate">
                  {chat.id}
                </p>
              </div>
            </div>

            {chat.description && (
              <p className="text-sm text-[#4a5d56] dark:text-[#96ada5] leading-relaxed">
                {chat.description}
              </p>
            )}

            {/* Resumen cuantitativo real */}
            <div className="grid grid-cols-3 gap-3 py-4 border-y border-[#eaf0ec] dark:border-[#1b2723] text-center">
              <div>
                <p className="font-display text-2xl font-semibold tabular-nums">
                  {totalMessages}
                </p>
                <p className="text-xs text-[#5c716a] dark:text-[#849b93] mt-0.5">
                  Mensajes
                </p>
              </div>
              <div>
                <p className="font-display text-2xl font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                  {editedCount}
                </p>
                <p className="text-xs text-[#5c716a] dark:text-[#849b93] mt-0.5">
                  Editados
                </p>
              </div>
              <div>
                <p className="font-display text-2xl font-semibold tabular-nums text-rose-700 dark:text-rose-400">
                  {deletedCount}
                </p>
                <p className="text-xs text-[#5c716a] dark:text-[#849b93] mt-0.5">
                  Eliminados
                </p>
              </div>
            </div>

            {/* Participantes */}
            <div>
              <h4 className="text-xs font-semibold text-[#52665f] dark:text-[#89a098] mb-3">
                Participantes ({chat.participants.length})
              </h4>
              {chat.participants.length === 0 ? (
                <p className="text-xs text-[#5c716a] dark:text-[#849b93]">
                  Sin lista de miembros registrada en grupo_miembros.
                </p>
              ) : (
                <ul className="space-y-3">
                  {chat.participants.map((p) => (
                    <li key={p.jid} className="flex items-center gap-3">
                      <Avatar name={p.name} src={p.avatar_url} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{p.name}</p>
                        <p className="text-[11px] font-mono tabular-nums text-[#5c716a] dark:text-[#849b93] truncate">
                          {p.phone ?? p.jid}
                          {p.role === 'admin' ? ' · Admin' : ''}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Multimedia guardada */}
            {mediaMessages.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-[#52665f] dark:text-[#89a098] mb-3">
                  Multimedia cargada ({mediaMessages.length})
                </h4>
                <div className="grid grid-cols-2 gap-2">
                  {mediaMessages.map((m) => {
                    const isVid = isVideoMsg(m);
                    return isVid ? (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          setActiveVideo({
                            url: m.media!.url!,
                            caption: m.media!.caption || m.media!.filename,
                          })
                        }
                        className="relative overflow-hidden rounded-lg border border-black/5 dark:border-white/10 aspect-[4/3] bg-black cursor-pointer group"
                      >
                        <video
                          src={`${m.media!.url!}#t=0.1`}
                          preload="metadata"
                          muted
                          playsInline
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/30 group-hover:bg-black/20 flex items-center justify-center transition-colors">
                          <div className="w-8 h-8 rounded-full bg-black/70 text-white flex items-center justify-center border border-white/20">
                            <Play className="w-3.5 h-3.5 ml-0.5" />
                          </div>
                        </div>
                      </button>
                    ) : (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          onOpenImage(
                            m.media!.url!,
                            m.media!.caption || m.media!.filename
                          )
                        }
                        className="overflow-hidden rounded-lg border border-black/5 dark:border-white/10 aspect-[4/3] cursor-zoom-in"
                      >
                        <img
                          src={m.media!.url!}
                          alt={m.media!.filename}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover hover:scale-105 transition-transform"
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            {/* Metadata real del mensaje */}
            <div className="space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-3 py-1.5 border-b border-[#eff3f1] dark:border-[#192420]">
                <span className="text-[#5c716a] dark:text-[#849b93] shrink-0">ID mensaje</span>
                <span className="font-mono tabular-nums text-right break-all">
                  {selectedMessage.id}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3 py-1.5 border-b border-[#eff3f1] dark:border-[#192420]">
                <span className="text-[#5c716a] dark:text-[#849b93] shrink-0">Dirección</span>
                <span className="text-right font-medium">
                  {selectedMessage.from_me ? 'Saliente (Tú)' : 'Entrante'}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3 py-1.5 border-b border-[#eff3f1] dark:border-[#192420]">
                <span className="text-[#5c716a] dark:text-[#849b93] shrink-0">Tipo</span>
                <span className="text-right font-medium">
                  {KIND_LABELS[selectedMessage.kind] ?? selectedMessage.kind}
                  {selectedMessage.raw_tipo &&
                    selectedMessage.raw_tipo.toLowerCase() !== selectedMessage.kind && (
                      <span className="ml-1 font-mono text-[11px] font-normal text-[#5c716a] dark:text-[#849b93]">
                        ({selectedMessage.raw_tipo})
                      </span>
                    )}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3 py-1.5 border-b border-[#eff3f1] dark:border-[#192420]">
                <span className="text-[#5c716a] dark:text-[#849b93] shrink-0">Remitente</span>
                <span className="text-right font-medium">
                  {selectedMessage.from_me ? 'Tú' : selectedMessage.sender_name}
                </span>
              </div>
              {selectedMessage.phone && (
                <div className="flex items-start justify-between gap-3 py-1.5 border-b border-[#eff3f1] dark:border-[#192420]">
                  <span className="text-[#5c716a] dark:text-[#849b93] shrink-0">Teléfono</span>
                  <span className="font-mono tabular-nums text-right">
                    {selectedMessage.phone}
                  </span>
                </div>
              )}
              <div className="flex items-start justify-between gap-3 py-1.5 border-b border-[#eff3f1] dark:border-[#192420]">
                <span className="text-[#5c716a] dark:text-[#849b93] shrink-0">JID</span>
                <span className="font-mono text-right break-all text-[#3c5049] dark:text-[#a8beb6]">
                  {selectedMessage.sender_jid}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3 py-1.5 border-b border-[#eff3f1] dark:border-[#192420]">
                <span className="text-[#5c716a] dark:text-[#849b93] shrink-0">Fecha registrada</span>
                <span className="font-mono tabular-nums text-right">
                  {selectedMessage.fecha_local || formatDateTime(selectedMessage.timestamp)}
                </span>
              </div>
              {selectedMessage.is_edited && (
                <div className="flex items-start justify-between gap-3 py-1.5 border-b border-[#eff3f1] dark:border-[#192420]">
                  <span className="text-[#5c716a] dark:text-[#849b93] shrink-0">Ediciones</span>
                  <span className="font-mono tabular-nums text-right text-amber-700 dark:text-amber-400">
                    {Math.max(
                      selectedMessage.edit_count ?? 0,
                      selectedMessage.versions ? selectedMessage.versions.length - 1 : 1
                    )}
                  </span>
                </div>
              )}
              <div className="flex items-start justify-between gap-3 py-1.5 border-b border-[#eff3f1] dark:border-[#192420]">
                <span className="text-[#5c716a] dark:text-[#849b93] shrink-0">Archivo origen</span>
                <span className="font-mono text-right break-all text-[#0d7a5f] dark:text-[#5ad6b2]">
                  {selectedMessage.storage_source}
                </span>
              </div>
            </div>

            {/* Datos del adjunto multimedia */}
            {selectedMessage.media && (
              <div>
                <h4 className="text-xs font-semibold text-[#52665f] dark:text-[#89a098] mb-2.5">
                  Archivo adjunto
                </h4>
                <div className="space-y-2 text-xs p-3 rounded-xl bg-[#f6f9f7] dark:bg-[#16211e] border border-[#e6ede9] dark:border-[#21302b]">
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-[#5c716a] dark:text-[#849b93] shrink-0">Nombre</span>
                    <span className="font-mono text-right break-all">
                      {selectedMessage.media.filename}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-[#5c716a] dark:text-[#849b93] shrink-0">MIME</span>
                    <span className="font-mono text-right break-all">
                      {selectedMessage.media.mime_type}
                    </span>
                  </div>
                  {selectedMessage.media.size_bytes > 0 && (
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-[#5c716a] dark:text-[#849b93] shrink-0">Tamaño</span>
                      <span className="font-mono tabular-nums text-right">
                        {formatBytes(selectedMessage.media.size_bytes)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-[#5c716a] dark:text-[#849b93] shrink-0">Ruta</span>
                    <span className="font-mono text-right break-all text-[#4a5d56] dark:text-[#96ada5]">
                      {selectedMessage.media.storage_path}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Confirmaciones de entrega y lectura (solo si existen datos reales) */}
            <div>
              <h4 className="text-xs font-semibold text-[#52665f] dark:text-[#89a098] mb-3">
                Estados de entrega
              </h4>
              {hasTrackedReceipts ? (
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5">
                      <ReceiptIcon state="sent" /> Enviado
                    </span>
                    <span className="font-mono tabular-nums text-[#5c716a] dark:text-[#849b93]">
                      {formatDateTime(selectedMessage.receipts.sent_at)}
                    </span>
                  </div>
                  {selectedMessage.receipts.delivered_at && (
                    <div className="flex items-center justify-between gap-3">
                      <span className="inline-flex items-center gap-1.5">
                        <ReceiptIcon state="delivered" /> Entregado
                      </span>
                      <span className="font-mono tabular-nums text-[#5c716a] dark:text-[#849b93]">
                        {formatDateTime(selectedMessage.receipts.delivered_at)}
                      </span>
                    </div>
                  )}
                  {selectedMessage.receipts.read_at && (
                    <div className="flex items-center justify-between gap-3">
                      <span className="inline-flex items-center gap-1.5">
                        <ReceiptIcon state="read" /> Leído
                      </span>
                      <span className="font-mono tabular-nums text-[#5c716a] dark:text-[#849b93]">
                        {formatDateTime(selectedMessage.receipts.read_at)}
                      </span>
                    </div>
                  )}
                  {selectedMessage.receipts.state === 'delivered' &&
                    !selectedMessage.receipts.delivered_at && (
                      <p className="text-[11px] text-[#5c716a] dark:text-[#849b93]">
                        Estado registrado: entregado (sin marca de tiempo).
                      </p>
                    )}
                  {selectedMessage.receipts.state === 'read' &&
                    !selectedMessage.receipts.read_at && (
                      <p className="text-[11px] text-[#5c716a] dark:text-[#849b93]">
                        Estado registrado: leído (sin marca de tiempo).
                      </p>
                    )}
                  {selectedMessage.receipts.read_by &&
                    selectedMessage.receipts.read_by.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-[#eff3f1] dark:border-[#192420] space-y-1.5">
                        {selectedMessage.receipts.read_by.map((rb) => (
                          <div
                            key={rb.jid}
                            className="flex items-center justify-between text-[11.5px] text-[#4a5d56] dark:text-[#96ada5]"
                          >
                            <span>{rb.name}</span>
                            <span className="font-mono tabular-nums">
                              {formatDateTime(rb.read_at)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-[#f6f9f7] dark:bg-[#16211e] border border-[#e6ede9] dark:border-[#21302b] space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[#283c36] dark:text-[#c7dad3]">
                      No registrado en la base de datos
                    </span>
                  </div>
                  <p className="text-[11.5px] leading-relaxed text-[#5c716a] dark:text-[#849b93]">
                    Esta fuente solo guarda la fecha del mensaje (
                    {formatDateTime(selectedMessage.timestamp)}), sin confirmaciones de entregado ni leído.
                  </p>
                </div>
              )}
            </div>

            {/* Historial de ediciones */}
            {selectedMessage.versions && selectedMessage.versions.length > 1 && (
              <div>
                <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 mb-3">
                  <FilePenLine className="w-3.5 h-3.5" />
                  Historial de ediciones ({selectedMessage.versions.length})
                </h4>
                <div className="mb-3 p-3 rounded-xl bg-amber-50/75 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-900/40 text-xs">
                  <p className="font-mono text-[11px] text-amber-900/80 dark:text-amber-300 mb-1">
                    Diferencia v1 → v{selectedMessage.versions.length}
                  </p>
                  <DiffText
                    before={selectedMessage.versions[0].text}
                    after={
                      selectedMessage.versions[selectedMessage.versions.length - 1]
                        .text
                    }
                  />
                </div>
                <ol className="space-y-2.5">
                  {selectedMessage.versions.map((v) => (
                    <li
                      key={v.version}
                      className="p-3 rounded-xl bg-[#f6f9f7] dark:bg-[#16211e] border border-[#e6ede9] dark:border-[#21302b]"
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#5c716a] dark:text-[#849b93]">
                        <span>
                          v{v.version} ·{' '}
                          {v.source_event === 'initial' ? 'Inicial' : 'Editado'}
                        </span>
                        <span>{formatDateTime(v.recorded_at)}</span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed">
                        {v.text}
                      </p>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {/* Registro de revocación */}
            {selectedMessage.is_deleted && selectedMessage.revocation && (
              <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 space-y-2">
                <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-800 dark:text-rose-300">
                  <Trash2 className="w-3.5 h-3.5" />
                  Registro de eliminación
                </h4>
                <p className="text-xs leading-relaxed">
                  {selectedMessage.revocation.preserved_text ?? 'Sin texto preservado.'}
                </p>
                <p className="text-[11px] font-mono tabular-nums text-rose-800/80 dark:text-rose-300/80">
                  {selectedMessage.revocation.revoked_at
                    ? `Revocado por ${selectedMessage.revocation.revoked_by_name} el ${formatDateTime(selectedMessage.revocation.revoked_at)}`
                    : `Eliminado por ${selectedMessage.revocation.revoked_by_name} (hora de eliminación no registrada)`}
                </p>
              </div>
            )}

            {/* JSON crudo */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-xs font-semibold text-[#52665f] dark:text-[#89a098]">
                  Registro JSON almacenado
                </h4>
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0d7a5f] dark:text-[#44cfab] hover:underline cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5" /> Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" /> Copiar
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3.5 rounded-xl bg-[#0f1715] text-[#d6ebe4] text-[11px] font-mono overflow-x-auto leading-relaxed max-h-[300px] slim-scroll">
                {JSON.stringify(selectedMessage, null, 2)}
              </pre>
            </div>
          </>
        )}
      </div>

      {activeVideo && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={activeVideo.caption}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActiveVideo(null)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl overflow-hidden bg-[#101816] border border-white/10 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3">
              <p className="text-sm font-medium truncate">{activeVideo.caption}</p>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={activeVideo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md bg-white/10 hover:bg-white/20"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Abrir
                </a>
                <button
                  type="button"
                  onClick={() => setActiveVideo(null)}
                  aria-label="Cerrar video"
                  className="p-1.5 rounded-md hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <video
              key={activeVideo.url}
              src={activeVideo.url}
              controls
              autoPlay
              playsInline
              preload="metadata"
              className="w-full max-h-[70vh] bg-black"
            />
          </div>
        </div>
      )}
    </aside>
  );
};
