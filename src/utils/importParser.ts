import {
  ArchiveChat,
  ArchiveMessage,
  ArchivedStatus,
  WaArchive,
} from '../types/archive';

interface RawGenericMessage {
  id?: string;
  message_id?: string;
  sender?: string;
  sender_jid?: string;
  sender_name?: string;
  from_me?: boolean;
  timestamp?: string | number;
  datetime?: string;
  type?: string;
  kind?: string;
  text?: string;
  body?: string;
  text_data?: string;
  is_edited?: boolean;
  is_deleted?: boolean;
  is_revoke?: boolean;
  versions?: ArchiveMessage['versions'];
  revocation?: ArchiveMessage['revocation'];
  receipts?: ArchiveMessage['receipts'];
  reactions?: ArchiveMessage['reactions'];
  media?: ArchiveMessage['media'];
  location?: ArchiveMessage['location'];
  quoted_message_id?: string;
  forwarded?: boolean;
  storage_source?: string;
}

interface RawGenericChat {
  id?: string;
  chat_id?: string;
  jid?: string;
  name?: string;
  chat_name?: string;
  subject?: string;
  is_group?: boolean;
  phone?: string;
  avatar_url?: string;
  description?: string;
  last_activity?: string;
  messages?: RawGenericMessage[];
  participants?: ArchiveChat['participants'];
}

function normalizeTimestamp(val: string | number | undefined): string {
  if (typeof val === 'number') {
    const ms = val < 1e12 ? val * 1000 : val;
    return new Date(ms).toISOString();
  }
  if (typeof val === 'string' && val.trim().length > 0) {
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return new Date().toISOString();
}

function normalizeMessage(
  raw: RawGenericMessage,
  chatId: string,
  index: number,
  fallbackSender: string
): ArchiveMessage {
  const ts = normalizeTimestamp(raw.datetime ?? raw.timestamp);
  const id = raw.id ?? raw.message_id ?? `MSG_${chatId}_${index}`;
  const text = raw.text ?? raw.body ?? raw.text_data ?? '';
  const senderJid = raw.sender_jid ?? raw.sender ?? `${fallbackSender}@s.whatsapp.net`;
  const senderName = raw.sender_name ?? (raw.from_me ? 'Tú' : fallbackSender);
  const kindRaw = (raw.kind ?? raw.type ?? 'text') as ArchiveMessage['kind'];
  const validKinds: ArchiveMessage['kind'][] = [
    'text',
    'image',
    'audio',
    'document',
    'location',
    'video',
    'system',
  ];
  const kind = validKinds.includes(kindRaw) ? kindRaw : 'text';
  const isDeleted = Boolean(raw.is_deleted || raw.is_revoke || raw.revocation);
  const isEdited = Boolean(
    raw.is_edited || (Array.isArray(raw.versions) && raw.versions.length > 1)
  );

  return {
    id,
    chat_id: chatId,
    sender_jid: senderJid,
    sender_name: senderName,
    from_me: Boolean(raw.from_me),
    timestamp: ts,
    kind,
    text,
    quoted_message_id: raw.quoted_message_id,
    media: raw.media,
    location: raw.location,
    receipts: raw.receipts ?? {
      state: 'read',
      sent_at: ts,
      delivered_at: ts,
      read_at: ts,
    },
    reactions: raw.reactions,
    is_edited: isEdited,
    versions: raw.versions,
    is_deleted: isDeleted,
    revocation:
      raw.revocation ??
      (isDeleted
        ? {
            revoked_at: ts,
            revoked_by_jid: senderJid,
            revoked_by_name: senderName,
            scope: 'everyone',
            preserved_text: text || undefined,
          }
        : undefined),
    forwarded: raw.forwarded,
    storage_source: raw.storage_source ?? 'imported/chats.json',
  };
}

function normalizeChat(raw: RawGenericChat, idx: number): ArchiveChat {
  const id = raw.id ?? raw.chat_id ?? raw.jid ?? `chat_${idx}@s.whatsapp.net`;
  const name = raw.name ?? raw.chat_name ?? raw.subject ?? `Conversación ${idx + 1}`;
  const isGroup = Boolean(raw.is_group || id.endsWith('@g.us'));
  const messages = Array.isArray(raw.messages)
    ? raw.messages.map((m, mIdx) => normalizeMessage(m, id, mIdx, name))
    : [];
  const lastActivity =
    raw.last_activity ??
    (messages.length > 0
      ? messages[messages.length - 1].timestamp
      : new Date().toISOString());

  return {
    id,
    name,
    is_group: isGroup,
    phone: raw.phone,
    avatar_url: raw.avatar_url,
    description: raw.description,
    last_activity: lastActivity,
    unread_at_snapshot: 0,
    participants:
      raw.participants && raw.participants.length > 0
        ? raw.participants
        : [
            {
              jid: id,
              name,
              role: isGroup ? 'admin' : 'member',
              phone: raw.phone,
            },
          ],
    messages,
  };
}

export function parseImportedArchive(
  rawJson: string,
  filename: string
): { archive?: WaArchive; error?: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      error: 'El archivo no contiene un JSON válido. Revisa la sintaxis e inténtalo de nuevo.',
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      error: 'La estructura JSON debe ser un objeto con "chats" o un arreglo de conversaciones.',
    };
  }

  const obj = parsed as Record<string, unknown>;
  let chats: ArchiveChat[] = [];
  let statuses: ArchivedStatus[] = [];

  if (Array.isArray(parsed)) {
    chats = (parsed as RawGenericChat[]).map((c, idx) => normalizeChat(c, idx));
  } else if (Array.isArray(obj.chats)) {
    chats = (obj.chats as RawGenericChat[]).map((c, idx) => normalizeChat(c, idx));
    if (Array.isArray(obj.statuses)) {
      statuses = obj.statuses as ArchivedStatus[];
    }
  } else if (Array.isArray(obj.messages)) {
    chats = [
      normalizeChat(
        {
          id: (obj.chat_id as string) ?? 'import_single@s.whatsapp.net',
          name: (obj.chat_name as string) ?? filename.replace(/\.json$/i, ''),
          messages: obj.messages as RawGenericMessage[],
        },
        0
      ),
    ];
  } else {
    return {
      error:
        'No se encontró la clave "chats" ni "messages". Descarga la plantilla JSON de ejemplo para verificar el formato.',
    };
  }

  if (chats.length === 0) {
    return { error: 'El archivo JSON no contiene conversaciones para mostrar.' };
  }

  const existingMeta = obj.metadata as Partial<WaArchive['metadata']> | undefined;

  return {
    archive: {
      metadata: {
        export_id: existingMeta?.export_id ?? `import_${Date.now()}`,
        generated_at: existingMeta?.generated_at ?? new Date().toISOString(),
        source_label: `Archivo importado: ${filename}`,
        owner_jid: existingMeta?.owner_jid ?? 'archivo@s.whatsapp.net',
        owner_name: existingMeta?.owner_name ?? 'Cuenta importada',
        schema_version: existingMeta?.schema_version ?? '1.0',
        storage_paths: existingMeta?.storage_paths ?? [
          {
            path: filename,
            role: 'Origen importado localmente en el navegador',
            format: 'JSON',
            retention: 'Sesión local actual',
          },
        ],
      },
      chats,
      statuses,
    },
  };
}
