import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Loader2,
  Play,
  RotateCw,
  Video,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MediaGalleryItem } from '../types/archive';
import { formatBytes, formatDateTime } from '../utils/formatters';

interface ImageLightboxProps {
  items: MediaGalleryItem[];
  index: number;
  loadingAll?: boolean;
  onIndexChange: (nextIndex: number) => void;
  onClose: () => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({
  items,
  index,
  loadingAll = false,
  onIndexChange,
  onClose,
}) => {
  const [zoomed, setZoomed] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [mediaFailed, setMediaFailed] = useState(false);
  const touchStartXRef = useRef<number | null>(null);
  const activeThumbRef = useRef<HTMLButtonElement | null>(null);

  const isOpen = items.length > 0 && index >= 0 && index < items.length;
  const current = isOpen ? items[index] : null;
  const hasMultiple = items.length > 1;

  // Reinicia zoom, rotación y error al cambiar de elemento
  useEffect(() => {
    setZoomed(false);
    setRotation(0);
    setMediaFailed(false);
  }, [current?.id, current?.url]);

  // Centra la miniatura activa en la tira inferior tipo WhatsApp
  useEffect(() => {
    if (!isOpen) return;
    activeThumbRef.current?.scrollIntoView({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }, [index, isOpen, items.length]);

  const goPrev = () => {
    if (!hasMultiple) return;
    onIndexChange((index - 1 + items.length) % items.length);
  };

  const goNext = () => {
    if (!hasMultiple) return;
    onIndexChange((index + 1) % items.length);
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        if (items.length > 1) {
          onIndexChange((index - 1 + items.length) % items.length);
        }
      } else if (e.key === 'ArrowRight') {
        if (items.length > 1) {
          onIndexChange((index + 1) % items.length);
        }
      } else if (current?.type === 'image' && (e.key === '+' || e.key === '=')) {
        setZoomed(true);
      } else if (current?.type === 'image' && (e.key === '-' || e.key === '0')) {
        setZoomed(false);
        setRotation(0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, index, items.length, current?.type, onClose, onIndexChange]);

  if (!isOpen || !current) return null;

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (zoomed || !hasMultiple) return;
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (zoomed || !hasMultiple || touchStartXRef.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const delta = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(delta) < 48) return;
    if (delta > 0) goPrev();
    else goNext();
  };

  const subtitleParts: string[] = [];
  if (current.fechaLocal) subtitleParts.push(current.fechaLocal);
  else if (current.timestamp) subtitleParts.push(formatDateTime(current.timestamp));
  if (current.sizeBytes && current.sizeBytes > 0) {
    subtitleParts.push(formatBytes(current.sizeBytes));
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Visor multimedia"
      onClick={onClose}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex flex-col text-white select-none"
    >
      {/* Cabecera estilo WhatsApp */}
      <header
        onClick={(e) => e.stopPropagation()}
        className="px-4 sm:px-6 h-16 shrink-0 flex items-center justify-between gap-4 bg-gradient-to-b from-black/80 to-transparent"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-sm sm:text-[15px] font-semibold truncate">
              {current.senderName || current.filename || (current.type === 'video' ? 'Video' : 'Imagen')}
            </h2>
            <span className="text-xs font-mono tabular-nums text-white/60 shrink-0">
              {index + 1} / {items.length}
            </span>
            {loadingAll && (
              <Loader2
                className="w-3.5 h-3.5 animate-spin text-[#44cfab] shrink-0"
                aria-label="Cargando más archivos del chat"
              />
            )}
          </div>
          {subtitleParts.length > 0 && (
            <p className="text-[11.5px] font-mono tabular-nums text-white/60 truncate">
              {subtitleParts.join(' · ')}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {current.type === 'image' && (
            <>
              <button
                type="button"
                onClick={() => setZoomed((z) => !z)}
                title={zoomed ? 'Alejar' : 'Acercar'}
                aria-label={zoomed ? 'Alejar imagen' : 'Acercar imagen'}
                className="p-2 rounded-full hover:bg-white/15 text-white/90 transition-colors cursor-pointer"
              >
                {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                title="Rotar 90°"
                aria-label="Rotar imagen"
                className="p-2 rounded-full hover:bg-white/15 text-white/90 transition-colors cursor-pointer"
              >
                <RotateCw className="w-4 h-4" />
              </button>
            </>
          )}

          <a
            href={current.url}
            download={current.filename || true}
            title="Descargar archivo"
            aria-label="Descargar archivo"
            className="p-2 rounded-full hover:bg-white/15 text-white/90 transition-colors"
          >
            <Download className="w-4 h-4" />
          </a>

          <a
            href={current.url}
            target="_blank"
            rel="noopener noreferrer"
            title="Abrir en pestaña nueva"
            aria-label="Abrir en pestaña nueva"
            className="p-2 rounded-full hover:bg-white/15 text-white/90 transition-colors"
          >
            <ExternalLink className="w-4 h-4" />
          </a>

          <button
            type="button"
            onClick={onClose}
            title="Cerrar visor (Esc)"
            aria-label="Cerrar visor"
            className="p-2 rounded-full hover:bg-white/15 text-white transition-colors cursor-pointer ml-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Área principal de visualización */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center px-3 sm:px-16 py-2">
        {hasMultiple && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            aria-label="Anterior"
            title="Anterior (←)"
            className="absolute left-2 sm:left-5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}

        <div
          onClick={(e) => e.stopPropagation()}
          className={`w-full h-full flex items-center justify-center ${
            zoomed ? 'overflow-auto' : 'overflow-hidden'
          }`}
        >
          {mediaFailed ? (
            <div className="px-6 py-10 rounded-2xl bg-[#101816] border border-white/10 flex flex-col items-center gap-3 text-center max-w-md">
              {current.type === 'video' && <Video className="w-8 h-8 text-white/60" />}
              <p className="text-sm text-white/90">
                El navegador no pudo mostrar este{' '}
                {current.type === 'video' ? 'video' : 'archivo de imagen'}.
              </p>
              {current.filename && (
                <p className="text-xs font-mono text-white/55 truncate max-w-full">
                  {current.filename}
                </p>
              )}
              <div className="flex items-center gap-2 mt-1">
                <a
                  href={current.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0d7a5f] hover:bg-[#0b6851] text-white text-xs font-medium"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Abrir afuera
                </a>
                <a
                  href={current.url}
                  download={current.filename || true}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium"
                >
                  <Download className="w-3.5 h-3.5" />
                  Descargar
                </a>
              </div>
            </div>
          ) : current.type === 'video' ? (
            <video
              key={current.url}
              src={current.url}
              controls
              autoPlay
              playsInline
              preload="metadata"
              onError={() => setMediaFailed(true)}
              className="max-h-full max-w-full rounded-lg bg-black shadow-2xl"
            />
          ) : (
            <img
              key={current.url}
              src={current.url}
              alt={current.caption || current.filename || 'Imagen'}
              referrerPolicy="no-referrer"
              onError={() => setMediaFailed(true)}
              onClick={() => setZoomed((z) => !z)}
              style={{
                transform: `scale(${zoomed ? 2 : 1}) rotate(${rotation}deg)`,
              }}
              className={`max-h-full max-w-full object-contain rounded-lg transition-transform duration-200 select-none ${
                zoomed ? 'cursor-zoom-out' : 'cursor-zoom-in'
              }`}
            />
          )}
        </div>

        {hasMultiple && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            aria-label="Siguiente"
            title="Siguiente (→)"
            className="absolute right-2 sm:right-5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        )}
      </div>

      {/* Pie con descripción y tira de miniaturas estilo WhatsApp */}
      <footer
        onClick={(e) => e.stopPropagation()}
        className="shrink-0 px-4 sm:px-6 pt-2 pb-4 bg-gradient-to-t from-black/85 to-transparent space-y-3"
      >
        {current.caption && (
          <p className="text-sm text-white/90 text-center max-w-2xl mx-auto line-clamp-3">
            {current.caption}
          </p>
        )}

        {hasMultiple && (
          <div className="flex items-center justify-center gap-1.5 overflow-x-auto slim-scroll py-1 px-2">
            {items.map((item, i) => {
              const active = i === index;
              return (
                <button
                  key={`${item.id}_${i}`}
                  ref={active ? activeThumbRef : null}
                  type="button"
                  onClick={() => onIndexChange(i)}
                  aria-label={`Ver elemento ${i + 1}`}
                  className={`relative w-12 h-12 sm:w-14 sm:h-14 rounded-lg overflow-hidden shrink-0 bg-[#15201d] transition-all cursor-pointer ${
                    active
                      ? 'ring-2 ring-white scale-105 opacity-100'
                      : 'opacity-50 hover:opacity-85'
                  }`}
                >
                  {item.type === 'video' ? (
                    <>
                      <video
                        src={`${item.url}#t=0.1`}
                        preload="metadata"
                        muted
                        playsInline
                        className="w-full h-full object-cover pointer-events-none"
                      />
                      <span className="absolute inset-0 bg-black/30 flex items-center justify-center">
                        <Play className="w-3.5 h-3.5 text-white fill-white/80 ml-0.5" />
                      </span>
                    </>
                  ) : (
                    <img
                      src={item.url}
                      alt={item.filename || 'Miniatura'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover pointer-events-none"
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </footer>
    </div>
  );
};
