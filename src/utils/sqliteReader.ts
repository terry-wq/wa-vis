import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import {
  ArchiveChat,
  ArchiveMessage,
  ArchivedStatus,
  MessageKind,
  ProfilePicEvent,
  ReceiptState,
  SqliteColumnMapping,
  SqliteTableInfo,
  TrackedContactProfile,
  WaArchive,
} from '../types/archive';
import { IndexedMediaFolder, resolveMediaFromIndex } from './mediaFolder';

let sqlPromise: Promise<SqlJsStatic> | null = null;

function getSql(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    sqlPromise = initSqlJs({
      locateFile: () => '/sql-wasm.wasm',
    });
  }
  return sqlPromise;
}

function escapeIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function queryObjects(
  db: Database,
  sql: string,
  params?: Array<string | number | null | Uint8Array>
): Array<Record<string, unknown>> {
  const stmt = db.prepare(sql);
  try {
    if (params) stmt.bind(params);
    const rows: Array<Record<string, unknown>> = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    return rows;
  } finally {
    stmt.free();
  }
}

export function isNativeWaAppSchema(tables: SqliteTableInfo[]): boolean {
  const names = new Set(tables.map((t) => t.name.toLowerCase()));
  if (!names.has('mensajes')) return false;
  const msgCols = new Set(
    (tables.find((t) => t.name.toLowerCase() === 'mensajes')?.columns ?? []).map((c) =>
      c.toLowerCase()
    )
  );
  return (
    msgCols.has('chat_id') &&
    msgCols.has('contenido_original') &&
    msgCols.has('editado') &&
    msgCols.has('eliminado')
  );
}

export async function inspectSqliteSnapshot(file: File): Promise<{
  bytes: Uint8Array;
  tables: SqliteTableInfo[];
  suggestedMapping: SqliteColumnMapping;
  isWaAppNative: boolean;
}> {
  const SQL = await getSql();
  // Copia en memoria: cero file descriptors ni bloqueos sobre historial.db activo con WAL.
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const db = new SQL.Database(bytes);

  try {
    const tableRows = queryObjects(
      db,
      `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`
    );

    const tables: SqliteTableInfo[] = tableRows.map((tr) => {
      const name = String(tr.name);
      const safeName = escapeIdent(name);

      const pragmaRows = queryObjects(db, `PRAGMA table_info(${safeName})`);
      const columns = pragmaRows.map((r) => String(r.name));

      let rowCount = 0;
      try {
        const countRows = queryObjects(db, `SELECT COUNT(*) as c FROM ${safeName}`);
        rowCount = Number(countRows[0]?.c ?? 0);
      } catch {
        rowCount = 0;
      }

      let sampleRows: Array<Record<string, unknown>> = [];
      try {
        sampleRows = queryObjects(db, `SELECT * FROM ${safeName} LIMIT 3`);
      } catch {
        sampleRows = [];
      }

      return { name, rowCount, columns, sampleRows };
    });

    const isWaAppNative = isNativeWaAppSchema(tables);
    const suggestedMapping = inferColumnMapping(tables);
    return { bytes, tables, suggestedMapping, isWaAppNative };
  } finally {
    db.close();
  }
}

function pickTable(tables: SqliteTableInfo[], candidates: string[]): string {
  const lowerMap = new Map(tables.map((t) => [t.name.toLowerCase(), t.name]));
  for (const c of candidates) {
    if (lowerMap.has(c)) return lowerMap.get(c)!;
  }
  for (const c of candidates) {
    const partial = tables.find((t) => t.name.toLowerCase().includes(c));
    if (partial) return partial.name;
  }
  return '';
}

function pickCol(columns: string[], candidates: string[]): string {
  const lowerMap = new Map(columns.map((c) => [c.toLowerCase(), c]));
  for (const cand of candidates) {
    if (lowerMap.has(cand)) return lowerMap.get(cand)!;
  }
  for (const cand of candidates) {
    const partial = columns.find((col) => col.toLowerCase().includes(cand));
    if (partial) return partial;
  }
  return '';
}

export function inferColumnMapping(tables: SqliteTableInfo[]): SqliteColumnMapping {
  const messagesTable =
    pickTable(tables, ['mensajes', 'messages', 'message', 'wa_messages', 'chat_messages']) ||
    tables[0]?.name ||
    '';
  const msgCols = tables.find((t) => t.name === messagesTable)?.columns ?? [];

  const chatsTable = pickTable(tables, ['grupos_wa', 'chats', 'chat', 'conversations', 'conversaciones']);
  const chatCols = tables.find((t) => t.name === chatsTable)?.columns ?? [];

  const editsTable = pickTable(tables, [
    'mensaje_ediciones',
    'message_edits',
    'edits',
    'message_versions',
    'versions',
    'ediciones',
    'history',
  ]);
  const editCols = tables.find((t) => t.name === editsTable)?.columns ?? [];

  const statusesTable = pickTable(tables, [
    'estados',
    'statuses',
    'status',
    'stories',
    'status_updates',
  ]);
  const statusCols = tables.find((t) => t.name === statusesTable)?.columns ?? [];

  return {
    messagesTable,
    msgIdCol: pickCol(msgCols, ['id', 'message_id', 'key_id', '_id']),
    msgChatIdCol: pickCol(msgCols, ['chat_id', 'key_remote_jid', 'remote_jid', 'jid', 'chat_row_id']),
    msgChatNameCol: pickCol(msgCols, ['nombre_chat', 'chat_name', 'conversation_name', 'subject']),
    msgSenderCol: pickCol(msgCols, ['nombre_contacto', 'remitente', 'sender_name', 'push_name', 'sender_jid', 'sender']),
    msgFromMeCol: pickCol(msgCols, ['from_me', 'is_from_me', 'outgoing', 'fromme']),
    msgTextCol: pickCol(msgCols, ['contenido', 'text', 'body', 'text_data', 'content', 'message']),
    msgTimestampCol: pickCol(msgCols, ['timestamp', 'sent_at', 'created_at', 'datetime', 'fecha_local']),
    msgKindCol: pickCol(msgCols, ['tipo', 'type', 'kind', 'message_type', 'media_type']),
    msgMediaPathCol: pickCol(msgCols, ['ruta_archivo', 'media_path', 'file_path', 'local_path', 'attachment_path']),
    msgEditedCol: pickCol(msgCols, ['editado', 'is_edited', 'edited', 'is_edit', 'edit_count']),
    msgDeletedCol: pickCol(msgCols, ['eliminado', 'is_deleted', 'deleted', 'is_revoke', 'revoked']),
    msgOriginalTextCol: pickCol(msgCols, ['contenido_original', 'original_text', 'old_text', 'previous_text']),
    msgStatusCol: pickCol(msgCols, ['receipt_status', 'status', 'ack', 'state']),

    chatsTable,
    chatIdCol: pickCol(chatCols, ['jid', 'chat_id', 'id', '_id']),
    chatNameCol: pickCol(chatCols, ['nombre', 'name', 'chat_name', 'subject', 'display_name']),
    chatIsGroupCol: pickCol(chatCols, ['es_grupo', 'is_group', 'group']),

    editsTable,
    editMsgIdCol: pickCol(editCols, ['mensaje_id', 'message_id', 'msg_id', 'target_id']),
    editOldTextCol: pickCol(editCols, ['texto_anterior', 'old_text', 'previous_text', 'original_text']),
    editNewTextCol: pickCol(editCols, ['texto_nuevo', 'new_text', 'after_text', 'updated_text']),
    editTimestampCol: pickCol(editCols, ['timestamp_edicion', 'edited_at', 'timestamp', 'fecha_local_edicion']),

    statusesTable,
    statusIdCol: pickCol(statusCols, ['id', 'status_id', 'message_id']),
    statusContactCol: pickCol(statusCols, ['nombre_contacto', 'remitente_jid', 'contact_name', 'sender_name']),
    statusTextCol: pickCol(statusCols, ['contenido', 'text', 'caption', 'body']),
    statusMediaCol: pickCol(statusCols, ['ruta_archivo', 'media_path', 'file_path', 'local_path']),
    statusTimestampCol: pickCol(statusCols, ['timestamp', 'posted_at', 'created_at', 'fecha_local']),
    statusDeletedCol: pickCol(statusCols, ['eliminado', 'deleted_early', 'is_deleted', 'deleted']),
  };
}

function toIso(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    const trimmed = value.trim();
    const asNum = Number(trimmed);
    if (Number.isFinite(asNum) && /^\d+$/.test(trimmed)) {
      const ms = asNum < 1e12 ? asNum * 1000 : asNum;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
    const isoAttempt = trimmed.includes(' ') && !trimmed.includes('T')
      ? trimmed.replace(' ', 'T')
      : trimmed;
    const d = new Date(isoAttempt);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return new Date().toISOString();
}

function toBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value > 0;
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    return lower === '1' || lower === 'true' || lower === 'yes' || lower === 'si';
  }
  return false;
}

const VIDEO_EXT_RE = /\.(mp4|m4v|webm|mov|3gp|mkv|avi)$/i;
const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|bmp|avif|heic)$/i;
const AUDIO_EXT_RE = /\.(ogg|opus|mp3|m4a|wav|aac|flac|amr)$/i;
const DOC_EXT_RE = /\.(pdf|docx?|xlsx?|pptx?|txt|csv|zip|rar)$/i;

export function isVideoPathOrType(rawType: unknown, mediaPath: string): boolean {
  const s = String(rawType ?? '').trim().toLowerCase();
  const pathLower = mediaPath.toLowerCase();
  if (VIDEO_EXT_RE.test(pathLower)) return true;
  if (s === 'video' || s === 'video_note' || s === 'ptv' || s.startsWith('video/')) {
    return true;
  }
  if (s === 'gif' && !IMAGE_EXT_RE.test(pathLower)) return true;
  return false;
}

function mapWaAppTipo(rawType: unknown, mediaPath: string, isViewOnce: boolean): MessageKind {
  if (isViewOnce) return 'view_once';
  const s = String(rawType ?? '').trim().toLowerCase();
  const pathLower = mediaPath.toLowerCase();
  if (s === 'view_once') return 'view_once';
  if (s === 'sticker') return 'sticker';
  if (isVideoPathOrType(s, pathLower)) return 'video';
  if (s === 'imagen' || s === 'image' || s === 'photo' || s.startsWith('image/') || IMAGE_EXT_RE.test(pathLower)) {
    return 'image';
  }
  if (s === 'audio' || s === 'ptt' || s === 'voice' || s.startsWith('audio/') || AUDIO_EXT_RE.test(pathLower)) {
    return 'audio';
  }
  if (s === 'documento' || s === 'document' || s === 'pdf' || DOC_EXT_RE.test(pathLower)) {
    return 'document';
  }
  if (s === 'ubicacion' || s === 'location') return 'location';
  return 'text';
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
    const isoAttempt = trimmed.includes(' ') && !trimmed.includes('T')
      ? trimmed.replace(' ', 'T')
      : trimmed;
    const d = new Date(isoAttempt);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  return undefined;
}

function inferReceipt(raw: unknown): ReceiptState {
  if (raw === null || raw === undefined || String(raw).trim() === '') return 'unknown';
  const s = String(raw).trim().toLowerCase();
  if (['read', 'played', 'leido', 'leído', 'visto', '3', '4', '13'].includes(s)) return 'read';
  if (['delivered', 'entregado', 'recibido', '2', '5'].includes(s)) return 'delivered';
  if (['sent', 'enviado', 'server_ack', '1'].includes(s)) return 'sent';
  return 'unknown';
}

function extractRealReceipts(row: Record<string, unknown>, sentAt: string) {
  const deliveredAt =
    toIsoOptional(row.delivered_at) ??
    toIsoOptional(row.entregado_en) ??
    toIsoOptional(row.fecha_entrega);
  const readAt =
    toIsoOptional(row.read_at) ??
    toIsoOptional(row.leido_en) ??
    toIsoOptional(row.fecha_lectura);
  const rawState =
    row.receipt_status ??
    row.estado_entrega ??
    row.estado_lectura ??
    row.ack ??
    row.estado_mensaje ??
    row.estado ??
    row.status;
  let state: ReceiptState = inferReceipt(rawState);
  if (readAt) state = 'read';
  else if (deliveredAt && state === 'unknown') state = 'delivered';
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

function detectWaAppFromMe(row: Record<string, unknown>): boolean {
  if ('from_me' in row && row.from_me !== null && row.from_me !== undefined) {
    return toBool(row.from_me);
  }
  if ('is_from_me' in row && row.is_from_me !== null && row.is_from_me !== undefined) {
    return toBool(row.is_from_me);
  }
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

const MIME_BY_EXT: Record<string, string> = {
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
  '.ogg': 'audio/ogg; codecs=opus',
  '.opus': 'audio/ogg; codecs=opus',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.amr': 'audio/amr',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.zip': 'application/zip',
  '.rar': 'application/vnd.rar',
};

function guessMime(filename: string, kind: MessageKind): string {
  const lower = filename.toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx !== -1) {
    const ext = lower.slice(dotIdx);
    if (MIME_BY_EXT[ext]) return MIME_BY_EXT[ext];
  }
  if (kind === 'image' || kind === 'sticker') return 'image/jpeg';
  if (kind === 'video') return 'video/mp4';
  if (kind === 'audio') return 'audio/ogg';
  if (kind === 'document') return 'application/octet-stream';
  return 'text/plain';
}

function hasTable(db: Database, name: string): boolean {
  const res = queryObjects(
    db,
    `SELECT name FROM sqlite_master WHERE type='table' AND name = ?`,
    [name]
  );
  return res.length > 0;
}

/**
 * Lector nativo exacto para data/historial.db de terry-wq/wa-app (WA Monitor Termux).
 * Lee mensajes, mensaje_ediciones, estados, contactos_monitoreados, grupos_wa, grupo_miembros y fotos_perfil.
 */
export async function buildArchiveFromNativeWaApp(
  bytes: Uint8Array,
  dbFilename: string,
  mediaFolder: IndexedMediaFolder | null
): Promise<WaArchive> {
  const SQL = await getSql();
  const db = new SQL.Database(bytes.slice());

  try {
    // 1. Contactos monitoreados (para avatares, nombres y teléfonos)
    const trackedContacts: TrackedContactProfile[] = [];
    const avatarByKeyOrJid = new Map<string, string>();
    const contactByKey = new Map<string, TrackedContactProfile>();

    if (hasTable(db, 'contactos_monitoreados')) {
      const rows = queryObjects(
        db,
        `SELECT * FROM contactos_monitoreados ORDER BY actualizado_en DESC`
      );
      for (const r of rows) {
        const key = String(r.contacto_key ?? '');
        const jid = String(r.jid ?? '');
        const ultimaRuta = String(r.ultima_ruta_foto ?? '');
        const avatarUrl = resolveMediaFromIndex(ultimaRuta, mediaFolder);
        const item: TrackedContactProfile = {
          contacto_key: key,
          jid,
          nombre: String(r.nombre ?? '') || String(r.telefono ?? '') || key,
          telefono: String(r.telefono ?? ''),
          origen: String(r.origen ?? ''),
          es_contacto: toBool(r.es_contacto),
          grupos: String(r.grupos ?? ''),
          tiene_foto: toBool(r.tiene_foto),
          ultima_ruta_foto: ultimaRuta || undefined,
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
    if (hasTable(db, 'grupos_wa')) {
      const rows = queryObjects(db, `SELECT jid, nombre FROM grupos_wa`);
      for (const r of rows) {
        groupNames.set(String(r.jid ?? ''), String(r.nombre ?? ''));
      }
    }

    const groupMembers = new Map<string, TrackedContactProfile[]>();
    if (hasTable(db, 'grupo_miembros')) {
      const rows = queryObjects(db, `SELECT grupo_jid, contacto_key FROM grupo_miembros`);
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

    // 3. Historial completo de ediciones (mensaje_ediciones)
    const editsByMsgId = new Map<
      string,
      Array<{
        version_num: number;
        texto_anterior: string;
        texto_nuevo: string;
        timestamp: string;
      }>
    >();
    if (hasTable(db, 'mensaje_ediciones')) {
      const rows = queryObjects(
        db,
        `SELECT * FROM mensaje_ediciones ORDER BY mensaje_id, version_num ASC`
      );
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

    // 4. Mensajes (ordenados cronológicamente)
    const msgRows = queryObjects(db, `SELECT * FROM mensajes ORDER BY timestamp ASC`);

    // Pre-calcula el mejor nombre de chat para conversaciones 1:1 (evita nombrar el chat "Tú")
    const inferredChatName = new Map<string, string>();
    const inferredChatPhone = new Map<string, string>();
    for (const r of msgRows) {
      const chatId = String(r.chat_id ?? 'sin_chat');
      const isGroup = toBool(r.es_grupo) || chatId.endsWith('@g.us');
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

    const chatsMap = new Map<string, ArchiveChat>();

    for (const r of msgRows) {
      const id = String(r.id ?? '');
      const chatId = String(r.chat_id ?? 'sin_chat');
      const isGroup = toBool(r.es_grupo) || chatId.endsWith('@g.us');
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
      const senderName = fromMe ? stripSelfSuffix(rawSenderName) || 'Tú' : rawSenderName;

      const isViewOnce = toBool(r.es_view_once) || String(r.tipo ?? '').toLowerCase() === 'view_once';
      const rawPath = String(r.ruta_archivo ?? '').trim();
      const kind = mapWaAppTipo(r.tipo, rawPath, isViewOnce);
      const mediaUrl = resolveMediaFromIndex(rawPath, mediaFolder);
      const filename = rawPath ? rawPath.split(/[\\/]/).pop() ?? rawPath : '';

      const timestamp = toIso(r.timestamp ?? r.fecha_local);
      const contenido = String(r.contenido ?? '');
      const contenidoOriginal = String(r.contenido_original ?? '');
      const editCount = Number(r.editado ?? 0);
      const isDeleted = toBool(r.eliminado);
      const editHistory = editsByMsgId.get(id) ?? [];
      const isEdited = editCount > 0 || editHistory.length > 0;

      const versions: ArchiveMessage['versions'] = [];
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

      const msg: ArchiveMessage = {
        id,
        chat_id: chatId,
        sender_jid: senderJid,
        sender_name: senderName,
        phone: senderPhone || undefined,
        fecha_local: String(r.fecha_local ?? '') || undefined,
        from_me: fromMe,
        timestamp,
        kind,
        raw_tipo: String(r.tipo ?? '').trim() || undefined,
        text: isDeleted ? '' : contenido,
        is_view_once: isViewOnce,
        edit_count: editCount,
        media: rawPath
          ? {
              url: mediaUrl,
              filename: filename || 'archivo',
              mime_type: guessMime(filename, kind),
              size_bytes: 0,
              caption: contenido || undefined,
              storage_path: rawPath,
            }
          : undefined,
        receipts: extractRealReceipts(r, timestamp),
        is_edited: isEdited,
        versions: versions.length > 1 ? versions : undefined,
        is_deleted: isDeleted,
        revocation: isDeleted
          ? {
              revoked_at: extractRealRevocationAt(r),
              revoked_by_jid: senderJid,
              revoked_by_name: fromMe ? 'Tú' : senderName,
              scope: 'everyone',
              preserved_text: contenidoOriginal || contenido || undefined,
            }
          : undefined,
        storage_source: `${dbFilename} → mensajes`,
      };

      const existing = chatsMap.get(chatId);
      if (existing) {
        existing.messages.push(msg);
        if (new Date(timestamp).getTime() > new Date(existing.last_activity).getTime()) {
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
                jid: m.jid,
                name: m.nombre,
                phone: m.telefono || undefined,
                avatar_url: m.avatar_url,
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

    // 5. Estados (tabla estados)
    const statuses: ArchivedStatus[] = [];
    if (hasTable(db, 'estados')) {
      const sRows = queryObjects(db, `SELECT * FROM estados ORDER BY timestamp DESC`);
      for (const r of sRows) {
        const rawPath = String(r.ruta_archivo ?? '').trim();
        const mediaUrl = resolveMediaFromIndex(rawPath, mediaFolder);
        const postedAt = toIso(r.timestamp ?? r.fecha_local);
        const expiresAt = new Date(
          new Date(postedAt).getTime() + 24 * 3600 * 1000
        ).toISOString();
        const remitenteJid = String(r.remitente_jid ?? '');
        const contactName =
          String(r.nombre_contacto ?? '').trim() ||
          String(r.telefono ?? '').trim() ||
          remitenteJid;
        const deletedEarly = toBool(r.eliminado);
        const rawTipo = String(r.tipo ?? '').toLowerCase();
        const isVideo = isVideoPathOrType(rawTipo, rawPath);
        const isImage =
          !isVideo &&
          (rawTipo === 'imagen' ||
            rawTipo === 'image' ||
            rawTipo.startsWith('image/') ||
            IMAGE_EXT_RE.test(rawPath) ||
            (rawPath !== '' && !AUDIO_EXT_RE.test(rawPath) && !DOC_EXT_RE.test(rawPath)));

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
          kind: isVideo ? 'video' : isImage ? 'image' : 'text',
          media_url: mediaUrl,
          text: String(r.contenido ?? ''),
          background_hex: '#0D5C48',
          posted_at: postedAt,
          expires_at: expiresAt,
          captured_at: postedAt,
          deleted_early: deletedEarly,
          deleted_at: deletedEarly ? extractRealRevocationAt(r) : undefined,
          view_count: extractRealViewCount(r),
          fecha_local: String(r.fecha_local ?? '') || undefined,
          raw_tipo: rawTipo || undefined,
          storage_path: rawPath || `${dbFilename} → estados`,
        });
      }
    }

    // 6. Historial de fotos de perfil (tabla fotos_perfil)
    const profileEvents: ProfilePicEvent[] = [];
    if (hasTable(db, 'fotos_perfil')) {
      const pRows = queryObjects(db, `SELECT * FROM fotos_perfil ORDER BY timestamp DESC`);
      for (const r of pRows) {
        const rawPath = String(r.ruta_archivo ?? '').trim();
        const eventoRaw = String(r.evento ?? 'cambio').toLowerCase();
        const evento: ProfilePicEvent['evento'] =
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
          media_url: resolveMediaFromIndex(rawPath, mediaFolder),
          sha256: String(r.sha256 ?? '') || undefined,
          timestamp: toIso(r.timestamp ?? r.fecha_local),
          fecha_local: String(r.fecha_local ?? ''),
        });
      }
    }

    const chats = Array.from(chatsMap.values()).sort(
      (a, b) => new Date(b.last_activity).getTime() - new Date(a.last_activity).getTime()
    );

    return {
      metadata: {
        export_id: `wa_app_${Date.now()}`,
        generated_at: new Date().toISOString(),
        source_label: mediaFolder
          ? `wa-app: ${dbFilename} + ${mediaFolder.folderName}/`
          : `wa-app: ${dbFilename}`,
        owner_jid: 'wa-monitor@local',
        owner_name: 'WA Monitor Termux (solo lectura)',
        schema_version: 'terry-wq/wa-app',
        storage_paths: [
          {
            path: `data/${dbFilename}`,
            role: `SQLite WAL leído en snapshot de memoria (${msgRows.length} mensajes, ${statuses.length} estados, ${profileEvents.length} eventos de perfil).`,
            format: 'SQLite 3 (WAL)',
            retention: 'Lectura sin bloqueo',
          },
          {
            path: 'data/media/',
            role: `Adjuntos de chats (imagen, video, audio, sticker, documento, view_once).`,
            format: 'Binario local',
            retention: mediaFolder ? `${mediaFolder.mediaCount} archivos indexados` : 'Selecciona carpeta data/',
          },
          {
            path: 'data/media/estados/',
            role: 'Multimedia de estados capturados antes de expirar.',
            format: 'Binario local',
            retention: 'Persistente',
          },
          {
            path: 'data/media/perfiles/',
            role: 'Historial de fotos de perfil de contactos, chats y grupos.',
            format: 'JPG / PNG',
            retention: 'Persistente',
          },
        ],
      },
      chats,
      statuses,
      trackedContacts,
      profileEvents,
    };
  } finally {
    db.close();
  }
}

export async function buildArchiveFromSqlite(
  bytes: Uint8Array,
  dbFilename: string,
  mapping: SqliteColumnMapping,
  mediaFolder: IndexedMediaFolder | null
): Promise<WaArchive> {
  if (!mapping.messagesTable) {
    throw new Error('Selecciona la tabla de mensajes para cargar la base de datos.');
  }

  const SQL = await getSql();
  const db = new SQL.Database(bytes.slice());

  try {
    const chatMeta = new Map<string, { name: string; isGroup: boolean }>();
    if (mapping.chatsTable && mapping.chatIdCol) {
      const chatRows = queryObjects(db, `SELECT * FROM ${escapeIdent(mapping.chatsTable)}`);
      for (const r of chatRows) {
        const cid = String(r[mapping.chatIdCol] ?? '').trim();
        if (!cid) continue;
        const cname = mapping.chatNameCol
          ? String(r[mapping.chatNameCol] ?? '').trim() || cid
          : cid;
        const isGroup = mapping.chatIsGroupCol
          ? toBool(r[mapping.chatIsGroupCol])
          : cid.endsWith('@g.us');
        chatMeta.set(cid, { name: cname, isGroup });
      }
    }

    const editsByMsgId = new Map<string, Array<{ text: string; recorded_at: string }>>();
    if (mapping.editsTable && mapping.editMsgIdCol && mapping.editOldTextCol) {
      const editRows = queryObjects(db, `SELECT * FROM ${escapeIdent(mapping.editsTable)}`);
      for (const r of editRows) {
        const mid = String(r[mapping.editMsgIdCol] ?? '').trim();
        if (!mid) continue;
        const oldText = String(r[mapping.editOldTextCol] ?? '');
        const recordedAt = mapping.editTimestampCol ? toIso(r[mapping.editTimestampCol]) : new Date().toISOString();
        const list = editsByMsgId.get(mid) ?? [];
        list.push({ text: oldText, recorded_at: recordedAt });
        editsByMsgId.set(mid, list);
      }
    }

    const msgRows = queryObjects(
      db,
      `SELECT * FROM ${escapeIdent(mapping.messagesTable)} LIMIT 5000`
    );

    const chatsMap = new Map<string, ArchiveChat>();

    msgRows.forEach((row, idx) => {
      const id = mapping.msgIdCol
        ? String(row[mapping.msgIdCol] ?? `row_${idx}`)
        : `row_${idx}`;
      const chatId = mapping.msgChatIdCol
        ? String(row[mapping.msgChatIdCol] ?? 'sin_chat')
        : 'principal';
      const meta = chatMeta.get(chatId);
      const chatName =
        meta?.name ||
        (mapping.msgChatNameCol ? String(row[mapping.msgChatNameCol] ?? '').trim() : '') ||
        chatId;
      const isGroup = meta?.isGroup ?? chatId.endsWith('@g.us');

      const fromMe = mapping.msgFromMeCol ? toBool(row[mapping.msgFromMeCol]) : false;
      const senderRaw = mapping.msgSenderCol
        ? String(row[mapping.msgSenderCol] ?? '').trim()
        : '';
      const senderName = fromMe ? 'Tú' : senderRaw || chatName;
      const text = mapping.msgTextCol ? String(row[mapping.msgTextCol] ?? '') : '';
      const timestamp = mapping.msgTimestampCol
        ? toIso(row[mapping.msgTimestampCol])
        : new Date().toISOString();

      const rawMediaPath = mapping.msgMediaPathCol
        ? String(row[mapping.msgMediaPathCol] ?? '').trim()
        : '';
      const kind = mapWaAppTipo(
        mapping.msgKindCol ? row[mapping.msgKindCol] : undefined,
        rawMediaPath,
        false
      );

      const resolvedUrl = resolveMediaFromIndex(rawMediaPath, mediaFolder);
      const filename = rawMediaPath ? rawMediaPath.split(/[\\/]/).pop() ?? rawMediaPath : '';

      const originalTextFromCol = mapping.msgOriginalTextCol
        ? String(row[mapping.msgOriginalTextCol] ?? '').trim()
        : '';
      const deletedFlagRaw = mapping.msgDeletedCol ? row[mapping.msgDeletedCol] : false;
      const isDeleted =
        typeof deletedFlagRaw === 'string' && deletedFlagRaw.length > 4 && !/^(false|no|0)$/i.test(deletedFlagRaw)
          ? true
          : toBool(deletedFlagRaw);

      const editedFlagRaw = mapping.msgEditedCol ? row[mapping.msgEditedCol] : false;
      const relatedEdits = editsByMsgId.get(id) ?? [];
      const isEdited =
        relatedEdits.length > 0 ||
        toBool(editedFlagRaw) ||
        (Boolean(originalTextFromCol) && !isDeleted && originalTextFromCol !== text);

      const versions: ArchiveMessage['versions'] = [];
      if (isEdited) {
        if (relatedEdits.length > 0) {
          relatedEdits
            .sort((a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime())
            .forEach((ed, eIdx) => {
              versions.push({
                version: eIdx + 1,
                text: ed.text,
                recorded_at: ed.recorded_at,
                source_event: eIdx === 0 ? 'initial' : 'protocol_edit',
              });
            });
          if (versions[versions.length - 1]?.text !== text && text) {
            versions.push({
              version: versions.length + 1,
              text,
              recorded_at: timestamp,
              source_event: 'protocol_edit',
            });
          }
        } else if (originalTextFromCol && originalTextFromCol !== text) {
          versions.push(
            {
              version: 1,
              text: originalTextFromCol,
              recorded_at: timestamp,
              source_event: 'initial',
            },
            {
              version: 2,
              text,
              recorded_at: timestamp,
              source_event: 'protocol_edit',
            }
          );
        }
      }

      const receiptState = mapping.msgStatusCol
        ? inferReceipt(row[mapping.msgStatusCol])
        : 'unknown';

      const msg: ArchiveMessage = {
        id,
        chat_id: chatId,
        sender_jid: senderRaw || chatId,
        sender_name: senderName,
        from_me: fromMe,
        timestamp,
        kind,
        text: isDeleted ? '' : text,
        media: rawMediaPath
          ? {
              url: resolvedUrl,
              filename: filename || 'adjunto',
              mime_type: guessMime(filename, kind),
              size_bytes: 0,
              caption: text || undefined,
              storage_path: rawMediaPath,
            }
          : undefined,
        receipts: {
          state: receiptState,
          tracked: receiptState !== 'unknown',
          sent_at: timestamp,
          delivered_at: undefined,
          read_at: undefined,
        },
        is_edited: isEdited,
        versions: versions.length > 1 ? versions : undefined,
        is_deleted: isDeleted,
        revocation: isDeleted
          ? {
              revoked_at: extractRealRevocationAt(row),
              revoked_by_jid: senderRaw || chatId,
              revoked_by_name: senderName,
              scope: 'everyone',
              preserved_text: originalTextFromCol || text || undefined,
            }
          : undefined,
        storage_source: `${dbFilename} → ${mapping.messagesTable}`,
      };

      const existing = chatsMap.get(chatId);
      if (existing) {
        existing.messages.push(msg);
        if (new Date(timestamp).getTime() > new Date(existing.last_activity).getTime()) {
          existing.last_activity = timestamp;
        }
      } else {
        chatsMap.set(chatId, {
          id: chatId,
          name: chatName,
          is_group: isGroup,
          last_activity: timestamp,
          unread_at_snapshot: 0,
          participants: [
            { jid: chatId, name: chatName, role: isGroup ? 'admin' : 'member' },
          ],
          messages: [msg],
        });
      }
    });

    const chats = Array.from(chatsMap.values()).map((c) => ({
      ...c,
      messages: c.messages.sort(
        (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      ),
    }));

    const statuses: ArchivedStatus[] = [];
    if (mapping.statusesTable) {
      const sRows = queryObjects(
        db,
        `SELECT * FROM ${escapeIdent(mapping.statusesTable)} LIMIT 500`
      );
      sRows.forEach((r, idx) => {
        const rawMedia = mapping.statusMediaCol
          ? String(r[mapping.statusMediaCol] ?? '').trim()
          : '';
        const mediaUrl = resolveMediaFromIndex(rawMedia, mediaFolder);
        const postedAt = mapping.statusTimestampCol
          ? toIso(r[mapping.statusTimestampCol])
          : new Date().toISOString();
        const expiresAt = new Date(
          new Date(postedAt).getTime() + 24 * 3600 * 1000
        ).toISOString();
        const contact = mapping.statusContactCol
          ? String(r[mapping.statusContactCol] ?? 'Contacto')
          : 'Contacto';
        const deletedEarly = mapping.statusDeletedCol
          ? toBool(r[mapping.statusDeletedCol])
          : false;

        const isStatusVideo = isVideoPathOrType(r.tipo ?? r.type ?? r.kind, rawMedia);
        statuses.push({
          id: mapping.statusIdCol
            ? String(r[mapping.statusIdCol] ?? `ST_${idx}`)
            : `ST_${idx}`,
          contact_jid: contact,
          contact_name: contact,
          kind: isStatusVideo ? 'video' : rawMedia ? 'image' : 'text',
          media_url: mediaUrl,
          text: mapping.statusTextCol ? String(r[mapping.statusTextCol] ?? '') : '',
          background_hex: '#0D5C48',
          posted_at: postedAt,
          expires_at: expiresAt,
          captured_at: postedAt,
          deleted_early: deletedEarly,
          deleted_at: deletedEarly ? extractRealRevocationAt(r) : undefined,
          view_count: extractRealViewCount(r),
          storage_path: rawMedia || `${dbFilename} → ${mapping.statusesTable}`,
        });
      });
    }

    return {
      metadata: {
        export_id: `sqlite_${Date.now()}`,
        generated_at: new Date().toISOString(),
        source_label: mediaFolder
          ? `${dbFilename} + carpeta ${mediaFolder.folderName}`
          : `Base SQLite: ${dbFilename}`,
        owner_jid: 'local@s.whatsapp.net',
        owner_name: 'Lectura local (solo lectura)',
        schema_version: 'sqlite-snapshot',
        storage_paths: [
          {
            path: dbFilename,
            role: `Instantánea en memoria (${msgRows.length} mensajes leídos sin bloquear el monitor).`,
            format: 'SQLite 3 (solo lectura)',
            retention: 'Sesión local actual',
          },
        ],
      },
      chats,
      statuses,
    };
  } finally {
    db.close();
  }
}
