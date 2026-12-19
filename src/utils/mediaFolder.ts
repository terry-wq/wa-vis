export interface IndexedMediaFolder {
  folderName: string;
  totalFiles: number;
  mediaCount: number;
  jsonFiles: File[];
  urlByRelPath: Map<string, string>;
  urlByBaseName: Map<string, string>;
  allUrls: string[];
}

const MEDIA_EXT_RE = /\.(jpe?g|png|webp|gif|bmp|avif|heic|mp3|ogg|opus|m4a|wav|aac|flac|amr|mp4|m4v|webm|mov|3gp|mkv|avi|pdf|docx?|xlsx?|pptx?|txt|csv|zip|rar)$/i;

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
}

export function indexDataFolder(fileList: FileList): IndexedMediaFolder {
  const urlByRelPath = new Map<string, string>();
  const urlByBaseName = new Map<string, string>();
  const allUrls: string[] = [];
  const jsonFiles: File[] = [];

  const first = fileList[0] as (File & { webkitRelativePath?: string }) | undefined;
  const firstRel = first?.webkitRelativePath ?? '';
  const folderName = firstRel ? firstRel.split('/')[0] : 'data';

  let mediaCount = 0;

  for (let i = 0; i < fileList.length; i++) {
    const file = fileList[i] as File & { webkitRelativePath?: string };
    const relRaw = file.webkitRelativePath || file.name;
    const normRel = normalizePath(relRaw);
    const normBase = normalizePath(file.name);

    // También guardar ruta sin el nombre de la carpeta raíz (ej. "media/foto.jpg")
    const parts = normRel.split('/');
    const normWithoutRoot = parts.length > 1 ? parts.slice(1).join('/') : normRel;

    if (/\.json$/i.test(file.name)) {
      jsonFiles.push(file);
    }

    if (MEDIA_EXT_RE.test(file.name) || file.type.startsWith('image/') || file.type.startsWith('audio/') || file.type.startsWith('video/')) {
      const url = URL.createObjectURL(file);
      allUrls.push(url);
      urlByRelPath.set(normRel, url);
      urlByRelPath.set(normWithoutRoot, url);
      if (!urlByBaseName.has(normBase)) {
        urlByBaseName.set(normBase, url);
      }
      mediaCount++;
    }
  }

  return {
    folderName,
    totalFiles: fileList.length,
    mediaCount,
    jsonFiles,
    urlByRelPath,
    urlByBaseName,
    allUrls,
  };
}

export function resolveMediaFromIndex(
  rawPath: string | undefined,
  folder: IndexedMediaFolder | null
): string | undefined {
  if (!rawPath || !folder) return undefined;
  const norm = normalizePath(rawPath).replace(/^\.\//, '');
  if (folder.urlByRelPath.has(norm)) return folder.urlByRelPath.get(norm);

  // Soporta rutas absolutas de Termux como /data/data/com.termux/files/home/.../data/media/estados/x.jpg
  for (const marker of ['data/media/', 'media/', 'estados/', 'perfiles/']) {
    const idx = norm.lastIndexOf(marker);
    if (idx !== -1) {
      const sub = norm.slice(idx);
      if (folder.urlByRelPath.has(sub)) return folder.urlByRelPath.get(sub);
      const withoutData = sub.replace(/^data\//, '');
      if (folder.urlByRelPath.has(withoutData)) return folder.urlByRelPath.get(withoutData);
    }
  }

  const base = norm.split('/').pop() ?? norm;
  if (folder.urlByBaseName.has(base)) return folder.urlByBaseName.get(base);

  return undefined;
}

export function revokeIndexedMedia(folder: IndexedMediaFolder | null): void {
  if (!folder) return;
  folder.allUrls.forEach((url) => URL.revokeObjectURL(url));
}
