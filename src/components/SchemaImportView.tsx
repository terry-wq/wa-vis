import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  FolderOpen,
  LogOut,
  Moon,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sun,
  TableProperties,
} from 'lucide-react';
import {
  DataSourceConfig,
  SqliteColumnMapping,
  SqliteTableInfo,
  WaArchive,
} from '../types/archive';
import { downloadTextFile, formatBytes } from '../utils/formatters';
import { parseImportedArchive } from '../utils/importParser';
import {
  indexDataFolder,
  IndexedMediaFolder,
} from '../utils/mediaFolder';
import {
  buildArchiveFromNativeWaApp,
  buildArchiveFromSqlite,
  inspectSqliteSnapshot,
} from '../utils/sqliteReader';

export interface ServerSourceInfoClient {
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

interface SchemaImportViewProps {
  archive: WaArchive;
  isUsingCustomData: boolean;
  sourceConfig: DataSourceConfig;
  mediaFolder: IndexedMediaFolder | null;
  serverSourceInfo: ServerSourceInfoClient | null;
  serverLoadError: string | null;
  serverLoading: boolean;
  userEmail: string;
  isDark: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
  onReloadFromServer: () => void;
  onUpdateSourceConfig: (next: DataSourceConfig) => void;
  onSetMediaFolder: (folder: IndexedMediaFolder) => void;
  onImportArchive: (archive: WaArchive, openChats?: boolean) => void;
  onResetSample: () => void;
}

const EXAMPLE_SCHEMA_JSON = `{
  "metadata": {
    "export_id": "wa_app_snapshot_01",
    "generated_at": "2026-12-18T19:05:00Z",
    "schema_version": "2.1"
  },
  "chats": [
    {
      "id": "5215548291044@s.whatsapp.net",
      "name": "Sofía Méndez",
      "is_group": false,
      "messages": [
        {
          "id": "3EB0A19F8803",
          "sender_name": "Sofía Méndez",
          "from_me": false,
          "timestamp": "2026-12-18T10:04:00Z",
          "kind": "text",
          "text": "Presupuesto final: $482,500 MXN",
          "is_edited": true,
          "versions": [
            { "version": 1, "text": "Presupuesto final: $395,000 MXN", "recorded_at": "2026-12-18T10:04:00Z", "source_event": "initial" },
            { "version": 2, "text": "Presupuesto final: $482,500 MXN", "recorded_at": "2026-12-18T10:14:19Z", "source_event": "protocol_edit" }
          ],
          "is_deleted": false,
          "receipts": { "state": "read", "sent_at": "...", "delivered_at": "...", "read_at": "..." },
          "storage_source": "wa-app.sqlite3"
        }
      ]
    }
  ],
  "statuses": [
    {
      "id": "STATUS_001",
      "contact_name": "Sofía Méndez",
      "kind": "image",
      "text": "Recorrido en obra",
      "posted_at": "2026-12-18T16:05:00Z",
      "deleted_early": false
    }
  ]
}`;

type TabId = 'connect' | 'safety' | 'schema';

interface SelectFieldProps {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  placeholder?: string;
}

const SelectField: React.FC<SelectFieldProps> = ({
  label,
  value,
  options,
  onChange,
  placeholder = '— No usar —',
}) => (
  <label className="block space-y-1">
    <span className="text-[11px] font-medium text-[#4a5d56] dark:text-[#8ca39b]">
      {label}
    </span>
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full h-9 px-2.5 rounded-lg bg-[#f6f9f7] dark:bg-[#16211e] border border-[#d6e0da] dark:border-[#24342f] text-xs font-mono text-[#10201b] dark:text-[#eaf2ef] focus:outline-none focus:border-[#0d7a5f] dark:focus:border-[#2fb892]"
    >
      <option value="">{placeholder}</option>
      {options.map((opt) => (
        <option key={opt} value={opt}>
          {opt}
        </option>
      ))}
    </select>
  </label>
);

export const SchemaImportView: React.FC<SchemaImportViewProps> = ({
  archive,
  isUsingCustomData,
  sourceConfig,
  mediaFolder,
  serverSourceInfo,
  serverLoadError,
  serverLoading,
  userEmail,
  isDark,
  onToggleTheme,
  onLogout,
  onReloadFromServer,
  onUpdateSourceConfig,
  onSetMediaFolder,
  onImportArchive,
  onResetSample,
}) => {
  const dbInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<TabId>('connect');
  const [loadingDb, setLoadingDb] = useState(false);
  const [applying, setApplying] = useState(false);
  const [copied, setCopied] = useState(false);

  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  // Estado del snapshot SQLite inspeccionado en memoria
  const [sqliteBytes, setSqliteBytes] = useState<Uint8Array | null>(null);
  const [sqliteName, setSqliteName] = useState<string>('');
  const [sqliteSize, setSqliteSize] = useState<number>(0);
  const [sqliteTables, setSqliteTables] = useState<SqliteTableInfo[]>([]);
  const [isWaAppNative, setIsWaAppNative] = useState<boolean>(false);
  const [showCustomMapper, setShowCustomMapper] = useState<boolean>(false);
  const [mapping, setMapping] = useState<SqliteColumnMapping | null>(null);

  const handleDbOrJsonFile = async (file: File) => {
    setFeedback(null);
    const lower = file.name.toLowerCase();

    if (lower.endsWith('.json')) {
      const reader = new FileReader();
      reader.onload = () => {
        const result = parseImportedArchive(String(reader.result ?? ''), file.name);
        if (result.error || !result.archive) {
          setFeedback({
            kind: 'error',
            text: result.error ?? 'No se pudo leer el archivo JSON.',
          });
          return;
        }
        onUpdateSourceConfig({
          ...sourceConfig,
          lastDbName: file.name,
          lastLoadedAt: new Date().toISOString(),
        });
        onImportArchive(result.archive, true);
      };
      reader.readAsText(file, 'utf-8');
      return;
    }

    // Lectura SQLite segura en memoria (sin bloqueo al monitor)
    setLoadingDb(true);
    try {
      const inspected = await inspectSqliteSnapshot(file);
      if (inspected.tables.length === 0) {
        setFeedback({
          kind: 'error',
          text: 'El archivo SQLite no contiene tablas de usuario visibles.',
        });
        return;
      }

      setSqliteBytes(inspected.bytes);
      setSqliteName(file.name);
      setSqliteSize(file.size);
      setSqliteTables(inspected.tables);
      setIsWaAppNative(inspected.isWaAppNative);
      setShowCustomMapper(!inspected.isWaAppNative);
      setMapping(inspected.suggestedMapping);

      onUpdateSourceConfig({
        ...sourceConfig,
        lastDbName: file.name,
        dbPath: sourceConfig.dbPath || `./data/${file.name}`,
      });

      setFeedback({
        kind: 'success',
        text: inspected.isWaAppNative
          ? `Esquema oficial de terry-wq/wa-app detectado en "${file.name}" (${inspected.tables.length} tablas). Leído en memoria sin bloquear bin/wa-worker. Pulsa "Abrir historial de wa-app".`
          : `Instantánea leída en memoria sin bloquear "${file.name}" (${inspected.tables.length} tablas detectadas). Revisa el mapeo y pulsa "Cargar conversaciones".`,
      });
    } catch {
      setFeedback({
        kind: 'error',
        text: 'No se pudo abrir el archivo como SQLite válido. Verifica que sea data/historial.db (.db / .sqlite) o un JSON exportado.',
      });
    } finally {
      setLoadingDb(false);
    }
  };

  const handleFolderSelected = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const indexed = indexDataFolder(files);
    onSetMediaFolder(indexed);
    onUpdateSourceConfig({
      ...sourceConfig,
      lastDataFolderName: indexed.folderName,
      dataFilesIndexed: indexed.mediaCount,
      dataFolderPath: sourceConfig.dataFolderPath || `./${indexed.folderName}`,
    });
    setFeedback({
      kind: 'success',
      text: `Carpeta "${indexed.folderName}" indexada en solo lectura: ${indexed.mediaCount} archivos multimedia listos para enlazar con chats, estados y fotos de perfil.`,
    });
  };

  const handleApplySqlite = async () => {
    if (!sqliteBytes) return;
    setApplying(true);
    setFeedback(null);
    try {
      const built =
        isWaAppNative && !showCustomMapper
          ? await buildArchiveFromNativeWaApp(sqliteBytes, sqliteName, mediaFolder)
          : mapping
          ? await buildArchiveFromSqlite(sqliteBytes, sqliteName, mapping, mediaFolder)
          : null;
      if (!built) throw new Error('Selecciona el mapeo de columnas primero.');

      onUpdateSourceConfig({
        ...sourceConfig,
        lastDbName: sqliteName,
        lastLoadedAt: new Date().toISOString(),
      });
      onImportArchive(built, true);
    } catch (err) {
      setFeedback({
        kind: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Error al leer los registros con el mapeo seleccionado.',
      });
    } finally {
      setApplying(false);
    }
  };

  const tableNames = sqliteTables.map((t) => t.name);
  const colsOf = (tName: string) =>
    sqliteTables.find((t) => t.name === tName)?.columns ?? [];

  const handleCopySchema = async () => {
    try {
      await navigator.clipboard.writeText(EXAMPLE_SCHEMA_JSON);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const readonlyUriSnippet = `file:${sourceConfig.dbPath || './data/historial.db'}?mode=ro&_pragma=busy_timeout(10000)&_pragma=query_only(1)`;

  return (
    <div className="flex-1 h-full overflow-y-auto slim-scroll bg-[#f4f7f5] dark:bg-[#0b1110] pb-24 md:pb-12">
      <div className="max-w-5xl mx-auto px-5 sm:px-8 lg:px-10 py-8 space-y-8">
        {/* Cabecera */}
        <div className="pb-6 border-b border-[#dde5e0] dark:border-[#1f2d29] flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
              Origen de datos y rutas (DB y data/)
            </h1>
            <p className="mt-1.5 text-sm text-[#4a5d56] dark:text-[#8ca39b] max-w-2xl">
              Elige la base de datos SQLite y la carpeta <span className="font-mono">data/</span> para
              leer mensajes, ediciones, eliminaciones y estados en modo solo lectura sin bloquear el monitor de WhatsApp.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <div
              role="tablist"
              aria-label="Secciones de configuración"
              className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#e8efeb] dark:bg-[#141f1c]"
            >
              {(
                [
                  ['connect', 'Conexión'],
                  ['safety', 'Sin conflictos'],
                  ['schema', 'JSON'],
                ] as Array<[TabId, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={tab === id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    tab === id
                      ? 'bg-white dark:bg-[#21312c] text-[#10201b] dark:text-[#eaf2ef] shadow-xs'
                      : 'text-[#52665f] dark:text-[#89a098] hover:text-[#10201b] dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {isUsingCustomData && (
              <button
                type="button"
                onClick={onResetSample}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-[#cfd9d3] dark:border-[#24342f] bg-white dark:bg-[#111917] hover:bg-[#edf2ef] dark:hover:bg-[#1a2622] cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Ejemplo
              </button>
            )}
          </div>
        </div>

        {/* Estado en vivo de DATA_DIR configurado en .env */}
        <section className="rounded-2xl bg-white dark:bg-[#111917] border border-[#dde5e0] dark:border-[#1f2d29] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2">
              {serverSourceInfo?.historyDbFound ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0d7a5f] dark:text-[#44cfab]" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
              )}
              <h2 className="font-display text-base font-semibold">
                Origen del servidor (.env):{' '}
                <span className="font-mono text-sm">
                  {serverSourceInfo?.dataDirDisplay ?? 'DATA_DIR=./data'}
                </span>
              </h2>
            </div>

            {serverSourceInfo?.historyDbFound && serverSourceInfo.counts ? (
              <p className="text-xs font-mono tabular-nums text-[#4a5d56] dark:text-[#8ca39b]">
                historial.db conectado · {serverSourceInfo.counts.mensajes} mensajes ·{' '}
                {serverSourceInfo.counts.mensaje_ediciones} ediciones ·{' '}
                {serverSourceInfo.counts.estados} estados ·{' '}
                {serverSourceInfo.counts.fotos_perfil} fotos de perfil
                {serverSourceInfo.walActive ? ' · WAL activo (lectura segura)' : ''}
              </p>
            ) : (
              <p className="text-xs text-[#4a5d56] dark:text-[#8ca39b] leading-relaxed">
                {serverLoadError ??
                  'Configura DATA_DIR, AUTH_EMAIL y AUTH_PASSWORD en tu archivo .env para leer historial.db y media/ directamente desde el servidor.'}
              </p>
            )}
          </div>

          <button
            type="button"
            disabled={serverLoading}
            onClick={onReloadFromServer}
            className="inline-flex items-center justify-center gap-2 h-9 px-4 rounded-lg bg-[#0d7a5f] hover:bg-[#0a634d] dark:bg-[#2fb892] dark:hover:bg-[#26a07e] text-white dark:text-[#081310] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${serverLoading ? 'animate-spin' : ''}`} />
            <span>{serverLoading ? 'Leyendo...' : 'Recargar desde .env'}</span>
          </button>
        </section>

        {/* Referencia de .env */}
        <div className="rounded-xl bg-[#0e1614] text-[#d5ece4] px-4 py-3 text-xs font-mono overflow-x-auto">
          DATA_DIR=&quot;{serverSourceInfo?.dataDirDisplay ?? './data'}&quot; · AUTH_EMAIL=&quot;...&quot; · AUTH_PASSWORD=&quot;...&quot;
        </div>

        {tab === 'connect' && (
          <>
            {/* Dos selectores principales: DB + Carpeta data/ */}
            <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Tarjeta 1: Archivo de Base de Datos */}
              <div className="rounded-2xl bg-white dark:bg-[#111917] border border-[#dde5e0] dark:border-[#1f2d29] p-6 flex flex-col justify-between gap-5">
                <div>
                  <div className="flex items-center gap-2.5 text-[#0d7a5f] dark:text-[#44cfab]">
                    <Database className="w-5 h-5" />
                    <h2 className="font-display text-lg font-semibold text-[#10201b] dark:text-[#eaf2ef]">
                      1. Base de datos (.db / .sqlite)
                    </h2>
                  </div>
                  <p className="mt-2 text-xs text-[#4a5d56] dark:text-[#8ca39b] leading-relaxed">
                    Lee una copia instantánea en memoria RAM. Nunca abre el archivo original en escritura ni genera bloqueos con el monitor.
                  </p>

                  <label className="block mt-4 space-y-1">
                    <span className="text-[11px] font-medium text-[#4a5d56] dark:text-[#8ca39b]">
                      Ruta de referencia en tu equipo o servidor
                    </span>
                    <input
                      type="text"
                      value={sourceConfig.dbPath}
                      onChange={(e) =>
                        onUpdateSourceConfig({
                          ...sourceConfig,
                          dbPath: e.target.value,
                        })
                      }
                      placeholder="/ruta/a/wa-app/data/historial.db"
                      className="w-full h-9 px-3 rounded-lg bg-[#f6f9f7] dark:bg-[#16211e] border border-[#d6e0da] dark:border-[#24342f] text-xs font-mono text-[#10201b] dark:text-[#eaf2ef] focus:outline-none focus:border-[#0d7a5f] dark:focus:border-[#2fb892]"
                    />
                  </label>

                  {sqliteName && (
                    <p className="mt-3 text-xs font-mono tabular-nums text-[#0d7a5f] dark:text-[#5ad6b2]">
                      Seleccionada: {sqliteName} ({formatBytes(sqliteSize)})
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={dbInputRef}
                    type="file"
                    accept=".db,.sqlite,.sqlite3,.db3,.json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleDbOrJsonFile(f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={loadingDb}
                    onClick={() => dbInputRef.current?.click()}
                    className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-[#0d7a5f] hover:bg-[#0a634d] dark:bg-[#2fb892] dark:hover:bg-[#26a07e] text-white dark:text-[#081310] text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    <Database className="w-4 h-4" />
                    <span>
                      {loadingDb ? 'Leyendo snapshot...' : 'Elegir archivo DB o JSON'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Tarjeta 2: Carpeta data/ */}
              <div className="rounded-2xl bg-white dark:bg-[#111917] border border-[#dde5e0] dark:border-[#1f2d29] p-6 flex flex-col justify-between gap-5">
                <div>
                  <div className="flex items-center gap-2.5 text-[#0d7a5f] dark:text-[#44cfab]">
                    <FolderOpen className="w-5 h-5" />
                    <h2 className="font-display text-lg font-semibold text-[#10201b] dark:text-[#eaf2ef]">
                      2. Carpeta de data (media y estados)
                    </h2>
                  </div>
                  <p className="mt-2 text-xs text-[#4a5d56] dark:text-[#8ca39b] leading-relaxed">
                    Indexa imágenes, notas de voz, documentos y estados locales de tu carpeta <span className="font-mono">data/</span> para mostrarlos dentro de cada chat.
                  </p>

                  <label className="block mt-4 space-y-1">
                    <span className="text-[11px] font-medium text-[#4a5d56] dark:text-[#8ca39b]">
                      Ruta de referencia de la carpeta data
                    </span>
                    <input
                      type="text"
                      value={sourceConfig.dataFolderPath}
                      onChange={(e) =>
                        onUpdateSourceConfig({
                          ...sourceConfig,
                          dataFolderPath: e.target.value,
                        })
                      }
                      placeholder="/ruta/a/wa-app/data"
                      className="w-full h-9 px-3 rounded-lg bg-[#f6f9f7] dark:bg-[#16211e] border border-[#d6e0da] dark:border-[#24342f] text-xs font-mono text-[#10201b] dark:text-[#eaf2ef] focus:outline-none focus:border-[#0d7a5f] dark:focus:border-[#2fb892]"
                    />
                  </label>

                  {mediaFolder && (
                    <p className="mt-3 text-xs font-mono tabular-nums text-[#0d7a5f] dark:text-[#5ad6b2]">
                      Carpeta "{mediaFolder.folderName}": {mediaFolder.mediaCount} archivos multimedia indexados
                    </p>
                  )}
                </div>

                <div>
                  <input
                    ref={folderInputRef}
                    type="file"
                    multiple
                    webkitdirectory=""
                    className="hidden"
                    onChange={(e) => {
                      handleFolderSelected(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => folderInputRef.current?.click()}
                    className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-lg border border-[#cfd9d3] dark:border-[#24342f] bg-[#f6f9f7] dark:bg-[#16211e] hover:bg-[#e9f0ec] dark:hover:bg-[#1d2b27] text-xs font-semibold cursor-pointer"
                  >
                    <FolderOpen className="w-4 h-4" />
                    <span>Seleccionar carpeta data</span>
                  </button>
                </div>
              </div>
            </section>

            {/* Mensaje de feedback */}
            {feedback && (
              <div
                role="status"
                className={`px-4 py-3 rounded-xl text-xs flex items-center gap-2.5 border ${
                  feedback.kind === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/35 text-emerald-900 dark:text-emerald-200 border-emerald-200 dark:border-emerald-900/50'
                    : feedback.kind === 'error'
                    ? 'bg-rose-50 dark:bg-rose-950/35 text-rose-900 dark:text-rose-200 border-rose-200 dark:border-rose-900/50'
                    : 'bg-sky-50 dark:bg-sky-950/35 text-sky-900 dark:text-sky-200 border-sky-200 dark:border-sky-900/50'
                }`}
              >
                {feedback.kind === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            {/* Tarjeta nativa cuando se detecta historial.db de terry-wq/wa-app */}
            {isWaAppNative && sqliteBytes && (
              <section className="rounded-2xl bg-white dark:bg-[#111917] border border-[#0d7a5f]/40 dark:border-[#2fb892]/40 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-[#0d7a5f] dark:text-[#44cfab]">
                    <CheckCircle2 className="w-5 h-5" />
                    <h3 className="font-display text-lg font-semibold text-[#10201b] dark:text-[#eaf2ef]">
                      Base nativa de wa-app detectada: {sqliteName}
                    </h3>
                  </div>
                  <p className="text-xs font-mono tabular-nums text-[#4a5d56] dark:text-[#8ca39b]">
                    {sqliteTables.map((t) => `${t.name} (${t.rowCount})`).join(' · ')}
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowCustomMapper((prev) => !prev)}
                    className="text-xs text-[#0d7a5f] dark:text-[#44cfab] hover:underline cursor-pointer"
                  >
                    {showCustomMapper ? 'Ocultar mapeo manual' : 'Ajustar mapeo de columnas manualmente'}
                  </button>
                </div>

                <button
                  type="button"
                  disabled={applying}
                  onClick={handleApplySqlite}
                  className="h-11 px-6 rounded-lg bg-[#0d7a5f] hover:bg-[#0a634d] dark:bg-[#2fb892] dark:hover:bg-[#26a07e] text-white dark:text-[#081310] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  {applying ? 'Cargando...' : 'Abrir historial de wa-app'}
                </button>
              </section>
            )}

            {/* Mapeador dinámico de tablas SQLite */}
            {showCustomMapper && mapping && sqliteTables.length > 0 && (
              <section className="rounded-2xl bg-white dark:bg-[#111917] border border-[#dde5e0] dark:border-[#1f2d29] p-6 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#eaf0ec] dark:border-[#1b2723]">
                  <div className="flex items-center gap-2.5">
                    <TableProperties className="w-5 h-5 text-[#0d7a5f] dark:text-[#44cfab]" />
                    <div>
                      <h3 className="font-display text-lg font-semibold">
                        Mapeo automático de "{sqliteName}"
                      </h3>
                      <p className="text-xs text-[#5c716a] dark:text-[#849b93] font-mono tabular-nums">
                        {sqliteTables.map((t) => `${t.name} (${t.rowCount})`).join(' · ')}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={applying}
                    onClick={handleApplySqlite}
                    className="h-10 px-5 rounded-lg bg-[#0d7a5f] hover:bg-[#0a634d] dark:bg-[#2fb892] dark:hover:bg-[#26a07e] text-white dark:text-[#081310] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    {applying ? 'Cargando...' : 'Cargar conversaciones'}
                  </button>
                </div>

                {/* Mensajes */}
                <div className="space-y-3">
                  <h4 className="text-xs font-semibold text-[#283c36] dark:text-[#c7dad3]">
                    Tabla principal de mensajes
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <SelectField
                      label="Tabla de mensajes"
                      value={mapping.messagesTable}
                      options={tableNames}
                      onChange={(val) =>
                        setMapping({ ...mapping, messagesTable: val })
                      }
                    />
                    <SelectField
                      label="ID de mensaje"
                      value={mapping.msgIdCol}
                      options={colsOf(mapping.messagesTable)}
                      onChange={(val) => setMapping({ ...mapping, msgIdCol: val })}
                    />
                    <SelectField
                      label="Chat / JID"
                      value={mapping.msgChatIdCol}
                      options={colsOf(mapping.messagesTable)}
                      onChange={(val) => setMapping({ ...mapping, msgChatIdCol: val })}
                    />
                    <SelectField
                      label="Texto / cuerpo"
                      value={mapping.msgTextCol}
                      options={colsOf(mapping.messagesTable)}
                      onChange={(val) => setMapping({ ...mapping, msgTextCol: val })}
                    />
                    <SelectField
                      label="Remitente"
                      value={mapping.msgSenderCol}
                      options={colsOf(mapping.messagesTable)}
                      onChange={(val) => setMapping({ ...mapping, msgSenderCol: val })}
                    />
                    <SelectField
                      label="Enviado por mí"
                      value={mapping.msgFromMeCol}
                      options={colsOf(mapping.messagesTable)}
                      onChange={(val) => setMapping({ ...mapping, msgFromMeCol: val })}
                    />
                    <SelectField
                      label="Fecha / timestamp"
                      value={mapping.msgTimestampCol}
                      options={colsOf(mapping.messagesTable)}
                      onChange={(val) =>
                        setMapping({ ...mapping, msgTimestampCol: val })
                      }
                    />
                    <SelectField
                      label="Ruta de media"
                      value={mapping.msgMediaPathCol}
                      options={colsOf(mapping.messagesTable)}
                      onChange={(val) =>
                        setMapping({ ...mapping, msgMediaPathCol: val })
                      }
                    />
                    <SelectField
                      label="Flag editado"
                      value={mapping.msgEditedCol}
                      options={colsOf(mapping.messagesTable)}
                      onChange={(val) => setMapping({ ...mapping, msgEditedCol: val })}
                    />
                    <SelectField
                      label="Flag eliminado"
                      value={mapping.msgDeletedCol}
                      options={colsOf(mapping.messagesTable)}
                      onChange={(val) => setMapping({ ...mapping, msgDeletedCol: val })}
                    />
                    <SelectField
                      label="Texto original"
                      value={mapping.msgOriginalTextCol}
                      options={colsOf(mapping.messagesTable)}
                      onChange={(val) =>
                        setMapping({ ...mapping, msgOriginalTextCol: val })
                      }
                    />
                    <SelectField
                      label="Estado lectura/ack"
                      value={mapping.msgStatusCol}
                      options={colsOf(mapping.messagesTable)}
                      onChange={(val) => setMapping({ ...mapping, msgStatusCol: val })}
                    />
                  </div>
                </div>

                {/* Tablas opcionales */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-4 border-t border-[#eaf0ec] dark:border-[#1b2723]">
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-semibold text-[#283c36] dark:text-[#c7dad3]">
                      Chats (opcional)
                    </h4>
                    <SelectField
                      label="Tabla"
                      value={mapping.chatsTable}
                      options={tableNames}
                      onChange={(val) => setMapping({ ...mapping, chatsTable: val })}
                    />
                    <SelectField
                      label="Columna ID"
                      value={mapping.chatIdCol}
                      options={colsOf(mapping.chatsTable)}
                      onChange={(val) => setMapping({ ...mapping, chatIdCol: val })}
                    />
                    <SelectField
                      label="Nombre del chat"
                      value={mapping.chatNameCol}
                      options={colsOf(mapping.chatsTable)}
                      onChange={(val) => setMapping({ ...mapping, chatNameCol: val })}
                    />
                  </div>

                  <div className="space-y-2.5">
                    <h4 className="text-xs font-semibold text-[#283c36] dark:text-[#c7dad3]">
                      Ediciones / versiones (opcional)
                    </h4>
                    <SelectField
                      label="Tabla"
                      value={mapping.editsTable}
                      options={tableNames}
                      onChange={(val) => setMapping({ ...mapping, editsTable: val })}
                    />
                    <SelectField
                      label="ID mensaje"
                      value={mapping.editMsgIdCol}
                      options={colsOf(mapping.editsTable)}
                      onChange={(val) => setMapping({ ...mapping, editMsgIdCol: val })}
                    />
                    <SelectField
                      label="Texto anterior"
                      value={mapping.editOldTextCol}
                      options={colsOf(mapping.editsTable)}
                      onChange={(val) =>
                        setMapping({ ...mapping, editOldTextCol: val })
                      }
                    />
                  </div>

                  <div className="space-y-2.5">
                    <h4 className="text-xs font-semibold text-[#283c36] dark:text-[#c7dad3]">
                      Estados / Stories (opcional)
                    </h4>
                    <SelectField
                      label="Tabla"
                      value={mapping.statusesTable}
                      options={tableNames}
                      onChange={(val) =>
                        setMapping({ ...mapping, statusesTable: val })
                      }
                    />
                    <SelectField
                      label="Contacto"
                      value={mapping.statusContactCol}
                      options={colsOf(mapping.statusesTable)}
                      onChange={(val) =>
                        setMapping({ ...mapping, statusContactCol: val })
                      }
                    />
                    <SelectField
                      label="Archivo / media"
                      value={mapping.statusMediaCol}
                      options={colsOf(mapping.statusesTable)}
                      onChange={(val) =>
                        setMapping({ ...mapping, statusMediaCol: val })
                      }
                    />
                  </div>
                </div>
              </section>
            )}
          </>
        )}

        {tab === 'safety' && (
          <section className="space-y-6">
            <div className="rounded-2xl bg-white dark:bg-[#111917] border border-[#dde5e0] dark:border-[#1f2d29] p-6 space-y-4">
              <div className="flex items-center gap-2.5 text-[#0d7a5f] dark:text-[#44cfab]">
                <ShieldCheck className="w-5 h-5" />
                <h2 className="font-display text-lg font-semibold text-[#10201b] dark:text-[#eaf2ef]">
                  Estrategia de lectura sin conflictos con el monitor
                </h2>
              </div>
              <p className="text-sm text-[#4a5d56] dark:text-[#8ca39b] leading-relaxed">
                Cuando la app monitor de WhatsApp escribe en SQLite (especialmente con <span className="font-mono">journal_mode=WAL</span>), abrir la base en escritura o mantener transacciones largas puede provocar errores <span className="font-mono">SQLITE_BUSY</span>. Para evitarlo:
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSourceConfig({
                      ...sourceConfig,
                      readMode: 'snapshot_memory',
                    })
                  }
                  className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                    sourceConfig.readMode === 'snapshot_memory'
                      ? 'border-[#0d7a5f] bg-[#edf6f2] dark:border-[#2fb892] dark:bg-[#152a24]'
                      : 'border-[#dde5e0] dark:border-[#23322d] hover:bg-[#f6f9f7] dark:hover:bg-[#15201d]'
                  }`}
                >
                  <p className="text-sm font-semibold">Snapshot en memoria (Recomendado)</p>
                  <p className="mt-1 text-xs text-[#4a5d56] dark:text-[#8ca39b] leading-relaxed">
                    Copia el archivo .db al navegador antes de abrirlo. Cero file descriptors activos y cero bloqueo sobre el proceso monitor.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onUpdateSourceConfig({
                      ...sourceConfig,
                      readMode: 'readonly_uri',
                    })
                  }
                  className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                    sourceConfig.readMode === 'readonly_uri'
                      ? 'border-[#0d7a5f] bg-[#edf6f2] dark:border-[#2fb892] dark:bg-[#152a24]'
                      : 'border-[#dde5e0] dark:border-[#23322d] hover:bg-[#f6f9f7] dark:hover:bg-[#15201d]'
                  }`}
                >
                  <p className="text-sm font-semibold">URI de solo lectura (Servidor local)</p>
                  <p className="mt-1 text-xs text-[#4a5d56] dark:text-[#8ca39b] leading-relaxed">
                    Usa bandera <span className="font-mono">?mode=ro</span> si conectas un backend Node.js propio en la misma máquina.
                  </p>
                </button>
              </div>

              <div className="pt-2">
                <p className="text-[11px] font-medium text-[#5c716a] dark:text-[#849b93] mb-1.5">
                  Cadena URI segura para tu backend local
                </p>
                <pre className="p-3.5 rounded-xl bg-[#0e1614] text-[#d5ece4] text-xs font-mono overflow-x-auto">
                  {readonlyUriSnippet}
                </pre>
              </div>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#111917] border border-[#dde5e0] dark:border-[#1f2d29] overflow-x-auto">
              <table className="w-full text-left text-sm min-w-[560px]">
                <thead>
                  <tr className="border-b border-[#eaf0ec] dark:border-[#1b2723] text-xs text-[#5c716a] dark:text-[#849b93]">
                    <th className="py-3 px-4 font-semibold">Ruta</th>
                    <th className="py-3 px-4 font-semibold">Contenido</th>
                    <th className="py-3 px-4 font-semibold">Formato</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eff3f1] dark:divide-[#192420]">
                  {archive.metadata.storage_paths.map((row) => (
                    <tr key={row.path}>
                      <td className="py-3 px-4 font-mono text-xs text-[#0d7a5f] dark:text-[#5ad6b2] whitespace-nowrap">
                        {row.path}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#2d413a] dark:text-[#c7dad3]">
                        {row.role}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-[#52665f] dark:text-[#89a098] whitespace-nowrap">
                        {row.format}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {tab === 'schema' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-lg font-semibold">
                Esquema JSON de referencia
              </h2>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile('plantilla_archivo_wa.json', EXAMPLE_SCHEMA_JSON)
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#283c36] dark:text-[#c7dad3] hover:underline cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Descargar plantilla
                </button>
                <button
                  type="button"
                  onClick={handleCopySchema}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0d7a5f] dark:text-[#44cfab] hover:underline cursor-pointer"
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
            </div>
            <pre className="p-5 rounded-2xl bg-[#0e1614] text-[#d5ece4] text-xs font-mono overflow-x-auto leading-relaxed slim-scroll">
              {EXAMPLE_SCHEMA_JSON}
            </pre>
          </section>
        )}

        {/* Sesión y apariencia */}
        <section className="pt-6 border-t border-[#dde5e0] dark:border-[#1f2d29] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="text-xs text-[#4a5d56] dark:text-[#8ca39b]">
            Sesión activa:{' '}
            <span className="font-mono text-[#10201b] dark:text-[#eaf2ef]">
              {userEmail}
            </span>{' '}
            · Solo lectura
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[#cfd9d3] dark:border-[#24342f] bg-white dark:bg-[#111917] cursor-pointer"
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {isDark ? 'Modo claro' : 'Modo oscuro'}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Cerrar sesión
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
