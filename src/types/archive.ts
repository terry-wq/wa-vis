export type MessageKind =
  | 'text'
  | 'image'
  | 'audio'
  | 'document'
  | 'location'
  | 'video'
  | 'sticker'
  | 'view_once'
  | 'system';

export type ReceiptState = 'sent' | 'delivered' | 'read' | 'unknown';

export interface MessageVersion {
  version: number;
  text: string;
  recorded_at: string;
  source_event: 'initial' | 'protocol_edit';
}

export interface MessageRevocation {
  revoked_at?: string;
  revoked_by_jid: string;
  revoked_by_name: string;
  scope: 'everyone' | 'sender';
  preserved_text?: string;
  preserved_media_note?: string;
}

export interface MessageReaction {
  emoji: string;
  sender_jid: string;
  sender_name: string;
  timestamp: string;
}

export interface MessageMedia {
  url?: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  duration_sec?: number;
  waveform?: number[];
  caption?: string;
  width?: number;
  height?: number;
  storage_path: string;
}

export interface MessageLocation {
  label: string;
  address: string;
  lat: number;
  lng: number;
}

export interface ReceiptLog {
  state: ReceiptState;
  tracked?: boolean;
  sent_at: string;
  delivered_at?: string;
  read_at?: string;
  read_by?: Array<{ jid: string; name: string; read_at: string }>;
}

export interface ArchiveMessage {
  id: string;
  chat_id: string;
  sender_jid: string;
  sender_name: string;
  from_me: boolean;
  timestamp: string;
  kind: MessageKind;
  text: string;
  quoted_message_id?: string;
  media?: MessageMedia;
  location?: MessageLocation;
  receipts: ReceiptLog;
  reactions?: MessageReaction[];
  is_edited?: boolean;
  edit_count?: number;
  is_view_once?: boolean;
  phone?: string;
  fecha_local?: string;
  versions?: MessageVersion[];
  is_deleted?: boolean;
  revocation?: MessageRevocation;
  forwarded?: boolean;
  raw_tipo?: string;
  storage_source: string;
}

export interface ArchiveParticipant {
  jid: string;
  name: string;
  role?: 'admin' | 'member';
  phone?: string;
  avatar_url?: string;
}

export interface ArchiveChat {
  id: string;
  name: string;
  is_group: boolean;
  phone?: string;
  avatar_url?: string;
  description?: string;
  last_activity: string;
  unread_at_snapshot: number;
  pinned?: boolean;
  muted?: boolean;
  archived?: boolean;
  participants: ArchiveParticipant[];
  messages: ArchiveMessage[];
  message_count?: number;
  edited_count?: number;
  deleted_count?: number;
  last_message?: ArchiveMessage | null;
}

export interface ArchivedStatus {
  id: string;
  contact_jid: string;
  contact_name: string;
  avatar_url?: string;
  kind: 'image' | 'video' | 'text';
  media_url?: string;
  text: string;
  background_hex?: string;
  posted_at: string;
  expires_at: string;
  captured_at: string;
  deleted_early: boolean;
  deleted_at?: string;
  view_count?: number;
  fecha_local?: string;
  raw_tipo?: string;
  size_bytes?: number;
  storage_path: string;
}

export interface MediaGalleryItem {
  id: string;
  type: 'image' | 'video';
  url: string;
  caption?: string;
  filename?: string;
  senderName?: string;
  timestamp?: string;
  fechaLocal?: string;
  sizeBytes?: number;
}

export interface StorageMetadata {
  export_id: string;
  generated_at: string;
  source_label: string;
  owner_jid: string;
  owner_name: string;
  schema_version: string;
  storage_paths: Array<{
    path: string;
    role: string;
    format: string;
    retention: string;
  }>;
}

export interface TrackedContactProfile {
  contacto_key: string;
  jid: string;
  nombre: string;
  telefono: string;
  origen: string;
  es_contacto: boolean;
  grupos: string;
  tiene_foto: boolean;
  ultima_ruta_foto?: string;
  avatar_url?: string;
  ultima_revision: string;
  actualizado_en: string;
}

export interface ProfilePicEvent {
  id_registro: number;
  contacto_key: string;
  jid: string;
  nombre_contacto: string;
  telefono: string;
  foto_id: string;
  evento: 'inicial' | 'cambio' | 'eliminada';
  ruta_archivo?: string;
  media_url?: string;
  sha256?: string;
  timestamp: string;
  fecha_local: string;
}

export interface WaArchive {
  metadata: StorageMetadata;
  chats: ArchiveChat[];
  statuses: ArchivedStatus[];
  trackedContacts?: TrackedContactProfile[];
  profileEvents?: ProfilePicEvent[];
}

export type AppSection = 'chats' | 'statuses' | 'audit' | 'profiles' | 'schema';

export interface AuditEvent {
  id: string;
  type: 'edited' | 'deleted';
  timestamp: string;
  original_timestamp: string;
  chat_id: string;
  chat_name: string;
  is_group: boolean;
  message_id: string;
  sender_name: string;
  sender_jid: string;
  from_me: boolean;
  original_text: string;
  current_text: string;
  version_count: number;
  message: ArchiveMessage;
}

export interface DataSourceConfig {
  dbPath: string;
  dataFolderPath: string;
  readMode: 'snapshot_memory' | 'readonly_uri';
  lastDbName?: string;
  lastDataFolderName?: string;
  dataFilesIndexed?: number;
  lastLoadedAt?: string;
}

export interface SqliteTableInfo {
  name: string;
  rowCount: number;
  columns: string[];
  sampleRows: Array<Record<string, unknown>>;
}

export interface SqliteColumnMapping {
  messagesTable: string;
  msgIdCol: string;
  msgChatIdCol: string;
  msgChatNameCol: string;
  msgSenderCol: string;
  msgFromMeCol: string;
  msgTextCol: string;
  msgTimestampCol: string;
  msgKindCol: string;
  msgMediaPathCol: string;
  msgEditedCol: string;
  msgDeletedCol: string;
  msgOriginalTextCol: string;
  msgStatusCol: string;

  chatsTable: string;
  chatIdCol: string;
  chatNameCol: string;
  chatIsGroupCol: string;

  editsTable: string;
  editMsgIdCol: string;
  editOldTextCol: string;
  editNewTextCol: string;
  editTimestampCol: string;

  statusesTable: string;
  statusIdCol: string;
  statusContactCol: string;
  statusTextCol: string;
  statusMediaCol: string;
  statusTimestampCol: string;
  statusDeletedCol: string;
}
