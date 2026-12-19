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
  '.mp4',
  '.webm',
  '.mov',
  '.ogg',
  '.opus',
  '.mp3',
  '.m4a',
  '.wav',
  '.aac',
  '.pdf',
]);

export function resolveConfiguredDataDir(): string {
  const raw = (process.env.DATA_DIR ?? '').trim();
  const base = raw || './data';
  return path.isAbsolute(base) ? path.resolve(base) : path.resolve(process.cwd(), base);
}

export function resolveMediaFileSafe(relInput: string): string | null {
  if (!relInput || typeof relInput !== 'string') return null;
  if (relInput.includes('\0')) return null;

  const dataDir = resolveConfiguredDataDir();
  const mediaBase = path.resolve(dataDir, 'media');
  const cleaned = relInput.replace(/\\/g, '/').replace(/^\/+/, '');
  const resolved = path.resolve(mediaBase, cleaned);

  // Protege contra path traversal exigiendo prefijo exacto con separador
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

  const stat = fs.statSync(resolved);
  if (!stat.isFile()) return null;

  return resolved;
}

function normalizeRutaToMediaRel(rawPath: string): string | null {
  if (!rawPath) return null;
  const slashPath = rawPath.replace(/\\/g, '/');

  // Extrae sufijo relativo bajo data/media/ o media/ (soporta rutas absolutas de Termux)
  const markers = ['/data/media/', 'data/media/', '/media/'];
  for (const m of markers) {
    const idx = slashPath.toLowerCase().lastIndexOf(m);
    if (idx !== -1) {
      return slashPath.slice(idx + m.length).replace(/^\/+/, '');
    }
  }

  // Si empieza por estados/ o perfiles/
  if (/^(estados|perfiles)\//i.test(slashPath)) {
    return slashPath;
  }

  // Si es solo nombre de archivo o subruta relativa
  if (!slashPath.startsWith('/') && !/^[a-zA-Z]:/.test(slashPath)) {
    return slashPath;
  }

  return path.posix.basename(slashPath);
}

function buildSignedUrlFromDbPath(rawPath: string): string | undefined {
  const rel = normalizeRutaToMediaRel(rawPath);
  if (!rel) return undefined;
  const resolved = resolveMediaFileSafe(rel);
  if (!resolved) return undefined;
  return createSignedMediaUrl(rel);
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

function mapWaAppTipo(rawType: unknown, rawPath: string, isViewOnce: boolean): string {
  if (isViewOnce) return 'view_once';
  const s = String(rawType ?? '').trim().toLowerCase();
  const lowerPath = rawPath.toLowerCase();
  if (s === 'view_once') return 'view_once';
  if (s === 'sticker') return 'sticker';
  if (s === 'imagen' || s === 'image' || /\.(jpe?g|png|webp|gif)$/.test(lowerPath)) {
    return 'image';
  }
  if (s === 'video' || /\.(mp4|webm|mov)$/.test(lowerPath)) return 'video';
  if (s === 'audio' || s === 'ptt' || /\.(ogg|opus|mp3|m4a|wav)$/.test(lowerPath)) {
    return 'audio';
  }
  if (s === 'documento' || s === 'document' || /\.(pdf|docx?|xlsx?|zip)$/.test(lowerPath)) {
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
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.ogg') || lower.endsWith('.opus')) return 'audio/ogg; codecs=opus';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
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
      const kind = mapWaAppTipo(r.tipo, rawPath, isViewOnce);
      const mediaUrl = rawPath ? buildSignedUrlFromDbPath(rawPath) : undefined;
      const filename = rawPath ? path.posix.basename(rawPath.replace(/\\/g, '/')) : '';

      const timestamp = toIso(r.timestamp ?? r.fecha_local);
      const contenido = String(r.contenido ?? '');
      const contenidoOriginal = String(r.contenido_original ?? '');
      const editCount = Number(r.editado ?? 0);
      const isDeleted = Number(r.eliminado ?? 0) > 0;
      const editHistory = editsByMsgId.get(id) ?? [];
      const isEdited = editCount > 0 || editHistory.length > 0;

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
        receipts: {
          state: 'read',
          sent_at: timestamp,
          delivered_at: timestamp,
          read_at: timestamp,
        },
        is_edited: isEdited,
        versions: versions.length > 1 ? versions : undefined,
        is_deleted: isDeleted,
        revocation: isDeleted
          ? {
              revoked_at: timestamp,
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
                role: 'member',
                phone: m.telefono ? String(m.telefono) : undefined,
                avatar_url: m.avatar_url ? String(m.avatar_url) : undefined,
              }))
            : [
                {
                  jid: isGroup ? chatId : chatId,
                  name: chatName,
                  role: isGroup ? 'admin' : 'member',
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
        const mediaUrl = rawPath ? buildSignedUrlFromDbPath(rawPath) : undefined;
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
        const isImgOrVid =
          rawPath !== '' ||
          String(r.tipo ?? '').toLowerCase() === 'imagen' ||
          String(r.tipo ?? '').toLowerCase() === 'video';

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
          kind: isImgOrVid ? 'image' : 'text',
          media_url: mediaUrl,
          text: String(r.contenido ?? ''),
          background_hex: '#0D5C48',
          posted_at: postedAt,
          expires_at: expiresAt,
          captured_at: postedAt,
          deleted_early: deletedEarly,
          deleted_at: deletedEarly ? postedAt : undefined,
          view_count: 0,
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
