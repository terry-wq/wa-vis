import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  EyeOff,
  FilePenLine,
  FileText,
  Forward,
  Info,
  MapPin,
  Maximize2,
  Pause,
  Play,
  Reply,
  Trash2,
  Video,
} from 'lucide-react';
import { ArchiveMessage } from '../types/archive';
import {
  formatBytes,
  formatDateTime,
  formatDuration,
  formatTime,
} from '../utils/formatters';
import { DiffText } from './DiffText';
import { ReceiptIcon } from './ReceiptIcon';

const VIDEO_EXT_RE = /\.(mp4|m4v|webm|mov|3gp|mkv|avi)(\?|#|$)/i;

function isVideoAttachment(message: ArchiveMessage): boolean {
  if (!message.media) return false;
  if (message.kind === 'video') return true;
  if (message.kind === 'view_once') {
    const mime = (message.media.mime_type ?? '').toLowerCase();
    const fname = message.media.filename ?? '';
    const spath = message.media.storage_path ?? '';
    return mime.startsWith('video/') || VIDEO_EXT_RE.test(fname) || VIDEO_EXT_RE.test(spath);
  }
  return false;
}

function isImageAttachment(message: ArchiveMessage): boolean {
  if (!message.media) return false;
  if (message.kind === 'image' || message.kind === 'sticker') return true;
  if (message.kind === 'view_once') return !isVideoAttachment(message);
  return false;
}

interface MessageBubbleProps {
  message: ArchiveMessage;
  isGroup: boolean;
  isSelected: boolean;
  isHighlighted: boolean;
  quotedMessage?: ArchiveMessage;
  onInspect: (message: ArchiveMessage) => void;
  onJumpToMessage: (messageId: string) => void;
  onOpenImage: (url: string, caption: string) => void;
  onOpenMedia?: (message: ArchiveMessage) => void;
}

export const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  isGroup,
  isSelected,
  isHighlighted,
  quotedMessage,
  onInspect,
  onJumpToMessage,
  onOpenImage,
  onOpenMedia,
}) => {
  const [showVersions, setShowVersions] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [audioFailed, setAudioFailed] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progressSec, setProgressSec] = useState(0);
  const [audioDuration, setAudioDuration] = useState<number>(
    message.media?.duration_sec ?? 0
  );

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mediaUrl = message.media?.url;

  useEffect(() => {
    setImgFailed(false);
    setVideoFailed(false);
    setAudioFailed(false);
    setIsPlaying(false);
    setProgressSec(0);
    setAudioDuration(message.media?.duration_sec ?? 0);
  }, [mediaUrl, message.media?.duration_sec]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const handleToggleAudio = async () => {
    const el = audioRef.current;
    if (!el || !mediaUrl || audioFailed) return;
    if (isPlaying) {
      el.pause();
      return;
    }
    try {
      await el.play();
    } catch {
      setAudioFailed(true);
      setIsPlaying(false);
    }
  };

  const handleSeekAudio = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = audioRef.current;
    const effectiveDur = audioDuration || message.media?.duration_sec || 0;
    if (!el || !effectiveDur || !Number.isFinite(effectiveDur)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * effectiveDur;
    setProgressSec(el.currentTime);
  };

  const versions = message.versions ?? [];
  const hasMultipleVersions = message.is_edited && versions.length > 1;
  const alignRight = message.from_me;
  const showAsVideo = isVideoAttachment(message);
  const showAsImage = isImageAttachment(message);
  const effectiveDuration = audioDuration || message.media?.duration_sec || 0;

  const bubbleClasses = message.is_deleted
    ? 'bg-rose-50/95 dark:bg-[#241518] border border-rose-200/90 dark:border-rose-900/60 text-[#2b1518] dark:text-[#f8dfe2]'
    : alignRight
    ? 'bg-[#d9f1e8] dark:bg-[#13382d] border border-[#b7e0d0] dark:border-[#1f5747] text-[#0c231c] dark:text-[#eaf6f2]'
    : 'bg-white dark:bg-[#15201d] border border-[#e0e8e3] dark:border-[#22312c] text-[#10201b] dark:text-[#eaf2ef]';

  const showHeader = isGroup || message.is_deleted || Boolean(message.forwarded);

  return (
    <div
      id={`msg-${message.id}`}
      className={`group flex w-full ${alignRight ? 'justify-end' : 'justify-start'}`}
    >
      <div
        className={`relative max-w-[90%] sm:max-w-[78%] lg:max-w-[70%] rounded-2xl px-4 py-2.5 transition-shadow ${bubbleClasses} ${
          isSelected
            ? 'ring-2 ring-[#0d7a5f] dark:ring-[#2fb892]'
            : isHighlighted
            ? 'ring-2 ring-amber-500 dark:ring-amber-400'
            : ''
        }`}
      >
        {/* Cabecera de remitente en grupos o mensajes eliminados */}
        {showHeader ? (
          <div className="flex items-center justify-between gap-4 mb-1">
            <div className="flex items-center gap-2 min-w-0">
              {(isGroup || message.is_deleted) && (
                <span
                  className={`text-xs font-semibold truncate ${
                    message.is_deleted
                      ? 'text-rose-800 dark:text-rose-300'
                      : alignRight
                      ? 'text-[#0a5e49] dark:text-[#66dcb9]'
                      : 'text-[#0d7a5f] dark:text-[#5ad6b2]'
                  }`}
                >
                  {alignRight ? 'Tú' : message.sender_name}
                </span>
              )}
              {message.forwarded && (
                <span className="inline-flex items-center gap-1 text-[11px] text-[#5c716a] dark:text-[#849b93] italic">
                  <Forward className="w-3 h-3" />
                  Reenviado
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => onInspect(message)}
              title="Inspeccionar metadatos y JSON"
              aria-label="Inspeccionar mensaje"
              className="opacity-70 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 p-1 -mr-1 -mt-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 text-[#52665f] dark:text-[#96ada5] transition-opacity cursor-pointer"
            >
              <Info className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onInspect(message)}
            title="Inspeccionar metadatos y JSON"
            aria-label="Inspeccionar mensaje"
            className="absolute top-2 right-2 opacity-60 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 p-1 rounded-md bg-inherit hover:bg-black/5 dark:hover:bg-white/10 text-[#52665f] dark:text-[#96ada5] transition-opacity cursor-pointer z-10"
          >
            <Info className="w-3.5 h-3.5" />
          </button>
        )}

        {/* Mensaje citado */}
        {quotedMessage && (
          <button
            type="button"
            onClick={() => onJumpToMessage(quotedMessage.id)}
            className="w-full text-left mb-2 px-3 py-2 rounded-xl bg-black/[0.04] dark:bg-white/[0.05] hover:bg-black/[0.07] dark:hover:bg-white/[0.08] border border-black/[0.05] dark:border-white/[0.06] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#0d7a5f] dark:text-[#5ad6b2]">
              <Reply className="w-3 h-3" />
              <span>{quotedMessage.sender_name}</span>
            </div>
            <p className="mt-0.5 text-xs text-[#4a5d56] dark:text-[#9eb5ad] line-clamp-2">
              {quotedMessage.is_deleted
                ? quotedMessage.revocation?.preserved_text ?? 'Mensaje eliminado'
                : quotedMessage.text || quotedMessage.media?.filename || 'Adjunto'}
            </p>
          </button>
        )}

        {/* Estado ELIMINADO (contenido preservado) */}
        {message.is_deleted ? (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>
                Eliminado para todos
                {message.revocation?.revoked_at
                  ? ` · ${formatTime(message.revocation.revoked_at)}`
                  : ''}
              </span>
            </div>
            <p className="text-[14px] leading-relaxed whitespace-pre-wrap break-words">
              {message.revocation?.preserved_text ??
                (message.text || 'El contenido original no fue capturado antes de la revocación.')}
            </p>
            {message.revocation && (
              <p className="text-[11px] font-mono tabular-nums text-rose-800/75 dark:text-rose-300/80">
                {message.revocation.revoked_at
                  ? `Contenido preservado por el archivo · Revocado el ${formatDateTime(message.revocation.revoked_at)}`
                  : `Contenido preservado por el archivo · Enviado el ${formatDateTime(message.timestamp)}`}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {/* Indicador Ver una sola vez (wa-app es_view_once) */}
            {(message.is_view_once || message.kind === 'view_once') && (
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                <EyeOff className="w-3.5 h-3.5 shrink-0" />
                <span>Mensaje de ver una sola vez</span>
              </div>
            )}

            {/* Imagen o Sticker adjunto (excluye videos de view_once) */}
            {showAsImage && message.media && (
              <div
                className={`overflow-hidden rounded-xl border border-black/5 dark:border-white/10 ${
                  message.kind === 'sticker' ? 'max-w-[160px] bg-transparent' : ''
                }`}
              >
                {message.media.url && !imgFailed ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenMedia) {
                        onOpenMedia(message);
                      } else {
                        onOpenImage(
                          message.media!.url!,
                          message.media!.caption || message.media!.filename
                        );
                      }
                    }}
                    className="block w-full cursor-zoom-in"
                  >
                    <img
                      src={message.media.url}
                      alt={message.media.caption || message.media.filename}
                      referrerPolicy="no-referrer"
                      onError={() => setImgFailed(true)}
                      className={`w-full ${
                        message.kind === 'sticker'
                          ? 'max-h-[160px] object-contain'
                          : 'max-h-[300px] object-cover'
                      } hover:scale-[1.01] transition-transform`}
                    />
                  </button>
                ) : (
                  <div className="h-32 px-4 flex flex-col items-center justify-center gap-1 bg-[#f1f5f3] dark:bg-[#192622] text-xs text-[#52665f] dark:text-[#89a098] text-center">
                    <span className="truncate max-w-full font-medium">
                      {message.media.filename}
                    </span>
                    {message.media.size_bytes > 0 && (
                      <span className="font-mono text-[11px]">
                        {formatBytes(message.media.size_bytes)}
                      </span>
                    )}
                    {message.media.url ? (
                      <a
                        href={message.media.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#0d7a5f] dark:text-[#44cfab] hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Abrir / descargar archivo
                      </a>
                    ) : (
                      <span className="text-[10.5px] opacity-75">
                        Archivo no localizado en data/media/
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Video adjunto (incluye view_once de tipo video) */}
            {showAsVideo && message.media && (
              <div className="relative overflow-hidden rounded-xl border border-black/5 dark:border-white/10 bg-black">
                {message.media.url && !videoFailed ? (
                  <>
                    <video
                      key={message.media.url}
                      src={message.media.url}
                      controls
                      playsInline
                      preload="metadata"
                      onError={() => setVideoFailed(true)}
                      className="w-full max-h-[360px] bg-black"
                    >
                      Tu navegador no puede reproducir este formato de video.
                    </video>
                    {onOpenMedia && (
                      <button
                        type="button"
                        onClick={() => onOpenMedia(message)}
                        title="Abrir en visor multimedia"
                        aria-label="Abrir video en visor multimedia"
                        className="absolute top-2.5 right-2.5 p-2 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 backdrop-blur-xs transition-colors cursor-pointer"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </>
                ) : (
                  <div className="h-36 px-4 flex flex-col items-center justify-center gap-1.5 bg-[#15201d] text-xs text-[#9cb2aa] text-center">
                    <Video className="w-5 h-5 opacity-80" />
                    <span className="truncate max-w-full font-medium text-[#d6e6e0]">
                      {message.media.filename}
                    </span>
                    {message.media.url ? (
                      <a
                        href={message.media.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#44cfab] hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Abrir / descargar video
                      </a>
                    ) : (
                      <span className="text-[10.5px] opacity-75">
                        Archivo no localizado en data/media/
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Nota de voz / audio real */}
            {message.kind === 'audio' && message.media && (
              <div className="space-y-1.5 py-1">
                {message.media.url && (
                  <audio
                    ref={audioRef}
                    src={message.media.url}
                    preload="metadata"
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onEnded={() => {
                      setIsPlaying(false);
                      setProgressSec(0);
                    }}
                    onLoadedMetadata={(e) => {
                      const d = e.currentTarget.duration;
                      if (Number.isFinite(d) && d > 0) {
                        setAudioDuration(d);
                      }
                    }}
                    onTimeUpdate={(e) => {
                      setProgressSec(e.currentTarget.currentTime);
                    }}
                    onError={() => {
                      setAudioFailed(true);
                      setIsPlaying(false);
                    }}
                    className="hidden"
                  />
                )}
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleToggleAudio}
                    disabled={!message.media.url || audioFailed}
                    aria-label={isPlaying ? 'Pausar nota de voz' : 'Reproducir nota de voz'}
                    className="w-9 h-9 rounded-full bg-[#0d7a5f] dark:bg-[#2fb892] text-white dark:text-[#081310] flex items-center justify-center shrink-0 cursor-pointer hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
                  >
                    {isPlaying ? (
                      <Pause className="w-4 h-4" />
                    ) : (
                      <Play className="w-4 h-4 ml-0.5" />
                    )}
                  </button>
                  <div className="flex-1 min-w-[160px]">
                    <div
                      onClick={handleSeekAudio}
                      role="slider"
                      aria-label="Progreso del audio"
                      aria-valuemin={0}
                      aria-valuemax={Math.round(effectiveDuration)}
                      aria-valuenow={Math.round(progressSec)}
                      className={`flex items-center gap-[3px] h-7 ${
                        message.media.url && !audioFailed ? 'cursor-pointer' : ''
                      }`}
                    >
                      {(
                        message.media.waveform ?? [
                          30, 50, 70, 40, 80, 60, 45, 75, 50, 30, 65, 85, 55, 40, 60, 35,
                        ]
                      ).map((amp, idx, arr) => {
                        const playedRatio =
                          effectiveDuration > 0 ? progressSec / effectiveDuration : 0;
                        const barPassed = idx / arr.length < playedRatio;
                        return (
                          <div
                            key={idx}
                            style={{ height: `${Math.max(20, amp)}%` }}
                            className={`flex-1 rounded-full transition-colors ${
                              barPassed
                                ? 'bg-[#0d7a5f] dark:bg-[#2fb892]'
                                : 'bg-[#0d7a5f]/25 dark:bg-white/20'
                            }`}
                          />
                        );
                      })}
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#52665f] dark:text-[#8fa69e]">
                      <span>
                        {effectiveDuration > 0
                          ? formatDuration(isPlaying ? progressSec : effectiveDuration)
                          : message.media.url
                          ? '--:--'
                          : 'N/D'}
                      </span>
                      <span className="truncate">{message.media.filename}</span>
                    </div>
                  </div>
                </div>
                {audioFailed && message.media.url && (
                  <a
                    href={message.media.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0d7a5f] dark:text-[#44cfab] hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" />
                    No se pudo reproducir aquí · Descargar audio
                  </a>
                )}
              </div>
            )}

            {/* Documento */}
            {message.kind === 'document' &&
              message.media &&
              (message.media.url ? (
                <a
                  href={message.media.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-3 p-3 rounded-xl bg-black/[0.035] dark:bg-white/[0.05] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] border border-black/[0.05] dark:border-white/[0.06] transition-colors"
                >
                  <div className="w-10 h-10 rounded-lg bg-[#0d7a5f]/12 dark:bg-[#2fb892]/15 text-[#0d7a5f] dark:text-[#5ad6b2] flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">
                      {message.media.filename}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[#52665f] dark:text-[#8fa69e] mt-0.5 truncate">
                      {message.media.size_bytes > 0
                        ? `${formatBytes(message.media.size_bytes)} · `
                        : ''}
                      {message.media.mime_type}
                    </p>
                  </div>
                  <ExternalLink className="w-4 h-4 text-[#52665f] dark:text-[#8fa69e] shrink-0" />
                </a>
              ) : (
                <div className="flex items-center gap-3 p-3 rounded-xl bg-black/[0.035] dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.06]">
                  <div className="w-10 h-10 rounded-lg bg-[#0d7a5f]/12 dark:bg-[#2fb892]/15 text-[#0d7a5f] dark:text-[#5ad6b2] flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">
                      {message.media.filename}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[#52665f] dark:text-[#8fa69e] mt-0.5 truncate">
                      {message.media.size_bytes > 0
                        ? `${formatBytes(message.media.size_bytes)} · `
                        : ''}
                      {message.media.mime_type}
                    </p>
                  </div>
                </div>
              ))}

            {/* Ubicación */}
            {message.kind === 'location' && message.location && (
              <div className="p-3 rounded-xl bg-black/[0.035] dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.06] flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-[#0d7a5f]/12 dark:bg-[#2fb892]/15 text-[#0d7a5f] dark:text-[#5ad6b2] flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{message.location.label}</p>
                  <p className="text-xs text-[#4a5d56] dark:text-[#96ada5] mt-0.5">
                    {message.location.address}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-[#5c716a] dark:text-[#849b93] mt-1">
                    {message.location.lat.toFixed(5)}, {message.location.lng.toFixed(5)}
                  </p>
                </div>
              </div>
            )}

            {/* Cuerpo de texto */}
            {message.text && (
              <p className="text-[14.2px] leading-relaxed whitespace-pre-wrap break-words">
                {message.text}
              </p>
            )}

            {/* Aviso y comparativa desplegable de mensaje editado */}
            {hasMultipleVersions && (
              <div className="pt-1.5 border-t border-black/[0.06] dark:border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setShowVersions((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-amber-800 dark:text-amber-300 hover:underline cursor-pointer"
                >
                  <FilePenLine className="w-3.5 h-3.5" />
                  <span>Editado · {versions.length} versiones guardadas</span>
                  {showVersions ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>

                {showVersions && (
                  <div className="mt-2.5 space-y-2.5">
                    <div className="p-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-900/40 text-xs">
                      <div className="text-[11px] font-mono text-amber-900/80 dark:text-amber-300/90 mb-1">
                        Comparativa (v1 → v{versions.length})
                      </div>
                      <DiffText
                        before={versions[0].text}
                        after={versions[versions.length - 1].text}
                      />
                    </div>

                    <ol className="space-y-1.5">
                      {versions.map((ver) => (
                        <li
                          key={ver.version}
                          className="text-[12px] p-2 rounded-lg bg-black/[0.025] dark:bg-white/[0.03]"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#52665f] dark:text-[#89a098]">
                            <span>
                              v{ver.version} ·{' '}
                              {ver.source_event === 'initial' ? 'Original' : 'Edición'}
                            </span>
                            <span>{formatTime(ver.recorded_at)}</span>
                          </div>
                          <p className="mt-0.5 text-[#1f332c] dark:text-[#dce9e4]">
                            {ver.text}
                          </p>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Reacciones + pie con hora y palomitas */}
        <div className="mt-2 flex items-center justify-between gap-4">
          <div className="flex items-center gap-1.5 flex-wrap">
            {message.reactions &&
              message.reactions.length > 0 &&
              message.reactions.map((r, i) => (
                <span
                  key={i}
                  title={`${r.sender_name} · ${formatTime(r.timestamp)}`}
                  className="text-xs px-1.5 py-0.5 rounded-md bg-black/[0.045] dark:bg-white/[0.07]"
                >
                  {r.emoji}
                </span>
              ))}
          </div>

          <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#5c716a] dark:text-[#8ca39b] shrink-0">
            {message.is_edited && !hasMultipleVersions && <span>editado ·</span>}
            <span>{formatTime(message.timestamp)}</span>
            {message.from_me && message.receipts?.state !== 'unknown' && (
              <ReceiptIcon state={message.receipts.state} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
