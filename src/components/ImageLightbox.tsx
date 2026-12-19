import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ImageLightboxProps {
  image: { url: string; caption: string } | null;
  onClose: () => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({
  image,
  onClose,
}) => {
  useEffect(() => {
    if (!image) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [image, onClose]);

  if (!image) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Vista ampliada de imagen"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4 sm:p-8"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Cerrar imagen"
        className="absolute top-5 right-5 p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
      >
        <X className="w-5 h-5" />
      </button>
      <figure
        className="max-w-4xl w-full flex flex-col items-center gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={image.url}
          alt={image.caption}
          referrerPolicy="no-referrer"
          className="max-h-[80vh] w-auto rounded-xl object-contain"
        />
        {image.caption && (
          <figcaption className="text-sm text-white/85 text-center max-w-2xl">
            {image.caption}
          </figcaption>
        )}
      </figure>
    </div>
  );
};
