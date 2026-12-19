import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createSignedMediaUrl } from './auth.ts';

export interface ServerSourceInfo {
  dataDirConfigured: boolean;
  dataDirDisplay: string;
  historyDbFound: boolean;
  mediaDirFound: boolean;
  walActive: boolean;
  lastModifiedIso?: string;
  counts?: {
    mensajes: number;
    mensaje_ediciones: number;
    estados: number;
    contactos_monitoreados: number;
    grupos_wa: number;
    fotos_perfil: number;
  };
}

const ALLOWED_MEDIA_EXTS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.bmp',
  '.avif',
  '.heic',
  '.mp4',
  '.m4v',
  '.webm',
  '.mov',
  '.3gp',
  '.mkv',
  '.avi',
  '.ogg',
  '.opus',
  '.mp3',
  '.m4a',
  '.wav',
  '.aac',
  '.flac',
  '.amr',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.txt',
  '.csv',
  '.zip',
  '.rar',
]);

const MEDIA_MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.3gp': 'video/3gpp',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg; codecs=opus',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.amr': 'audio/amr',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.zip': 'application/zip',
  '.rar': 'application/vnd.rar',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

const MEDIA_SUBFOLDERS = [
  '',
  'videos',
  'imagenes',
  'images',
  'audios',
  'audio',
  'estados',
  'perfiles',
  'documentos',
  'documents',
  'stickers',
  'view_once',
  'attachments',
];

export function getSafeMediaMime(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MEDIA_MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

export function resolveConfiguredDataDir(): string {
  const raw = (process.env.DATA_DIR ?? '').trim();
  const base = raw || './data';
  return path.isAbsolute(base) ? path.resolve(base) : path.resolve(process.cwd(), base);
}

function tryConfinedMediaFile(mediaBase: string, relCandidate: string): { abs: string; rel: string } | null {
  if (!relCandidate || relCandidate.includes('\0')) return null;
  const cleaned = relCandidate.replace(/\\/g, '/').replace(/^\/+/, '');
  const resolved = path.resolve(mediaBase, cleaned);

  if (!resolved.startsWith(mediaBase + path.sep)) {
    return null;
  }

  const ext = path.extname(resolved).toLowerCase();
  if (!ALLOWED_MEDIA_EXTS.has(ext)) {
    return null;
  }

  if (!fs.existsSync(resolved)) {
    return null;
  }

  try {
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) return null;
    const normRel = path.relative(mediaBase, resolved).replace(/\\/g, '/');
    return { abs: resolved, rel: normRel };
  } catch {
    return null;
  }
}

export function resolveMediaFileSafe(relInput: string): string | null {
  if (!relInput || typeof relInput !== 'string') return null;
  if (relInput.includes('\0')) return null;

  const dataDir = resolveConfiguredDataDir();
  const mediaBase = path.resolve(dataDir, 'media');
  const direct = tryConfinedMediaFile(mediaBase, relInput);
  if (direct) return direct.abs;

  // Fallback seguro por nombre base dentro de subcarpetas conocidas de media/
  const baseName = path.posix.basename(relInput.replace(/\\/g, '/'));
  if (!baseName || baseName === '.' || baseName === '..') return null;

  for (const sub of MEDIA_SUBFOLDERS) {
    const cand = sub ? path.posix.join(sub, baseName) : baseName;
    const found = tryConfinedMediaFile(mediaBase, cand);
    if (found) return found.abs;
  }

  return null;
}

function normalizeRutaToMediaRel(rawPath: string): string | null {
  if (!rawPath) return null;
  const slashPath = rawPath.replace(/\\/g, '/').trim();

  // Extrae sufijo relativo bajo data/media/ o media/ (soporta rutas absolutas de Termux)
  const markers = ['/data/media/', 'data/media/', '/media/', 'media/'];
  const lower = slashPath.toLowerCase();
  for (const m of markers) {
    const idx = lower.lastIndexOf(m);
    if (idx !== -1) {
      return slashPath.slice(idx + m.length).replace(/^\/+/, '');
    }
  }

  // Si empieza por subcarpeta conocida dentro de media/
  if (/^(estados|perfiles|videos|imagenes|images|audios|audio|documentos|documents|stickers|view_once|attachments)\//i.test(slashPath)) {
    return slashPath;
  }

  // Si es solo nombre de archivo o subruta relativa
  if (!slashPath.startsWith('/') && !/^[a-zA-Z]:/.test(slashPath)) {
    return slashPath.replace(/^\.\//, '');
  }

  return path.posix.basename(slashPath);
}

function resolveMediaFromDbPath(rawPath: string): { url?: string; sizeBytes: number } {
  const rel = normalizeRutaToMediaRel(rawPath);
  if (!rel) return { sizeBytes: 0 };

  const dataDir = resolveConfiguredDataDir();
  const mediaBase = path.resolve(dataDir, 'media');
  const direct = tryConfinedMediaFile(mediaBase, rel);
  if (direct) {
    let sizeBytes = 0;
    try {
      sizeBytes = fs.statSync(direct.abs).size;
    } catch {
      sizeBytes = 0;
    }
    return { url: createSignedMediaUrl(direct.rel), sizeBytes };
  }

  const baseName = path.posix.basename(rel);
  for (const sub of MEDIA_SUBFOLDERS) {
    const cand = sub ? path.posix.join(sub, baseName) : baseName;
    const found = tryConfinedMediaFile(mediaBase, cand);
    if (found) {
      let sizeBytes = 0;
      try {
        sizeBytes = fs.statSync(found.abs).size;
      } catch {
        sizeBytes = 0;
      }
      return { url: createSignedMediaUrl(found.rel), sizeBytes };
    }
  }

  return { sizeBytes: 0 };
}

function buildSignedUrlFromDbPath(rawPath: string): string | undefined {
  return resolveMediaFromDbPath(rawPath).url;
}

function openReadOnlyDb(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  db.exec('PRAGMA busy_timeout = 10000;');
  db.exec('PRAGMA query_only = ON;');
  return db;
}

function tableExists(db: DatabaseSync, tableName: string): boolean {
  const row = db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(tableName) as { name?: string } | undefined;
  return Boolean(row?.name);
}

function countRows(db: DatabaseSync, tableName: string): number {
  if (!tableExists(db, tableName)) return 0;
  const row = db
    .prepare(`SELECT COUNT(*) AS c FROM "${tableName}"`)
    .get() as { c?: number } | undefined;
  return Number(row?.c ?? 0);
}

function toIso(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    const trimmed = value.trim();
    const num = Number(trimmed);
    if (Number.isFinite(num) && /^\d+$/.test(trimmed)) {
      const ms = num < 1e12 ? num * 1000 : num;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
    const iso = trimmed.includes(' ') && !trimmed.includes('T')
      ? trimmed.replace(' ', 'T')
      : trimmed;
    const d = new Date(iso);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return new Date().toISOString();
}

function toIsoOptional(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return undefined;
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      if (!Number.isFinite(num) || num <= 0) return undefined;
      const ms = num < 1e12 ? num * 1000 : num;
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
    }
    const iso = trimmed.includes(' ') && !trimmed.includes('T')
      ? trimmed.replace(' ', 'T')
      : trimmed;
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  return undefined;
}

function parseBoolOpt(value: unknown): boolean | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value > 0;
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (['1', 'true', 'yes', 'si', 'sí'].includes(lower)) return true;
    if (['0', 'false', 'no'].includes(lower)) return false;
  }
  return undefined;
}

function extractRealReceipts(
  row: Record<string, unknown>,
  sentAt: string
): {
  state: 'sent' | 'delivered' | 'read' | 'unknown';
  tracked: boolean;
  sent_at: string;
  delivered_at?: string;
  read_at?: string;
} {
  const deliveredAt =
    toIsoOptional(row.delivered_at) ??
    toIsoOptional(row.entregado_en) ??
    toIsoOptional(row.fecha_entrega) ??
    toIsoOptional(row.timestamp_entrega);
  const readAt =
    toIsoOptional(row.read_at) ??
    toIsoOptional(row.leido_en) ??
    toIsoOptional(row.fecha_lectura) ??
    toIsoOptional(row.timestamp_lectura);

  const readFlag = parseBoolOpt(row.leido ?? row.is_read ?? row.read);
  const deliveredFlag = parseBoolOpt(row.entregado ?? row.is_delivered ?? row.delivered);

  const rawStatus =
    row.receipt_status ??
    row.estado_entrega ??
    row.estado_lectura ??
    row.ack ??
    row.estado_mensaje ??
    row.estado ??
    row.status;

  let state: 'sent' | 'delivered' | 'read' | 'unknown' = 'unknown';

  if (readAt || readFlag === true) {
    state = 'read';
  } else if (deliveredAt || deliveredFlag === true) {
    state = 'delivered';
  } else if (rawStatus !== null && rawStatus !== undefined && String(rawStatus).trim() !== '') {
    const s = String(rawStatus).trim().toLowerCase();
    if (['read', 'played', 'leido', 'leído', 'visto', '3', '4', '13'].includes(s)) {
      state = 'read';
    } else if (['delivered', 'entregado', 'recibido', '2', '5'].includes(s)) {
      state = 'delivered';
    } else if (['sent', 'enviado', 'server_ack', '1'].includes(s)) {
      state = 'sent';
    }
  } else if (readFlag === false || deliveredFlag === false) {
    state = 'sent';
  }

  return {
    state,
    tracked: state !== 'unknown' || Boolean(deliveredAt || readAt),
    sent_at: sentAt,
    delivered_at: deliveredAt,
    read_at: readAt,
  };
}

function extractRealRevocationAt(row: Record<string, unknown>): string | undefined {
  return (
    toIsoOptional(row.revoked_at) ??
    toIsoOptional(row.deleted_at) ??
    toIsoOptional(row.eliminado_en) ??
    toIsoOptional(row.fecha_eliminacion) ??
    toIsoOptional(row.timestamp_eliminacion)
  );
}

function extractRealViewCount(row: Record<string, unknown>): number | undefined {
  for (const key of ['view_count', 'vistas', 'views', 'numero_vistas']) {
    if (key in row && row[key] !== null && row[key] !== undefined && row[key] !== '') {
      const n = Number(row[key]);
      if (Number.isFinite(n) && n >= 0) return n;
    }
  }
  return undefined;
}

function extractRealSizeBytes(row: Record<string, unknown>, diskSize: number): number {
  if (diskSize > 0) return diskSize;
  for (const key of ['size_bytes', 'tamano_bytes', 'tamano', 'file_size', 'size']) {
    if (key in row && row[key] !== null && row[key] !== undefined && row[key] !== '') {
      const n = Number(row[key]);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return 0;
}

function extractQuotedMessageId(row: Record<string, unknown>): string | undefined {
  for (const key of ['quoted_message_id', 'quoted_id', 'reply_to_id', 'respuesta_a', 'mensaje_citado_id']) {
    const val = String(row[key] ?? '').trim();
    if (val) return val;
  }
  return undefined;
}

function isVideoPathOrType(rawType: unknown, rawPath: string): boolean {
  const s = String(rawType ?? '').trim().toLowerCase();
  const lowerPath = rawPath.toLowerCase();
  if (s === 'video' || s === 'video_note' || s === 'ptv' || s === 'gif' || s.startsWith('video/')) {
    return true;
  }
  return /\.(mp4|m4v|webm|mov|3gp|mkv|avi)$/.test(lowerPath);
}

function mapWaAppTipo(rawType: unknown, rawPath: string, isViewOnce: boolean): string {
  if (isViewOnce) return 'view_once';
  const s = String(rawType ?? '').trim().toLowerCase();
  const lowerPath = rawPath.toLowerCase();
  if (s === 'view_once') return 'view_once';
  if (s === 'sticker') return 'sticker';
  // Prioriza extensión real del archivo para evitar mostrar videos como imágenes
  if (isVideoPathOrType(rawType, rawPath)) return 'video';
  if (
    s === 'imagen' ||
    s === 'image' ||
    s.startsWith('image/') ||
    /\.(jpe?g|png|webp|gif|bmp|avif|heic)$/.test(lowerPath)
  ) {
    return 'image';
  }
  if (
    s === 'audio' ||
    s === 'ptt' ||
    s === 'nota_de_voz' ||
    s.startsWith('audio/') ||
    /\.(ogg|opus|mp3|m4a|wav|aac|flac|amr)$/.test(lowerPath)
  ) {
    return 'audio';
  }
  if (
    s === 'documento' ||
    s === 'document' ||
    /\.(pdf|docx?|xlsx?|pptx?|txt|csv|zip|rar)$/.test(lowerPath)
  ) {
    return 'document';
  }
  if (s === 'ubicacion' || s === 'location') return 'location';
  return 'text';
}

function detectWaAppFromMe(row: Record<string, unknown>): boolean {
  if ('from_me' in row && row.from_me !== null && row.from_me !== undefined) {
    const v = row.from_me;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v > 0;
    if (typeof v === 'string') return /^(1|true|yes|si)$/i.test(v.trim());
  }
  if ('is_from_me' in row && row.is_from_me !== null && row.is_from_me !== undefined) {
    const v = row.is_from_me;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v > 0;
    if (typeof v === 'string') return /^(1|true|yes|si)$/i.test(v.trim());
  }

  const ownerPhone = (process.env.OWNER_PHONE ?? '').replace(/\D/g, '');
  const rowPhone = String(row.telefono ?? '').replace(/\D/g, '');
  if (ownerPhone && rowPhone && rowPhone === ownerPhone) {
    return true;
  }

  // Exacto según terry-wq/wa-app internal/whatsapp/handler.go (resolveContactAndPhone):
  // cuando isFromMe=true guarda "Tú" o "<Nombre> (Tú)"
  const nombre = String(row.nombre_contacto ?? '').trim();
  const remitente = String(row.remitente ?? '').trim();
  const selfNameRe = /^(t[uú]|yo|me)$/i;
  const selfSuffixRe = /\((t[uú]|yo|me)\)(\s*\(\+?\d+\))?$/i;

  if (selfNameRe.test(nombre) || selfSuffixRe.test(nombre)) return true;
  if (selfNameRe.test(remitente) || selfSuffixRe.test(remitente)) return true;

  return false;
}

function stripSelfSuffix(name: string): string {
  return name.replace(/\s*\((t[uú]|yo|me)\)(\s*\(\+?\d+\))?\s*$/i, '').trim();
}

function guessMime(filename: string, kind: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (MEDIA_MIME_BY_EXT[ext]) return MEDIA_MIME_BY_EXT[ext];
  if (kind === 'image' || kind === 'sticker') return 'image/jpeg';
  if (kind === 'video') return 'video/mp4';
  if (kind === 'audio') return 'audio/ogg';
  return 'application/octet-stream';
}

export function getPublicDataStatus(): {
  dataDirConfigured: boolean;
  historyDbFound: boolean;
  mediaDirFound: boolean;
} {
  const dataDir = resolveConfiguredDataDir();
  const dbPath = path.join(dataDir, 'historial.db');
  const mediaPath = path.join(dataDir, 'media');
  return {
    dataDirConfigured: Boolean((process.env.DATA_DIR ?? '').trim()),
    historyDbFound: fs.existsSync(dbPath) && fs.statSync(dbPath).isFile(),
    mediaDirFound: fs.existsSync(mediaPath) && fs.statSync(mediaPath).isDirectory(),
  };
}

export function inspectConfiguredDataDir(): ServerSourceInfo {
  const dataDir = resolveConfiguredDataDir();
  const dbPath = path.join(dataDir, 'historial.db');
  const mediaPath = path.join(dataDir, 'media');
  const walPath = `${dbPath}-wal`;

  const historyDbFound = fs.existsSync(dbPath) && fs.statSync(dbPath).isFile();
  const mediaDirFound = fs.existsSync(mediaPath) && fs.statSync(mediaPath).isDirectory();
  const walActive = fs.existsSync(walPath);

  const info: ServerSourceInfo = {
    dataDirConfigured: Boolean((process.env.DATA_DIR ?? '').trim()),
    dataDirDisplay: (process.env.DATA_DIR ?? '').trim() || './data',
    historyDbFound,
    mediaDirFound,
    walActive,
  };

  if (!historyDbFound) return info;

  try {
    info.lastModifiedIso = fs.statSync(dbPath).mtime.toISOString();
    const db = openReadOnlyDb(dbPath);
    try {
      info.counts = {
        mensajes: countRows(db, 'mensajes'),
        mensaje_ediciones: countRows(db, 'mensaje_ediciones'),
        estados: countRows(db, 'estados'),
        contactos_monitoreados: countRows(db, 'contactos_monitoreados'),
        grupos_wa: countRows(db, 'grupos_wa'),
        fotos_perfil: countRows(db, 'fotos_perfil'),
      };
    } finally {
      db.close();
    }
  } catch {
    // Mantiene flags básicos si aún se está inicializando el archivo
  }

  return info;
}

export function readWaAppArchiveFromEnv(): {
  ok: true;
  archive: Record<string, unknown>;
} | {
  ok: false;
  status: number;
  error: string;
} {
  const dataDir = resolveConfiguredDataDir();
  const dbPath = path.join(dataDir, 'historial.db');
  const displayDir = (process.env.DATA_DIR ?? '').trim() || './data';

  if (!fs.existsSync(dbPath)) {
    return {
      ok: false,
      status: 404,
      error: `No se encontró historial.db dentro de DATA_DIR ("${displayDir}"). Verifica la variable DATA_DIR en tu .env.`,
    };
  }

  let db: DatabaseSync;
  try {
    db = openReadOnlyDb(dbPath);
  } catch (err) {
    return {
      ok: false,
      status: 500,
      error: `No se pudo abrir historial.db en modo solo lectura: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  try {
    if (!tableExists(db, 'mensajes')) {
      return {
        ok: false,
        status: 422,
        error: 'El archivo historial.db no contiene la tabla "mensajes" esperada de terry-wq/wa-app.',
      };
    }

    // 1. Contactos monitoreados
    const trackedContacts: Array<Record<string, unknown>> = [];
    const avatarByKeyOrJid = new Map<string, string>();
    const contactByKey = new Map<string, Record<string, unknown>>();

    if (tableExists(db, 'contactos_monitoreados')) {
      const rows = db
        .prepare(`SELECT * FROM contactos_monitoreados ORDER BY actualizado_en DESC`)
        .all() as Array<Record<string, unknown>>;

      for (const r of rows) {
        const key = String(r.contacto_key ?? '');
        const jid = String(r.jid ?? '');
        const rawRuta = String(r.ultima_ruta_foto ?? '');
        const avatarUrl = buildSignedUrlFromDbPath(rawRuta);

        const item = {
          contacto_key: key,
          jid,
          nombre: String(r.nombre ?? '') || String(r.telefono ?? '') || key,
          telefono: String(r.telefono ?? ''),
          origen: String(r.origen ?? ''),
          es_contacto: Number(r.es_contacto ?? 0) > 0,
          grupos: String(r.grupos ?? ''),
          tiene_foto: Number(r.tiene_foto ?? 0) > 0,
          ultima_ruta_foto: rawRuta || undefined,
          avatar_url: avatarUrl,
          ultima_revision: toIso(r.ultima_revision),
          actualizado_en: toIso(r.actualizado_en),
        };
        trackedContacts.push(item);
        if (key) contactByKey.set(key, item);
        if (avatarUrl) {
          if (jid) {
            avatarByKeyOrJid.set(jid, avatarUrl);
            const bare = jid.split('@')[0].split(':')[0];
            if (bare) avatarByKeyOrJid.set(bare, avatarUrl);
          }
          if (key) avatarByKeyOrJid.set(key, avatarUrl);
          const digits = String(r.telefono ?? '').replace(/\D/g, '');
          if (digits) avatarByKeyOrJid.set(digits, avatarUrl);
        }
      }
    }

    // 2. Grupos y miembros
    const groupNames = new Map<string, string>();
    if (tableExists(db, 'grupos_wa')) {
      const rows = db.prepare(`SELECT jid, nombre FROM grupos_wa`).all() as Array<
        Record<string, unknown>
      >;
      for (const r of rows) {
        groupNames.set(String(r.jid ?? ''), String(r.nombre ?? ''));
      }
    }

    const groupMembers = new Map<string, Array<Record<string, unknown>>>();
    if (tableExists(db, 'grupo_miembros')) {
      const rows = db
        .prepare(`SELECT grupo_jid, contacto_key FROM grupo_miembros`)
        .all() as Array<Record<string, unknown>>;
      for (const r of rows) {
        const gjid = String(r.grupo_jid ?? '');
        const ckey = String(r.contacto_key ?? '');
        const contact = contactByKey.get(ckey);
        if (contact) {
          const list = groupMembers.get(gjid) ?? [];
          list.push(contact);
          groupMembers.set(gjid, list);
        }
      }
    }

    // 3. Historial de ediciones
    const editsByMsgId = new Map<
      string,
      Array<{
        version_num: number;
        texto_anterior: string;
        texto_nuevo: string;
        timestamp: string;
      }>
    >();

    if (tableExists(db, 'mensaje_ediciones')) {
      const rows = db
        .prepare(`SELECT * FROM mensaje_ediciones ORDER BY mensaje_id, version_num ASC`)
        .all() as Array<Record<string, unknown>>;
      for (const r of rows) {
        const mid = String(r.mensaje_id ?? '');
        const list = editsByMsgId.get(mid) ?? [];
        list.push({
          version_num: Number(r.version_num ?? list.length + 1),
          texto_anterior: String(r.texto_anterior ?? ''),
          texto_nuevo: String(r.texto_nuevo ?? ''),
          timestamp: toIso(r.timestamp_edicion ?? r.fecha_local_edicion),
        });
        editsByMsgId.set(mid, list);
      }
    }

    // 4. Mensajes
    const msgRows = db
      .prepare(`SELECT * FROM mensajes ORDER BY timestamp ASC`)
      .all() as Array<Record<string, unknown>>;

    // Pre-calcula el mejor nombre de chat para conversaciones 1:1 (evita nombrar el chat "Tú")
    const inferredChatName = new Map<string, string>();
    const inferredChatPhone = new Map<string, string>();
    for (const r of msgRows) {
      const chatId = String(r.chat_id ?? 'sin_chat');
      const isGroup = Number(r.es_grupo ?? 0) > 0 || chatId.endsWith('@g.us');
      const fromMe = detectWaAppFromMe(r);
      const nc = String(r.nombre_chat ?? '').trim();
      if (nc && !/^(t[uú]|yo|me)$/i.test(nc) && !inferredChatName.has(chatId)) {
        inferredChatName.set(chatId, nc);
      }
      if (!isGroup && !fromMe) {
        const contactName = String(r.nombre_contacto ?? '').trim();
        const phone = String(r.telefono ?? '').trim();
        if (contactName && !inferredChatName.has(chatId)) {
          inferredChatName.set(chatId, contactName);
        }
        if (phone && !inferredChatPhone.has(chatId)) {
          inferredChatPhone.set(chatId, phone);
        }
      }
    }

    const chatsMap = new Map<string, Record<string, unknown>>();

    for (const r of msgRows) {
      const id = String(r.id ?? '');
      const chatId = String(r.chat_id ?? 'sin_chat');
      const isGroup = Number(r.es_grupo ?? 0) > 0 || chatId.endsWith('@g.us');
      const fromMe = detectWaAppFromMe(r);

      const chatJidPhone = !isGroup && chatId.includes('@') ? chatId.split('@')[0].split(':')[0] : '';
      const rawChatName = String(r.nombre_chat ?? '').trim();
      const safeRowChatName =
        rawChatName && !/^(t[uú]|yo|me)$/i.test(rawChatName)
          ? stripSelfSuffix(rawChatName)
          : '';
      const chatName =
        safeRowChatName ||
        groupNames.get(chatId) ||
        inferredChatName.get(chatId) ||
        (!isGroup && !fromMe ? String(r.nombre_contacto ?? '').trim() : '') ||
        chatJidPhone ||
        chatId;

      const senderJid = String(r.remitente ?? chatId);
      const senderPhone = String(r.telefono ?? '');
      const rawSenderName = String(r.nombre_contacto ?? '').trim() || senderPhone || senderJid;
      const senderName = fromMe
        ? stripSelfSuffix(rawSenderName) || 'Tú'
        : rawSenderName;

      const isViewOnce =
        Number(r.es_view_once ?? 0) > 0 ||
        String(r.tipo ?? '').toLowerCase() === 'view_once';
      const rawPath = String(r.ruta_archivo ?? '').trim();
      const rawTipo = String(r.tipo ?? '').trim();
      const kind = mapWaAppTipo(rawTipo, rawPath, isViewOnce);
      const resolvedMedia = rawPath ? resolveMediaFromDbPath(rawPath) : { sizeBytes: 0 };
      const filename = rawPath ? path.posix.basename(rawPath.replace(/\\/g, '/')) : '';

      const timestamp = toIso(r.timestamp ?? r.fecha_local);
      const contenido = String(r.contenido ?? '');
      const contenidoOriginal = String(r.contenido_original ?? '');
      const editCount = Number(r.editado ?? 0);
      const isDeleted = Number(r.eliminado ?? 0) > 0;
      const editHistory = editsByMsgId.get(id) ?? [];
      const isEdited = editCount > 0 || editHistory.length > 0;
      const receipts = extractRealReceipts(r, timestamp);
      const revokedAt = isDeleted ? extractRealRevocationAt(r) : undefined;
      const quotedId = extractQuotedMessageId(r);

      const versions: Array<Record<string, unknown>> = [];
      if (editHistory.length > 0) {
        versions.push({
          version: 1,
          text: editHistory[0].texto_anterior || contenidoOriginal,
          recorded_at: timestamp,
          source_event: 'initial',
        });
        editHistory.forEach((eh, idx) => {
          versions.push({
            version: idx + 2,
            text: eh.texto_nuevo,
            recorded_at: eh.timestamp,
            source_event: 'protocol_edit',
          });
        });
      } else if (isEdited && contenidoOriginal && contenidoOriginal !== contenido) {
        versions.push(
          {
            version: 1,
            text: contenidoOriginal,
            recorded_at: timestamp,
            source_event: 'initial',
          },
          {
            version: 2,
            text: contenido,
            recorded_at: timestamp,
            source_event: 'protocol_edit',
          }
        );
      }

      const msg = {
        id,
        chat_id: chatId,
        sender_jid: senderJid,
        sender_name: senderName,
        phone: senderPhone || undefined,
        fecha_local: String(r.fecha_local ?? '') || undefined,
        from_me: fromMe,
        timestamp,
        kind,
        raw_tipo: rawTipo || undefined,
        text: isDeleted ? '' : contenido,
        quoted_message_id: quotedId,
        is_view_once: isViewOnce,
        edit_count: editCount,
        media: rawPath
          ? {
              url: resolvedMedia.url,
              filename: filename || 'archivo',
              mime_type: guessMime(filename, kind),
              size_bytes: extractRealSizeBytes(r, resolvedMedia.sizeBytes),
              caption: contenido || undefined,
              storage_path: rawPath,
            }
          : undefined,
        receipts,
        is_edited: isEdited,
        versions: versions.length > 1 ? versions : undefined,
        is_deleted: isDeleted,
        revocation: isDeleted
          ? {
              revoked_at: revokedAt,
              revoked_by_jid: senderJid,
              revoked_by_name: fromMe ? 'Tú' : senderName,
              scope: 'everyone',
              preserved_text: contenidoOriginal || contenido || undefined,
            }
          : undefined,
        storage_source: `${displayDir}/historial.db → mensajes`,
      };

      const existing = chatsMap.get(chatId);
      if (existing) {
        const msgs = existing.messages as Array<Record<string, unknown>>;
        msgs.push(msg);
        if (
          new Date(timestamp).getTime() >
          new Date(String(existing.last_activity)).getTime()
        ) {
          existing.last_activity = timestamp;
        }
      } else {
        const members = groupMembers.get(chatId) ?? [];
        const contactPhone = !isGroup
          ? inferredChatPhone.get(chatId) || (!fromMe ? senderPhone : '') || chatJidPhone || undefined
          : undefined;
        const participants =
          members.length > 0
            ? members.map((m) => ({
                jid: String(m.jid),
                name: String(m.nombre),
                phone: m.telefono ? String(m.telefono) : undefined,
                avatar_url: m.avatar_url ? String(m.avatar_url) : undefined,
              }))
            : isGroup
            ? []
            : [
                {
                  jid: chatId,
                  name: chatName,
                  phone: contactPhone,
                  avatar_url:
                    avatarByKeyOrJid.get(chatId) ??
                    (!fromMe ? avatarByKeyOrJid.get(senderJid) : undefined),
                },
              ];

        const chatBare = chatId.split('@')[0].split(':')[0];
        const chatPhoneDigits = (contactPhone ?? '').replace(/\D/g, '');
        const resolvedAvatar =
          avatarByKeyOrJid.get(chatId) ??
          (chatBare ? avatarByKeyOrJid.get(chatBare) : undefined) ??
          (chatPhoneDigits ? avatarByKeyOrJid.get(chatPhoneDigits) : undefined) ??
          (!isGroup && !fromMe ? avatarByKeyOrJid.get(senderJid) : undefined);

        chatsMap.set(chatId, {
          id: chatId,
          name: chatName,
          is_group: isGroup,
          phone: contactPhone,
          avatar_url: resolvedAvatar,
          last_activity: timestamp,
          unread_at_snapshot: 0,
          participants,
          messages: [msg],
        });
      }
    }

    // 5. Estados
    const statuses: Array<Record<string, unknown>> = [];
    if (tableExists(db, 'estados')) {
      const sRows = db
        .prepare(`SELECT * FROM estados ORDER BY timestamp DESC`)
        .all() as Array<Record<string, unknown>>;

      for (const r of sRows) {
        const rawPath = String(r.ruta_archivo ?? '').trim();
        const rawTipo = String(r.tipo ?? '').trim();
        const resolvedMedia = rawPath ? resolveMediaFromDbPath(rawPath) : { sizeBytes: 0 };
        const postedAt = toIso(r.timestamp ?? r.fecha_local);
        const expiresAt = new Date(
          new Date(postedAt).getTime() + 24 * 3600 * 1000
        ).toISOString();
        const remitenteJid = String(r.remitente_jid ?? '');
        const contactName =
          String(r.nombre_contacto ?? '').trim() ||
          String(r.telefono ?? '').trim() ||
          remitenteJid;
        const deletedEarly = Number(r.eliminado ?? 0) > 0;
        const deletedAt = deletedEarly ? extractRealRevocationAt(r) : undefined;
        const viewCount = extractRealViewCount(r);
        const isVid = isVideoPathOrType(rawTipo, rawPath);
        const isImg =
          !isVid &&
          (rawPath !== '' ||
            ['imagen', 'image'].includes(rawTipo.toLowerCase()));

        const statusBare = remitenteJid.split('@')[0].split(':')[0];
        const statusDigits = String(r.telefono ?? '').replace(/\D/g, '');
        const statusAvatar =
          avatarByKeyOrJid.get(remitenteJid) ??
          (statusBare ? avatarByKeyOrJid.get(statusBare) : undefined) ??
          (statusDigits ? avatarByKeyOrJid.get(statusDigits) : undefined);

        statuses.push({
          id: String(r.id ?? ''),
          contact_jid: remitenteJid,
          contact_name: contactName,
          avatar_url: statusAvatar,
          kind: isVid ? 'video' : isImg ? 'image' : 'text',
          media_url: resolvedMedia.url,
          text: String(r.contenido ?? ''),
          background_hex: '#0D5C48',
          posted_at: postedAt,
          expires_at: expiresAt,
          captured_at: postedAt,
          deleted_early: deletedEarly,
          deleted_at: deletedAt,
          view_count: viewCount,
          fecha_local: String(r.fecha_local ?? '') || undefined,
          raw_tipo: rawTipo || undefined,
          size_bytes: extractRealSizeBytes(r, resolvedMedia.sizeBytes) || undefined,
          storage_path: rawPath || `${displayDir}/historial.db → estados`,
        });
      }
    }

    // 6. Historial de fotos de perfil
    const profileEvents: Array<Record<string, unknown>> = [];
    if (tableExists(db, 'fotos_perfil')) {
      const pRows = db
        .prepare(`SELECT * FROM fotos_perfil ORDER BY timestamp DESC`)
        .all() as Array<Record<string, unknown>>;

      for (const r of pRows) {
        const rawPath = String(r.ruta_archivo ?? '').trim();
        const eventoRaw = String(r.evento ?? 'cambio').toLowerCase();
        const evento =
          eventoRaw === 'inicial' || eventoRaw === 'eliminada' ? eventoRaw : 'cambio';
        profileEvents.push({
          id_registro: Number(r.id_registro ?? 0),
          contacto_key: String(r.contacto_key ?? ''),
          jid: String(r.jid ?? ''),
          nombre_contacto: String(r.nombre_contacto ?? '') || String(r.telefono ?? ''),
          telefono: String(r.telefono ?? ''),
          foto_id: String(r.foto_id ?? ''),
          evento,
          ruta_archivo: rawPath || undefined,
          media_url: rawPath ? buildSignedUrlFromDbPath(rawPath) : undefined,
          sha256: String(r.sha256 ?? '') || undefined,
          timestamp: toIso(r.timestamp ?? r.fecha_local),
          fecha_local: String(r.fecha_local ?? ''),
        });
      }
    }

    const chats = Array.from(chatsMap.values()).sort(
      (a, b) =>
        new Date(String(b.last_activity)).getTime() -
        new Date(String(a.last_activity)).getTime()
    );

    return {
      ok: true,
      archive: {
        metadata: {
          export_id: `env_wa_app_${Date.now()}`,
          generated_at: new Date().toISOString(),
          source_label: `DATA_DIR: ${displayDir}/historial.db (solo lectura)`,
          owner_jid: 'wa-monitor@local',
          owner_name: 'WA Monitor Termux (.env)',
          schema_version: 'terry-wq/wa-app',
          storage_paths: [
            {
              path: `${displayDir}/historial.db`,
              role: `Leído en vivo en modo solo lectura con SQLite WAL (${msgRows.length} mensajes, ${statuses.length} estados, ${profileEvents.length} eventos de perfil).`,
              format: 'SQLite 3 (mode=ro)',
              retention: 'Sin bloqueo para bin/wa-worker',
            },
            {
              path: `${displayDir}/media/`,
              role: 'Servido mediante /api/media con firmas temporales y validación de ruta.',
              format: 'Binario local',
              retention: 'Solo lectura',
            },
            {
              path: `${displayDir}/media/estados/`,
              role: 'Multimedia de estados capturados antes de expirar.',
              format: 'Binario local',
              retention: 'Solo lectura',
            },
            {
              path: `${displayDir}/media/perfiles/`,
              role: 'Historial de fotos de perfil de contactos y grupos.',
              format: 'JPG / PNG',
              retention: 'Solo lectura',
            },
          ],
        },
        chats,
        statuses,
        trackedContacts,
        profileEvents,
      },
    };
  } finally {
    db.close();
  }
}

// ---------------------------------------------------------------------------
// Consultas paginadas (más reciente primero) para infinite scroll real
// ---------------------------------------------------------------------------

function clampLimit(raw: number | undefined, fallback: number, max = 100): number {
  if (!Number.isFinite(raw) || !raw || raw <= 0) return fallback;
  return Math.min(Math.floor(raw), max);
}

function clampOffset(raw: number | undefined): number {
  if (!Number.isFinite(raw) || !raw || raw < 0) return 0;
  return Math.floor(raw);
}

function openConfiguredReadOnlyDb():
  | { ok: true; db: DatabaseSync; displayDir: string }
  | { ok: false; status: number; error: string } {
  const dataDir = resolveConfiguredDataDir();
  const dbPath = path.join(dataDir, 'historial.db');
  const displayDir = (process.env.DATA_DIR ?? '').trim() || './data';

  if (!fs.existsSync(dbPath)) {
    return {
      ok: false,
      status: 404,
      error: `No se encontró historial.db dentro de DATA_DIR ("${displayDir}").`,
    };
  }
  try {
    return { ok: true, db: openReadOnlyDb(dbPath), displayDir };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      error: `No se pudo abrir historial.db: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function buildAvatarMap(db: DatabaseSync): Map<string, string> {
  const map = new Map<string, string>();
  if (!tableExists(db, 'contactos_monitoreados')) return map;
  const rows = db
    .prepare(
      `SELECT contacto_key, jid, telefono, ultima_ruta_foto FROM contactos_monitoreados WHERE ultima_ruta_foto IS NOT NULL AND ultima_ruta_foto != ''`
    )
    .all() as Array<Record<string, unknown>>;
  for (const r of rows) {
    const url = buildSignedUrlFromDbPath(String(r.ultima_ruta_foto ?? ''));
    if (!url) continue;
    const key = String(r.contacto_key ?? '').trim();
    const jid = String(r.jid ?? '').trim();
    const digits = String(r.telefono ?? '').replace(/\D/g, '');
    if (key) map.set(key, url);
    if (jid) {
      map.set(jid, url);
      const bare = jid.split('@')[0].split(':')[0];
      if (bare) map.set(bare, url);
    }
    if (digits) map.set(digits, url);
  }
  return map;
}

function lookupAvatar(
  map: Map<string, string>,
  jid: string,
  phone?: string
): string | undefined {
  if (jid && map.has(jid)) return map.get(jid);
  const bare = jid ? jid.split('@')[0].split(':')[0] : '';
  if (bare && map.has(bare)) return map.get(bare);
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits && map.has(digits)) return map.get(digits);
  return undefined;
}

function buildMessageFromRow(
  r: Record<string, unknown>,
  displayDir: string,
  editHistory: Array<{
    version_num: number;
    texto_anterior: string;
    texto_nuevo: string;
    timestamp: string;
  }>
): Record<string, unknown> {
  const id = String(r.id ?? '');
  const chatId = String(r.chat_id ?? 'sin_chat');
  const fromMe = detectWaAppFromMe(r);
  const senderJid = String(r.remitente ?? chatId);
  const senderPhone = String(r.telefono ?? '');
  const rawSenderName =
    String(r.nombre_contacto ?? '').trim() || senderPhone || senderJid;
  const senderName = fromMe ? stripSelfSuffix(rawSenderName) || 'Tú' : rawSenderName;

  const isViewOnce =
    Number(r.es_view_once ?? 0) > 0 ||
    String(r.tipo ?? '').toLowerCase() === 'view_once';
  const rawPath = String(r.ruta_archivo ?? '').trim();
  const rawTipo = String(r.tipo ?? '').trim();
  const kind = mapWaAppTipo(rawTipo, rawPath, isViewOnce);
  const resolvedMedia = rawPath ? resolveMediaFromDbPath(rawPath) : { sizeBytes: 0 };
  const filename = rawPath ? path.posix.basename(rawPath.replace(/\\/g, '/')) : '';

  const timestamp = toIso(r.timestamp ?? r.fecha_local);
  const contenido = String(r.contenido ?? '');
  const contenidoOriginal = String(r.contenido_original ?? '');
  const editCount = Number(r.editado ?? 0);
  const isDeleted = Number(r.eliminado ?? 0) > 0;
  const isEdited = editCount > 0 || editHistory.length > 0;
  const receipts = extractRealReceipts(r, timestamp);
  const revokedAt = isDeleted ? extractRealRevocationAt(r) : undefined;
  const quotedId = extractQuotedMessageId(r);

  const versions: Array<Record<string, unknown>> = [];
  if (editHistory.length > 0) {
    versions.push({
      version: 1,
      text: editHistory[0].texto_anterior || contenidoOriginal,
      recorded_at: timestamp,
      source_event: 'initial',
    });
    editHistory.forEach((eh, idx) => {
      versions.push({
        version: idx + 2,
        text: eh.texto_nuevo,
        recorded_at: eh.timestamp,
        source_event: 'protocol_edit',
      });
    });
  } else if (isEdited && contenidoOriginal && contenidoOriginal !== contenido) {
    versions.push(
      {
        version: 1,
        text: contenidoOriginal,
        recorded_at: timestamp,
        source_event: 'initial',
      },
      {
        version: 2,
        text: contenido,
        recorded_at: timestamp,
        source_event: 'protocol_edit',
      }
    );
  }

  return {
    id,
    chat_id: chatId,
    sender_jid: senderJid,
    sender_name: senderName,
    phone: senderPhone || undefined,
    fecha_local: String(r.fecha_local ?? '') || undefined,
    from_me: fromMe,
    timestamp,
    kind,
    raw_tipo: rawTipo || undefined,
    text: isDeleted ? '' : contenido,
    quoted_message_id: quotedId,
    is_view_once: isViewOnce,
    edit_count: editCount,
    media: rawPath
      ? {
          url: resolvedMedia.url,
          filename: filename || 'archivo',
          mime_type: guessMime(filename, kind),
          size_bytes: extractRealSizeBytes(r, resolvedMedia.sizeBytes),
          caption: contenido || undefined,
          storage_path: rawPath,
        }
      : undefined,
    receipts,
    is_edited: isEdited,
    versions: versions.length > 1 ? versions : undefined,
    is_deleted: isDeleted,
    revocation: isDeleted
      ? {
          revoked_at: revokedAt,
          revoked_by_jid: senderJid,
          revoked_by_name: fromMe ? 'Tú' : senderName,
          scope: 'everyone',
          preserved_text: contenidoOriginal || contenido || undefined,
        }
      : undefined,
    storage_source: `${displayDir}/historial.db → mensajes`,
  };
}

function loadEditsForMessageIds(
  db: DatabaseSync,
  ids: string[]
): Map<
  string,
  Array<{
    version_num: number;
    texto_anterior: string;
    texto_nuevo: string;
    timestamp: string;
  }>
> {
  const map = new Map<
    string,
    Array<{
      version_num: number;
      texto_anterior: string;
      texto_nuevo: string;
      timestamp: string;
    }>
  >();
  if (ids.length === 0 || !tableExists(db, 'mensaje_ediciones')) return map;
  const placeholders = ids.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT * FROM mensaje_ediciones WHERE mensaje_id IN (${placeholders}) ORDER BY mensaje_id, version_num ASC`
    )
    .all(...ids) as Array<Record<string, unknown>>;
  for (const r of rows) {
    const mid = String(r.mensaje_id ?? '');
    const list = map.get(mid) ?? [];
    list.push({
      version_num: Number(r.version_num ?? list.length + 1),
      texto_anterior: String(r.texto_anterior ?? ''),
      texto_nuevo: String(r.texto_nuevo ?? ''),
      timestamp: toIso(r.timestamp_edicion ?? r.fecha_local_edicion),
    });
    map.set(mid, list);
  }
  return map;
}

export function queryWaChatsPage(opts: {
  limit?: number;
  offset?: number;
  q?: string;
  filter?: string;
}) {
  const opened = openConfiguredReadOnlyDb();
  if (!opened.ok) return opened;
  const { db, displayDir } = opened;
  const limit = clampLimit(opts.limit, 25, 80);
  const offset = clampOffset(opts.offset);
  const q = (opts.q ?? '').trim().toLowerCase();
  const filter = (opts.filter ?? 'all').trim().toLowerCase();

  try {
    if (!tableExists(db, 'mensajes')) {
      return {
        ok: false as const,
        status: 422,
        error: 'historial.db no contiene la tabla "mensajes".',
      };
    }

    const whereParts: string[] = [];
    const params: Array<string | number> = [];

    if (q) {
      const like = `%${q}%`;
      whereParts.push(
        `(LOWER(COALESCE(chat_id,'')) LIKE ? OR LOWER(COALESCE(nombre_chat,'')) LIKE ? OR LOWER(COALESCE(nombre_contacto,'')) LIKE ? OR LOWER(COALESCE(contenido,'')) LIKE ? OR LOWER(COALESCE(contenido_original,'')) LIKE ?)`
      );
      params.push(like, like, like, like, like);
    }

    const havingParts: string[] = [];
    if (filter === 'edited') {
      havingParts.push(`SUM(CASE WHEN COALESCE(editado, 0) > 0 THEN 1 ELSE 0 END) > 0`);
    } else if (filter === 'deleted') {
      havingParts.push(`SUM(CASE WHEN COALESCE(eliminado, 0) > 0 THEN 1 ELSE 0 END) > 0`);
    } else if (filter === 'groups') {
      havingParts.push(
        `(MAX(CASE WHEN COALESCE(es_grupo, 0) > 0 THEN 1 ELSE 0 END) = 1 OR chat_id LIKE '%@g.us')`
      );
    }

    const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
    const havingSql =
      havingParts.length > 0 ? `HAVING ${havingParts.join(' AND ')}` : '';

    const countSql = `
      SELECT COUNT(*) AS total FROM (
        SELECT chat_id
        FROM mensajes
        ${whereSql}
        GROUP BY chat_id
        ${havingSql}
      ) sub
    `;
    const totalRow = db.prepare(countSql).get(...params) as { total?: number } | undefined;
    const total = Number(totalRow?.total ?? 0);

    const groupedSql = `
      SELECT
        chat_id,
        MAX(timestamp) AS last_ts,
        COUNT(*) AS msg_count,
        SUM(CASE WHEN COALESCE(editado, 0) > 0 THEN 1 ELSE 0 END) AS edited_count,
        SUM(CASE WHEN COALESCE(eliminado, 0) > 0 THEN 1 ELSE 0 END) AS deleted_count,
        MAX(CASE WHEN COALESCE(es_grupo, 0) > 0 THEN 1 ELSE 0 END) AS is_group_flag
      FROM mensajes
      ${whereSql}
      GROUP BY chat_id
      ${havingSql}
      ORDER BY last_ts DESC, chat_id ASC
      LIMIT ? OFFSET ?
    `;

    const groupedRows = db
      .prepare(groupedSql)
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    const avatarMap = buildAvatarMap(db);
    const groupNames = new Map<string, string>();
    if (tableExists(db, 'grupos_wa')) {
      const gRows = db.prepare(`SELECT jid, nombre FROM grupos_wa`).all() as Array<
        Record<string, unknown>
      >;
      for (const gr of gRows) {
        groupNames.set(String(gr.jid ?? ''), String(gr.nombre ?? ''));
      }
    }

    const groupMembersByJid = new Map<string, Array<Record<string, unknown>>>();
    if (tableExists(db, 'grupo_miembros') && tableExists(db, 'contactos_monitoreados')) {
      const gmRows = db
        .prepare(
          `SELECT gm.grupo_jid, cm.jid, cm.nombre, cm.telefono, cm.ultima_ruta_foto
           FROM grupo_miembros gm
           INNER JOIN contactos_monitoreados cm ON cm.contacto_key = gm.contacto_key`
        )
        .all() as Array<Record<string, unknown>>;
      for (const gm of gmRows) {
        const gjid = String(gm.grupo_jid ?? '');
        if (!gjid) continue;
        const list = groupMembersByJid.get(gjid) ?? [];
        const rawFoto = String(gm.ultima_ruta_foto ?? '');
        list.push({
          jid: String(gm.jid ?? ''),
          name: String(gm.nombre ?? '') || String(gm.telefono ?? '') || String(gm.jid ?? ''),
          phone: String(gm.telefono ?? '') || undefined,
          avatar_url: rawFoto ? buildSignedUrlFromDbPath(rawFoto) : undefined,
        });
        groupMembersByJid.set(gjid, list);
      }
    }

    const latestStmt = db.prepare(
      `SELECT * FROM mensajes WHERE chat_id = ? ORDER BY timestamp DESC, id DESC LIMIT 1`
    );
    const peerStmt = db.prepare(
      `SELECT nombre_chat, nombre_contacto, telefono FROM mensajes WHERE chat_id = ? ORDER BY timestamp DESC LIMIT 20`
    );

    const chats = groupedRows.map((g) => {
      const chatId = String(g.chat_id ?? 'sin_chat');
      const isGroup = Number(g.is_group_flag ?? 0) > 0 || chatId.endsWith('@g.us');
      const lastRow = latestStmt.get(chatId) as Record<string, unknown> | undefined;
      const sampleRows = peerStmt.all(chatId) as Array<Record<string, unknown>>;

      let inferredName = '';
      let inferredPhone = '';
      for (const sr of sampleRows) {
        const nc = String(sr.nombre_chat ?? '').trim();
        if (nc && !/^(t[uú]|yo|me)$/i.test(nc) && !inferredName) {
          inferredName = stripSelfSuffix(nc);
        }
        if (!isGroup && !detectWaAppFromMe(sr)) {
          const contact = String(sr.nombre_contacto ?? '').trim();
          const ph = String(sr.telefono ?? '').trim();
          if (contact && !inferredName) inferredName = contact;
          if (ph && !inferredPhone) inferredPhone = ph;
        }
      }

      const bareJid = !isGroup && chatId.includes('@') ? chatId.split('@')[0].split(':')[0] : '';
      const chatName =
        groupNames.get(chatId) || inferredName || bareJid || chatId;
      const contactPhone = !isGroup ? inferredPhone || bareJid || undefined : undefined;
      const lastMsg = lastRow ? buildMessageFromRow(lastRow, displayDir, []) : null;
      const lastActivity = toIso(g.last_ts ?? lastRow?.fecha_local);
      const avatarUrl = lookupAvatar(avatarMap, chatId, contactPhone);
      const realMembers = isGroup ? groupMembersByJid.get(chatId) ?? [] : [];

      return {
        id: chatId,
        name: chatName,
        is_group: isGroup,
        phone: contactPhone,
        avatar_url: avatarUrl,
        last_activity: lastActivity,
        unread_at_snapshot: 0,
        message_count: Number(g.msg_count ?? 0),
        edited_count: Number(g.edited_count ?? 0),
        deleted_count: Number(g.deleted_count ?? 0),
        last_message: lastMsg,
        participants: isGroup
          ? realMembers
          : [
              {
                jid: chatId,
                name: chatName,
                phone: contactPhone,
                avatar_url: avatarUrl,
              },
            ],
        messages: lastMsg ? [lastMsg] : [],
      };
    });

    const totalMsgs = countRows(db, 'mensajes');
    const totalStatuses = countRows(db, 'estados');
    const totalProfileEvents = countRows(db, 'fotos_perfil');
    const auditRow = db
      .prepare(
        `SELECT COUNT(*) AS c FROM mensajes WHERE COALESCE(editado, 0) > 0 OR COALESCE(eliminado, 0) > 0`
      )
      .get() as { c?: number } | undefined;

    return {
      ok: true as const,
      chats,
      total,
      hasMore: offset + chats.length < total,
      nextOffset: offset + chats.length,
      stats: {
        messages: totalMsgs,
        statuses: totalStatuses,
        profileEvents: totalProfileEvents,
        auditEvents: Number(auditRow?.c ?? 0),
      },
      metadata: {
        export_id: `env_wa_app_paged`,
        generated_at: new Date().toISOString(),
        source_label: `DATA_DIR: ${displayDir}/historial.db (paginado · solo lectura)`,
        owner_jid: 'wa-monitor@local',
        owner_name: 'WA Monitor Termux (.env)',
        schema_version: 'terry-wq/wa-app',
        storage_paths: [
          {
            path: `${displayDir}/historial.db`,
            role: `Lectura paginada en vivo (${totalMsgs} mensajes, ${totalStatuses} estados, ${totalProfileEvents} eventos de perfil).`,
            format: 'SQLite 3 (mode=ro)',
            retention: 'Sin bloqueo para bin/wa-worker',
          },
          {
            path: `${displayDir}/media/`,
            role: 'Servido mediante /api/media con firmas temporales y validación de ruta.',
            format: 'Binario local',
            retention: 'Solo lectura',
          },
        ],
      },
    };
  } finally {
    db.close();
  }
}

export function queryWaChatMessagesPage(opts: {
  chatId: string;
  limit?: number;
  offset?: number;
  q?: string;
  filter?: string;
}) {
  const opened = openConfiguredReadOnlyDb();
  if (!opened.ok) return opened;
  const { db, displayDir } = opened;
  const limit = clampLimit(opts.limit, 35, 100);
  const offset = clampOffset(opts.offset);
  const q = (opts.q ?? '').trim().toLowerCase();
  const filter = (opts.filter ?? 'all').trim().toLowerCase();

  try {
    if (!tableExists(db, 'mensajes')) {
      return {
        ok: false as const,
        status: 422,
        error: 'historial.db no contiene la tabla "mensajes".',
      };
    }

    const whereParts: string[] = ['chat_id = ?'];
    const params: Array<string | number> = [opts.chatId];

    if (filter === 'changes') {
      whereParts.push('(COALESCE(editado, 0) > 0 OR COALESCE(eliminado, 0) > 0)');
    }
    if (q) {
      const like = `%${q}%`;
      whereParts.push(
        `(LOWER(COALESCE(contenido,'')) LIKE ? OR LOWER(COALESCE(contenido_original,'')) LIKE ? OR LOWER(COALESCE(nombre_contacto,'')) LIKE ?)`
      );
      params.push(like, like, like);
    }

    const whereSql = `WHERE ${whereParts.join(' AND ')}`;
    const totalRow = db
      .prepare(`SELECT COUNT(*) AS total FROM mensajes ${whereSql}`)
      .get(...params) as { total?: number } | undefined;
    const total = Number(totalRow?.total ?? 0);

    // Trae siempre los más recientes primero y luego revierte el lote para orden visual de chat (recientes abajo)
    const rows = db
      .prepare(
        `SELECT * FROM mensajes ${whereSql} ORDER BY timestamp DESC, id DESC LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    const ids = rows.map((r) => String(r.id ?? '')).filter(Boolean);
    const editsMap = loadEditsForMessageIds(db, ids);

    const messages = rows
      .map((r) =>
        buildMessageFromRow(r, displayDir, editsMap.get(String(r.id ?? '')) ?? [])
      )
      .reverse();

    return {
      ok: true as const,
      messages,
      total,
      hasMore: offset + rows.length < total,
      nextOffset: offset + rows.length,
    };
  } finally {
    db.close();
  }
}

export function queryWaAuditPage(opts: {
  limit?: number;
  offset?: number;
  q?: string;
  type?: string;
}) {
  const opened = openConfiguredReadOnlyDb();
  if (!opened.ok) return opened;
  const { db, displayDir } = opened;
  const limit = clampLimit(opts.limit, 30, 100);
  const offset = clampOffset(opts.offset);
  const q = (opts.q ?? '').trim().toLowerCase();
  const type = (opts.type ?? 'all').trim().toLowerCase();

  try {
    if (!tableExists(db, 'mensajes')) {
      return { ok: true as const, events: [], total: 0, editedTotal: 0, deletedTotal: 0, hasMore: false, nextOffset: 0 };
    }

    const summary = db
      .prepare(
        `SELECT
          SUM(CASE WHEN COALESCE(eliminado, 0) > 0 THEN 1 ELSE 0 END) AS deleted_total,
          SUM(CASE WHEN COALESCE(eliminado, 0) = 0 AND COALESCE(editado, 0) > 0 THEN 1 ELSE 0 END) AS edited_total
         FROM mensajes`
      )
      .get() as { deleted_total?: number; edited_total?: number } | undefined;

    const whereParts: string[] = [];
    const params: Array<string | number> = [];

    if (type === 'deleted') {
      whereParts.push('COALESCE(eliminado, 0) > 0');
    } else if (type === 'edited') {
      whereParts.push('(COALESCE(eliminado, 0) = 0 AND COALESCE(editado, 0) > 0)');
    } else {
      whereParts.push('(COALESCE(eliminado, 0) > 0 OR COALESCE(editado, 0) > 0)');
    }

    if (q) {
      const like = `%${q}%`;
      whereParts.push(
        `(LOWER(COALESCE(nombre_chat,'')) LIKE ? OR LOWER(COALESCE(nombre_contacto,'')) LIKE ? OR LOWER(COALESCE(contenido,'')) LIKE ? OR LOWER(COALESCE(contenido_original,'')) LIKE ? OR LOWER(COALESCE(id,'')) LIKE ?)`
      );
      params.push(like, like, like, like, like);
    }

    const whereSql = `WHERE ${whereParts.join(' AND ')}`;
    const totalRow = db
      .prepare(`SELECT COUNT(*) AS total FROM mensajes ${whereSql}`)
      .get(...params) as { total?: number } | undefined;
    const total = Number(totalRow?.total ?? 0);

    const rows = db
      .prepare(
        `SELECT * FROM mensajes ${whereSql} ORDER BY timestamp DESC, id DESC LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    const ids = rows.map((r) => String(r.id ?? '')).filter(Boolean);
    const editsMap = loadEditsForMessageIds(db, ids);

    const events = rows.map((r) => {
      const msg = buildMessageFromRow(
        r,
        displayDir,
        editsMap.get(String(r.id ?? '')) ?? []
      ) as Record<string, unknown>;
      const isDeleted = Boolean(msg.is_deleted);
      const versions = Array.isArray(msg.versions)
        ? (msg.versions as Array<{ text: string; recorded_at: string }>)
        : [];
      const firstVer = versions[0];
      const lastVer = versions[versions.length - 1];
      const rev = msg.revocation as { revoked_at?: string; preserved_text?: string } | undefined;
      const chatId = String(msg.chat_id ?? '');
      const rawChat = stripSelfSuffix(String(r.nombre_chat ?? '').trim());
      const chatName =
        rawChat && !/^(t[uú]|yo|me)$/i.test(rawChat)
          ? rawChat
          : String(msg.sender_name ?? chatId);

      return {
        id: `${String(msg.id)}_${isDeleted ? 'del' : 'edit'}`,
        type: isDeleted ? 'deleted' : 'edited',
        timestamp: isDeleted
          ? rev?.revoked_at ?? String(msg.timestamp)
          : lastVer?.recorded_at ?? String(msg.timestamp),
        original_timestamp: firstVer?.recorded_at ?? String(msg.timestamp),
        chat_id: chatId,
        chat_name: chatName,
        is_group: Number(r.es_grupo ?? 0) > 0 || chatId.endsWith('@g.us'),
        message_id: String(msg.id),
        sender_name: String(msg.sender_name ?? ''),
        sender_jid: String(msg.sender_jid ?? ''),
        from_me: Boolean(msg.from_me),
        original_text: isDeleted
          ? rev?.preserved_text ?? String(r.contenido_original ?? r.contenido ?? '')
          : firstVer?.text ?? String(r.contenido_original ?? msg.text ?? ''),
        current_text: isDeleted ? '' : String(msg.text ?? ''),
        version_count: isDeleted ? 1 : Math.max(versions.length, 2),
        message: msg,
      };
    });

    return {
      ok: true as const,
      events,
      total,
      editedTotal: Number(summary?.edited_total ?? 0),
      deletedTotal: Number(summary?.deleted_total ?? 0),
      hasMore: offset + events.length < total,
      nextOffset: offset + events.length,
    };
  } finally {
    db.close();
  }
}

export function queryWaStatusContactsPage(opts: {
  limit?: number;
  offset?: number;
  q?: string;
  filter?: string;
}) {
  const opened = openConfiguredReadOnlyDb();
  if (!opened.ok) return opened;
  const { db } = opened;
  const limit = clampLimit(opts.limit, 25, 80);
  const offset = clampOffset(opts.offset);
  const q = (opts.q ?? '').trim().toLowerCase();
  const filter = (opts.filter ?? 'all').trim().toLowerCase();

  try {
    if (!tableExists(db, 'estados')) {
      return {
        ok: true as const,
        contacts: [],
        total: 0,
        totalStatuses: 0,
        totalDeleted: 0,
        hasMore: false,
        nextOffset: 0,
      };
    }

    const summary = db
      .prepare(
        `SELECT COUNT(*) AS total_statuses, SUM(CASE WHEN COALESCE(eliminado, 0) > 0 THEN 1 ELSE 0 END) AS total_deleted FROM estados`
      )
      .get() as { total_statuses?: number; total_deleted?: number } | undefined;

    const whereParts: string[] = [];
    const params: Array<string | number> = [];

    if (q) {
      const like = `%${q}%`;
      whereParts.push(
        `(LOWER(COALESCE(nombre_contacto,'')) LIKE ? OR LOWER(COALESCE(remitente_jid,'')) LIKE ? OR LOWER(COALESCE(telefono,'')) LIKE ? OR LOWER(COALESCE(contenido,'')) LIKE ?)`
      );
      params.push(like, like, like, like);
    }

    const havingSql =
      filter === 'deleted'
        ? 'HAVING SUM(CASE WHEN COALESCE(eliminado, 0) > 0 THEN 1 ELSE 0 END) > 0'
        : '';
    const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
    const keyExpr = `COALESCE(NULLIF(TRIM(remitente_jid), ''), COALESCE(NULLIF(TRIM(nombre_contacto), ''), 'desconocido'))`;

    const totalRow = db
      .prepare(
        `SELECT COUNT(*) AS total FROM (SELECT ${keyExpr} AS ckey FROM estados ${whereSql} GROUP BY ckey ${havingSql}) sub`
      )
      .get(...params) as { total?: number } | undefined;
    const total = Number(totalRow?.total ?? 0);

    const rows = db
      .prepare(
        `SELECT
          ${keyExpr} AS ckey,
          MAX(remitente_jid) AS remitente_jid,
          MAX(nombre_contacto) AS nombre_contacto,
          MAX(telefono) AS telefono,
          COUNT(*) AS total_count,
          SUM(CASE WHEN COALESCE(eliminado, 0) > 0 THEN 1 ELSE 0 END) AS deleted_count,
          MAX(timestamp) AS last_ts
         FROM estados
         ${whereSql}
         GROUP BY ckey
         ${havingSql}
         ORDER BY last_ts DESC, ckey ASC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    const avatarMap = buildAvatarMap(db);
    const latestStmt = db.prepare(
      `SELECT contenido, tipo, ruta_archivo FROM estados WHERE ${keyExpr} = ? ORDER BY timestamp DESC, id DESC LIMIT 1`
    );

    const contacts = rows.map((r) => {
      const key = String(r.ckey ?? '');
      const jid = String(r.remitente_jid ?? key);
      const phone = String(r.telefono ?? '');
      const name = String(r.nombre_contacto ?? '').trim() || phone || jid;
      const latest = latestStmt.get(key) as Record<string, unknown> | undefined;
      const latestContent = String(latest?.contenido ?? '').trim();
      const latestPath = String(latest?.ruta_archivo ?? '').trim();
      const latestIsVid = isVideoPathOrType(latest?.tipo, latestPath);
      const latestHasMedia = Boolean(latestPath);

      return {
        key,
        jid,
        name,
        avatar_url: lookupAvatar(avatarMap, jid, phone),
        totalCount: Number(r.total_count ?? 0),
        deletedCount: Number(r.deleted_count ?? 0),
        lastPostedAt: toIso(r.last_ts),
        latestText:
          latestContent ||
          (latestIsVid ? 'Video sin texto' : latestHasMedia ? 'Imagen sin texto' : 'Estado'),
      };
    });

    return {
      ok: true as const,
      contacts,
      total,
      totalStatuses: Number(summary?.total_statuses ?? 0),
      totalDeleted: Number(summary?.total_deleted ?? 0),
      hasMore: offset + contacts.length < total,
      nextOffset: offset + contacts.length,
    };
  } finally {
    db.close();
  }
}

export function queryWaStatusesPage(opts: {
  contactKey?: string;
  limit?: number;
  offset?: number;
  filter?: string;
}) {
  const opened = openConfiguredReadOnlyDb();
  if (!opened.ok) return opened;
  const { db, displayDir } = opened;
  const limit = clampLimit(opts.limit, 18, 60);
  const offset = clampOffset(opts.offset);
  const filter = (opts.filter ?? 'all').trim().toLowerCase();
  const keyExpr = `COALESCE(NULLIF(TRIM(remitente_jid), ''), COALESCE(NULLIF(TRIM(nombre_contacto), ''), 'desconocido'))`;

  try {
    if (!tableExists(db, 'estados')) {
      return { ok: true as const, statuses: [], total: 0, hasMore: false, nextOffset: 0 };
    }

    const whereParts: string[] = [];
    const params: Array<string | number> = [];

    if (opts.contactKey) {
      whereParts.push(`${keyExpr} = ?`);
      params.push(opts.contactKey);
    }
    if (filter === 'image') {
      whereParts.push(
        `(LOWER(COALESCE(tipo,'')) IN ('imagen','image') OR (COALESCE(ruta_archivo,'') != '' AND LOWER(COALESCE(tipo,'')) NOT IN ('video','video_note','ptv','gif') AND LOWER(ruta_archivo) NOT LIKE '%.mp4' AND LOWER(ruta_archivo) NOT LIKE '%.mov' AND LOWER(ruta_archivo) NOT LIKE '%.webm' AND LOWER(ruta_archivo) NOT LIKE '%.3gp' AND LOWER(ruta_archivo) NOT LIKE '%.mkv' AND LOWER(ruta_archivo) NOT LIKE '%.m4v'))`
      );
    } else if (filter === 'video') {
      whereParts.push(
        `(LOWER(COALESCE(tipo,'')) IN ('video','video_note','ptv','gif') OR LOWER(COALESCE(ruta_archivo,'')) LIKE '%.mp4' OR LOWER(COALESCE(ruta_archivo,'')) LIKE '%.mov' OR LOWER(COALESCE(ruta_archivo,'')) LIKE '%.webm' OR LOWER(COALESCE(ruta_archivo,'')) LIKE '%.3gp' OR LOWER(COALESCE(ruta_archivo,'')) LIKE '%.mkv' OR LOWER(COALESCE(ruta_archivo,'')) LIKE '%.m4v')`
      );
    } else if (filter === 'text') {
      whereParts.push(
        `(COALESCE(ruta_archivo, '') = '' AND LOWER(COALESCE(tipo,'')) NOT IN ('imagen','video','image','video_note','ptv','gif'))`
      );
    } else if (filter === 'deleted') {
      whereParts.push(`COALESCE(eliminado, 0) > 0`);
    }

    const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
    const totalRow = db
      .prepare(`SELECT COUNT(*) AS total FROM estados ${whereSql}`)
      .get(...params) as { total?: number } | undefined;
    const total = Number(totalRow?.total ?? 0);

    const rows = db
      .prepare(
        `SELECT * FROM estados ${whereSql} ORDER BY timestamp DESC, id DESC LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    const avatarMap = buildAvatarMap(db);
    const statuses = rows.map((r) => {
      const rawPath = String(r.ruta_archivo ?? '').trim();
      const rawTipo = String(r.tipo ?? '').trim();
      const resolvedMedia = rawPath ? resolveMediaFromDbPath(rawPath) : { sizeBytes: 0 };
      const postedAt = toIso(r.timestamp ?? r.fecha_local);
      const expiresAt = new Date(
        new Date(postedAt).getTime() + 24 * 3600 * 1000
      ).toISOString();
      const remitenteJid = String(r.remitente_jid ?? '');
      const phone = String(r.telefono ?? '');
      const contactName =
        String(r.nombre_contacto ?? '').trim() || phone || remitenteJid;
      const deletedEarly = Number(r.eliminado ?? 0) > 0;
      const deletedAt = deletedEarly ? extractRealRevocationAt(r) : undefined;
      const viewCount = extractRealViewCount(r);
      const isVid = isVideoPathOrType(rawTipo, rawPath);
      const isImg =
        !isVid &&
        (rawPath !== '' ||
          ['imagen', 'image'].includes(rawTipo.toLowerCase()));

      return {
        id: String(r.id ?? ''),
        contact_jid: remitenteJid,
        contact_name: contactName,
        avatar_url: lookupAvatar(avatarMap, remitenteJid, phone),
        kind: isVid ? 'video' : isImg ? 'image' : 'text',
        media_url: resolvedMedia.url,
        text: String(r.contenido ?? ''),
        background_hex: '#0D5C48',
        posted_at: postedAt,
        expires_at: expiresAt,
        captured_at: postedAt,
        deleted_early: deletedEarly,
        deleted_at: deletedAt,
        view_count: viewCount,
        fecha_local: String(r.fecha_local ?? '') || undefined,
        raw_tipo: rawTipo || undefined,
        size_bytes: extractRealSizeBytes(r, resolvedMedia.sizeBytes) || undefined,
        storage_path: rawPath || `${displayDir}/historial.db → estados`,
      };
    });

    return {
      ok: true as const,
      statuses,
      total,
      hasMore: offset + statuses.length < total,
      nextOffset: offset + statuses.length,
    };
  } finally {
    db.close();
  }
}

export function queryWaProfilesPage(opts: {
  limit?: number;
  offset?: number;
  q?: string;
  filter?: string;
}) {
  const opened = openConfiguredReadOnlyDb();
  if (!opened.ok) return opened;
  const { db } = opened;
  const limit = clampLimit(opts.limit, 25, 80);
  const offset = clampOffset(opts.offset);
  const q = (opts.q ?? '').trim().toLowerCase();
  const filter = (opts.filter ?? 'all').trim().toLowerCase();

  try {
    const map = new Map<
      string,
      {
        key: string;
        jid: string;
        nombre: string;
        telefono: string;
        origen: string;
        grupos: string;
        isGroup: boolean;
        tieneFoto: boolean;
        avatar_url?: string;
        eventCount: number;
        changesCount: number;
        deletedCount: number;
        lastTimestamp: string;
        lastTsMs: number;
      }
    >();
    const keyByJid = new Map<string, string>();

    if (tableExists(db, 'contactos_monitoreados')) {
      const cRows = db
        .prepare(`SELECT * FROM contactos_monitoreados ORDER BY actualizado_en DESC`)
        .all() as Array<Record<string, unknown>>;
      for (const r of cRows) {
        const key = String(r.contacto_key ?? '').trim() || String(r.jid ?? '').trim();
        if (!key) continue;
        const jid = String(r.jid ?? '');
        const tsIso = toIso(r.actualizado_en ?? r.ultima_revision);
        if (jid) keyByJid.set(jid, key);
        const rawRuta = String(r.ultima_ruta_foto ?? '');
        map.set(key, {
          key,
          jid,
          nombre: String(r.nombre ?? '') || String(r.telefono ?? '') || key,
          telefono: String(r.telefono ?? ''),
          origen: String(r.origen ?? '') || (Number(r.es_contacto ?? 0) > 0 ? 'Agenda' : 'Chat'),
          grupos: String(r.grupos ?? ''),
          isGroup: jid.endsWith('@g.us'),
          tieneFoto: Number(r.tiene_foto ?? 0) > 0,
          avatar_url: rawRuta ? buildSignedUrlFromDbPath(rawRuta) : undefined,
          eventCount: 0,
          changesCount: 0,
          deletedCount: 0,
          lastTimestamp: tsIso,
          lastTsMs: new Date(tsIso).getTime() || 0,
        });
      }
    }

    let totalEvents = 0;
    let totalRemoved = 0;

    if (tableExists(db, 'fotos_perfil')) {
      const statsRows = db
        .prepare(
          `SELECT
            contacto_key,
            MAX(jid) AS jid,
            MAX(nombre_contacto) AS nombre_contacto,
            MAX(telefono) AS telefono,
            COUNT(*) AS cnt,
            SUM(CASE WHEN LOWER(COALESCE(evento,'')) = 'cambio' THEN 1 ELSE 0 END) AS changes_cnt,
            SUM(CASE WHEN LOWER(COALESCE(evento,'')) = 'eliminada' THEN 1 ELSE 0 END) AS deleted_cnt,
            MAX(timestamp) AS last_ts
           FROM fotos_perfil
           GROUP BY COALESCE(NULLIF(TRIM(contacto_key), ''), jid)`
        )
        .all() as Array<Record<string, unknown>>;

      for (const r of statsRows) {
        const cnt = Number(r.cnt ?? 0);
        const delCnt = Number(r.deleted_cnt ?? 0);
        totalEvents += cnt;
        totalRemoved += delCnt;

        const rawKey = String(r.contacto_key ?? '').trim();
        const jid = String(r.jid ?? '');
        const targetKey =
          (rawKey && map.has(rawKey) ? rawKey : undefined) ??
          (jid ? keyByJid.get(jid) : undefined) ??
          rawKey ??
          jid;
        if (!targetKey) continue;

        const tsIso = toIso(r.last_ts);
        const tsMs = new Date(tsIso).getTime() || 0;
        const existing = map.get(targetKey);
        if (existing) {
          existing.eventCount += cnt;
          existing.changesCount += Number(r.changes_cnt ?? 0);
          existing.deletedCount += delCnt;
          if (tsMs > existing.lastTsMs) {
            existing.lastTsMs = tsMs;
            existing.lastTimestamp = tsIso;
          }
        } else {
          map.set(targetKey, {
            key: targetKey,
            jid,
            nombre: String(r.nombre_contacto ?? '') || String(r.telefono ?? '') || targetKey,
            telefono: String(r.telefono ?? ''),
            origen: jid.endsWith('@g.us') ? 'Grupo' : 'Historial',
            grupos: '',
            isGroup: jid.endsWith('@g.us'),
            tieneFoto: delCnt < cnt,
            eventCount: cnt,
            changesCount: Number(r.changes_cnt ?? 0),
            deletedCount: delCnt,
            lastTimestamp: tsIso,
            lastTsMs: tsMs,
          });
        }
      }
    }

    const filtered = Array.from(map.values())
      .filter((p) => {
        if (filter === 'changes' && p.changesCount === 0 && p.eventCount < 2) {
          return false;
        }
        if (filter === 'deleted' && p.deletedCount === 0) return false;
        if (filter === 'groups' && !p.isGroup) return false;
        if (!q) return true;
        return (
          p.nombre.toLowerCase().includes(q) ||
          p.telefono.toLowerCase().includes(q) ||
          p.jid.toLowerCase().includes(q) ||
          p.grupos.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.lastTsMs - a.lastTsMs);

    const slice = filtered.slice(offset, offset + limit).map(({ lastTsMs: _omit, ...rest }) => rest);

    return {
      ok: true as const,
      profiles: slice,
      total: filtered.length,
      totalEvents,
      totalRemoved,
      hasMore: offset + slice.length < filtered.length,
      nextOffset: offset + slice.length,
    };
  } finally {
    db.close();
  }
}

export function queryWaProfileEventsPage(opts: {
  profileKey: string;
  jid?: string;
  limit?: number;
  offset?: number;
}) {
  const opened = openConfiguredReadOnlyDb();
  if (!opened.ok) return opened;
  const { db } = opened;
  const limit = clampLimit(opts.limit, 18, 60);
  const offset = clampOffset(opts.offset);

  try {
    if (!tableExists(db, 'fotos_perfil')) {
      return { ok: true as const, events: [], total: 0, hasMore: false, nextOffset: 0 };
    }

    const key = opts.profileKey.trim();
    const jid = (opts.jid ?? '').trim();
    const whereSql = jid
      ? 'WHERE contacto_key = ? OR jid = ?'
      : 'WHERE contacto_key = ? OR jid = ?';
    const params = jid ? [key, jid] : [key, key];

    const totalRow = db
      .prepare(`SELECT COUNT(*) AS total FROM fotos_perfil ${whereSql}`)
      .get(...params) as { total?: number } | undefined;
    const total = Number(totalRow?.total ?? 0);

    const rows = db
      .prepare(
        `SELECT * FROM fotos_perfil ${whereSql} ORDER BY timestamp DESC, id_registro DESC LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    const events = rows.map((r) => {
      const rawPath = String(r.ruta_archivo ?? '').trim();
      const eventoRaw = String(r.evento ?? 'cambio').toLowerCase();
      const evento =
        eventoRaw === 'inicial' || eventoRaw === 'eliminada' ? eventoRaw : 'cambio';
      return {
        id_registro: Number(r.id_registro ?? 0),
        contacto_key: String(r.contacto_key ?? ''),
        jid: String(r.jid ?? ''),
        nombre_contacto: String(r.nombre_contacto ?? '') || String(r.telefono ?? ''),
        telefono: String(r.telefono ?? ''),
        foto_id: String(r.foto_id ?? ''),
        evento,
        ruta_archivo: rawPath || undefined,
        media_url: rawPath ? buildSignedUrlFromDbPath(rawPath) : undefined,
        sha256: String(r.sha256 ?? '') || undefined,
        timestamp: toIso(r.timestamp ?? r.fecha_local),
        fecha_local: String(r.fecha_local ?? ''),
      };
    });

    return {
      ok: true as const,
      events,
      total,
      hasMore: offset + events.length < total,
      nextOffset: offset + events.length,
    };
  } finally {
    db.close();
  }
}

export function queryWaChatMediaGallery(chatId: string, maxItems = 300) {
  const opened = openConfiguredReadOnlyDb();
  if (!opened.ok) return opened;
  const { db } = opened;
  const safeLimit = Math.min(Math.max(Math.floor(maxItems) || 300, 20), 600);

  try {
    if (!tableExists(db, 'mensajes')) {
      return { ok: true as const, items: [] };
    }

    // Solo imágenes, stickers, view_once multimedia y videos (audio y documentos se abren aparte)
    const rows = db
      .prepare(
        `SELECT *
         FROM mensajes
         WHERE chat_id = ?
           AND COALESCE(eliminado, 0) = 0
           AND COALESCE(TRIM(ruta_archivo), '') != ''
         ORDER BY timestamp DESC, id DESC
         LIMIT ?`
      )
      .all(chatId, safeLimit) as Array<Record<string, unknown>>;

    const items: Array<Record<string, unknown>> = [];

    for (const r of rows) {
      const rawPath = String(r.ruta_archivo ?? '').trim();
      if (!rawPath) continue;
      const isViewOnce =
        Number(r.es_view_once ?? 0) > 0 ||
        String(r.tipo ?? '').toLowerCase() === 'view_once';
      const kind = mapWaAppTipo(r.tipo, rawPath, isViewOnce);

      const isVideo =
        kind === 'video' ||
        (kind === 'view_once' && isVideoPathOrType(r.tipo, rawPath));
      const isImage =
        kind === 'image' ||
        kind === 'sticker' ||
        (kind === 'view_once' && !isVideo);

      if (!isVideo && !isImage) continue;

      const resolved = resolveMediaFromDbPath(rawPath);
      if (!resolved.url) continue;

      const fromMe = detectWaAppFromMe(r);
      const rawSender =
        String(r.nombre_contacto ?? '').trim() ||
        String(r.telefono ?? '').trim() ||
        String(r.remitente ?? '');
      const senderName = fromMe ? 'Tú' : rawSender || 'Contacto';
      const filename = path.posix.basename(rawPath.replace(/\\/g, '/'));
      const caption = String(r.contenido ?? '').trim();

      items.push({
        id: String(r.id ?? ''),
        type: isVideo ? 'video' : 'image',
        url: resolved.url,
        caption: caption || undefined,
        filename: filename || undefined,
        senderName,
        timestamp: toIso(r.timestamp ?? r.fecha_local),
        fechaLocal: String(r.fecha_local ?? '').trim() || undefined,
        sizeBytes: extractRealSizeBytes(r, resolved.sizeBytes) || undefined,
      });
    }

    // Orden cronológico: izquierda=anterior, derecha=más reciente (igual que WhatsApp)
    items.reverse();

    return { ok: true as const, items };
  } finally {
    db.close();
  }
}

