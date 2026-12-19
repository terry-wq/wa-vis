import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Clock,
  Download,
  ExternalLink,
  Eye,
  Loader2,
  Play,
  Search,
  Trash2,
  Video,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ArchivedStatus } from '../types/archive';
import { formatBytes, formatDateTime, formatShortDate, formatTime } from '../utils/formatters';
import { useInfiniteSentinel } from '../hooks/useInfiniteSentinel';
import { Avatar } from './Avatar';

interface StatusesViewProps {
  statuses: ArchivedStatus[];
  authToken?: string | null;
  serverPaged?: boolean;
}

interface StatusContactGroup {
  key: string;
  jid: string;
  name: string;
  avatar_url?: string;
  totalCount: number;
  deletedCount: number;
  lastPostedAt: string;
  latestText: string;
  items?: ArchivedStatus[];
}

type ContactFilter = 'all' | 'deleted';
type ItemFilter = 'all' | 'image' | 'video' | 'text' | 'deleted';

const CONTACTS_PAGE_SIZE = 25;
const ITEMS_PAGE_SIZE = 18;

function getDisplayPhone(jid: string): string {
  if (!jid || jid.endsWith('@g.us')) return jid;
  if (jid.includes('@')) {
    const bare = jid.split('@')[0].split(':')[0];
    return /^\d{7,}$/.test(bare) ? `+${bare}` : bare;
  }
  return jid;
}

export const StatusesView: React.FC<StatusesViewProps> = ({
  statuses,
  authToken = null,
  serverPaged = false,
}) => {
  const [contactQuery, setContactQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [contactFilter, setContactFilter] = useState<ContactFilter>('all');
  const [itemFilter, setItemFilter] = useState<ItemFilter>('all');
  const [selectedContactKey, setSelectedContactKey] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [showJson, setShowJson] = useState(false);
  const [modalVideoFailed, setModalVideoFailed] = useState(false);
  const [modalZoomed, setModalZoomed] = useState(false);
  const modalTouchStartXRef = React.useRef<number | null>(null);
  const activeStatusThumbRef = React.useRef<HTMLButtonElement | null>(null);

  // Server-paged state (contacts)
  const [srvContacts, setSrvContacts] = useState<StatusContactGroup[]>([]);
  const [srvContactsTotal, setSrvContactsTotal] = useState(0);
  const [srvTotalStatuses, setSrvTotalStatuses] = useState(0);
  const [srvTotalDeleted, setSrvTotalDeleted] = useState(0);
  const [srvContactsHasMore, setSrvContactsHasMore] = useState(false);
  const [srvContactsOffset, setSrvContactsOffset] = useState(0);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [loadingMoreContacts, setLoadingMoreContacts] = useState(false);

  // Server-paged state (items for selected contact)
  const [srvItems, setSrvItems] = useState<ArchivedStatus[]>([]);
  const [srvItemsTotal, setSrvItemsTotal] = useState(0);
  const [srvItemsHasMore, setSrvItemsHasMore] = useState(false);
  const [srvItemsOffset, setSrvItemsOffset] = useState(0);
  const [loadingItems, setLoadingItems] = useState(false);
  const [loadingMoreItems, setLoadingMoreItems] = useState(false);

  // Local pagination counts
  const [localContactLimit, setLocalContactLimit] = useState(CONTACTS_PAGE_SIZE);
  const [localItemLimit, setLocalItemLimit] = useState(ITEMS_PAGE_SIZE);

  const [contactsRoot, setContactsRoot] = useState<HTMLDivElement | null>(null);
  const [itemsRoot, setItemsRoot] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(contactQuery.trim()), 250);
    return () => window.clearTimeout(t);
  }, [contactQuery]);

  // Agrupamiento local (modo ejemplo o snapshot importado)
  const localGroupsAll = useMemo<StatusContactGroup[]>(() => {
    if (serverPaged) return [];
    const map = new Map<string, StatusContactGroup>();
    for (const s of statuses) {
      const key = (s.contact_jid || s.contact_name || 'desconocido').trim();
      const existing = map.get(key);
      if (existing) {
        existing.items!.push(s);
        existing.totalCount += 1;
        if (!existing.avatar_url && s.avatar_url) existing.avatar_url = s.avatar_url;
        if (s.deleted_early) existing.deletedCount += 1;
        if (
          new Date(s.posted_at).getTime() >
          new Date(existing.lastPostedAt).getTime()
        ) {
          existing.lastPostedAt = s.posted_at;
          existing.latestText =
            s.text ||
            (s.kind === 'video'
              ? 'Video sin texto'
              : s.kind === 'image'
              ? 'Imagen sin texto'
              : 'Estado');
        }
      } else {
        map.set(key, {
          key,
          jid: s.contact_jid,
          name: s.contact_name || getDisplayPhone(s.contact_jid) || 'Contacto',
          avatar_url: s.avatar_url,
          totalCount: 1,
          deletedCount: s.deleted_early ? 1 : 0,
          lastPostedAt: s.posted_at,
          latestText:
            s.text ||
            (s.kind === 'video'
              ? 'Video sin texto'
              : s.kind === 'image'
              ? 'Imagen sin texto'
              : 'Estado'),
          items: [s],
        });
      }
    }

    return Array.from(map.values())
      .map((g) => ({
        ...g,
        items: g.items!.sort(
          (a, b) =>
            new Date(b.posted_at).getTime() - new Date(a.posted_at).getTime()
        ),
      }))
      .sort(
        (a, b) =>
          new Date(b.lastPostedAt).getTime() - new Date(a.lastPostedAt).getTime()
      );
  }, [serverPaged, statuses]);

  const localFilteredContacts = useMemo(() => {
    const q = debouncedQuery.toLowerCase();
    return localGroupsAll.filter((g) => {
      if (contactFilter === 'deleted' && g.deletedCount === 0) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.jid.toLowerCase().includes(q) ||
        (g.items ?? []).some((i) => i.text.toLowerCase().includes(q))
      );
    });
  }, [localGroupsAll, debouncedQuery, contactFilter]);

  // Carga paginada de contactos (servidor)
  useEffect(() => {
    setLocalContactLimit(CONTACTS_PAGE_SIZE);
    if (!serverPaged || !authToken) return;

    let cancelled = false;
    setLoadingContacts(true);
    setSrvContacts([]);
    setSrvContactsOffset(0);
    setSrvContactsHasMore(false);

    const params = new URLSearchParams({
      limit: String(CONTACTS_PAGE_SIZE),
      offset: '0',
      filter: contactFilter,
      q: debouncedQuery,
    });

    fetch(`/api/status-contacts?${params.toString()}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((r) => r.json())
      .then(
        (data: {
          contacts: StatusContactGroup[];
          total: number;
          totalStatuses: number;
          totalDeleted: number;
          hasMore: boolean;
          nextOffset: number;
        }) => {
          if (cancelled) return;
          setSrvContacts(data.contacts ?? []);
          setSrvContactsTotal(data.total ?? 0);
          setSrvTotalStatuses(data.totalStatuses ?? 0);
          setSrvTotalDeleted(data.totalDeleted ?? 0);
          setSrvContactsHasMore(Boolean(data.hasMore));
          setSrvContactsOffset(data.nextOffset ?? 0);
          if (
            data.contacts?.length > 0 &&
            (!selectedContactKey ||
              !data.contacts.some((c) => c.key === selectedContactKey))
          ) {
            setSelectedContactKey(data.contacts[0].key);
          }
        }
      )
      .catch(() => {
        if (!cancelled) setSrvContacts([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingContacts(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverPaged, authToken, contactFilter, debouncedQuery]);

  const loadMoreContacts = useCallback(() => {
    if (loadingContacts || loadingMoreContacts) return;
    if (!serverPaged || !authToken) {
      if (localContactLimit < localFilteredContacts.length) {
        setLocalContactLimit((p) => p + CONTACTS_PAGE_SIZE);
      }
      return;
    }
    if (!srvContactsHasMore) return;

    setLoadingMoreContacts(true);
    const params = new URLSearchParams({
      limit: String(CONTACTS_PAGE_SIZE),
      offset: String(srvContactsOffset),
      filter: contactFilter,
      q: debouncedQuery,
    });

    fetch(`/api/status-contacts?${params.toString()}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((r) => r.json())
      .then(
        (data: {
          contacts: StatusContactGroup[];
          total: number;
          hasMore: boolean;
          nextOffset: number;
        }) => {
          setSrvContacts((prev) => {
            const seen = new Set(prev.map((c) => c.key));
            return [...prev, ...(data.contacts ?? []).filter((c) => !seen.has(c.key))];
          });
          setSrvContactsTotal(data.total ?? 0);
          setSrvContactsHasMore(Boolean(data.hasMore));
          setSrvContactsOffset(data.nextOffset ?? 0);
        }
      )
      .finally(() => setLoadingMoreContacts(false));
  }, [
    loadingContacts,
    loadingMoreContacts,
    serverPaged,
    authToken,
    localContactLimit,
    localFilteredContacts.length,
    srvContactsHasMore,
    srvContactsOffset,
    contactFilter,
    debouncedQuery,
  ]);

  const contactsList = serverPaged
    ? srvContacts
    : localFilteredContacts.slice(0, localContactLimit);
  const contactsHasMore = serverPaged
    ? srvContactsHasMore
    : localContactLimit < localFilteredContacts.length;
  const contactsTotalCount = serverPaged
    ? srvContactsTotal
    : localFilteredContacts.length;

  useEffect(() => {
    if (!serverPaged && localGroupsAll.length > 0) {
      if (!selectedContactKey || !localGroupsAll.some((g) => g.key === selectedContactKey)) {
        setSelectedContactKey(localGroupsAll[0].key);
      }
    }
  }, [serverPaged, localGroupsAll, selectedContactKey]);

  const selectedGroup = useMemo(() => {
    const source = serverPaged ? srvContacts : localGroupsAll;
    return source.find((g) => g.key === selectedContactKey) ?? null;
  }, [serverPaged, srvContacts, localGroupsAll, selectedContactKey]);

  // Carga paginada de estados del contacto seleccionado (más reciente primero)
  useEffect(() => {
    setLocalItemLimit(ITEMS_PAGE_SIZE);
    setActiveIndex(null);

    if (!serverPaged || !authToken || !selectedContactKey) return;

    let cancelled = false;
    setLoadingItems(true);
    setSrvItems([]);
    setSrvItemsOffset(0);
    setSrvItemsHasMore(false);

    const params = new URLSearchParams({
      contactKey: selectedContactKey,
      limit: String(ITEMS_PAGE_SIZE),
      offset: '0',
      filter: itemFilter,
    });

    fetch(`/api/statuses?${params.toString()}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((r) => r.json())
      .then(
        (data: {
          statuses: ArchivedStatus[];
          total: number;
          hasMore: boolean;
          nextOffset: number;
        }) => {
          if (cancelled) return;
          setSrvItems(data.statuses ?? []);
          setSrvItemsTotal(data.total ?? 0);
          setSrvItemsHasMore(Boolean(data.hasMore));
          setSrvItemsOffset(data.nextOffset ?? 0);
        }
      )
      .catch(() => {
        if (!cancelled) setSrvItems([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingItems(false);
      });

    return () => {
      cancelled = true;
    };
  }, [serverPaged, authToken, selectedContactKey, itemFilter]);

  const localItemsFiltered = useMemo(() => {
    if (serverPaged || !selectedGroup?.items) return [];
    return selectedGroup.items.filter((s) => {
      if (itemFilter === 'image') return s.kind === 'image';
      if (itemFilter === 'video') return s.kind === 'video';
      if (itemFilter === 'text') return s.kind === 'text';
      if (itemFilter === 'deleted') return s.deleted_early;
      return true;
    });
  }, [serverPaged, selectedGroup, itemFilter]);

  const visibleItems = serverPaged
    ? srvItems
    : localItemsFiltered.slice(0, localItemLimit);
  const itemsHasMore = serverPaged
    ? srvItemsHasMore
    : localItemLimit < localItemsFiltered.length;
  const itemsTotal = serverPaged ? srvItemsTotal : localItemsFiltered.length;

  const loadMoreItems = useCallback(() => {
    if (loadingItems || loadingMoreItems || !selectedContactKey) return;
    if (!serverPaged || !authToken) {
      if (localItemLimit < localItemsFiltered.length) {
        setLocalItemLimit((p) => p + ITEMS_PAGE_SIZE);
      }
      return;
    }
    if (!srvItemsHasMore) return;

    setLoadingMoreItems(true);
    const params = new URLSearchParams({
      contactKey: selectedContactKey,
      limit: String(ITEMS_PAGE_SIZE),
      offset: String(srvItemsOffset),
      filter: itemFilter,
    });

    fetch(`/api/statuses?${params.toString()}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((r) => r.json())
      .then(
        (data: {
          statuses: ArchivedStatus[];
          total: number;
          hasMore: boolean;
          nextOffset: number;
        }) => {
          setSrvItems((prev) => {
            const seen = new Set(prev.map((s) => s.id));
            return [...prev, ...(data.statuses ?? []).filter((s) => !seen.has(s.id))];
          });
          setSrvItemsTotal(data.total ?? 0);
          setSrvItemsHasMore(Boolean(data.hasMore));
          setSrvItemsOffset(data.nextOffset ?? 0);
        }
      )
      .finally(() => setLoadingMoreItems(false));
  }, [
    loadingItems,
    loadingMoreItems,
    selectedContactKey,
    serverPaged,
    authToken,
    localItemLimit,
    localItemsFiltered.length,
    srvItemsHasMore,
    srvItemsOffset,
    itemFilter,
  ]);

  const contactsSentinelRef = useInfiniteSentinel<HTMLDivElement>({
    hasMore: contactsHasMore,
    loading: loadingContacts || loadingMoreContacts,
    onLoadMore: loadMoreContacts,
    root: contactsRoot,
  });

  const itemsSentinelRef = useInfiniteSentinel<HTMLDivElement>({
    hasMore: itemsHasMore,
    loading: loadingItems || loadingMoreItems,
    onLoadMore: loadMoreItems,
    root: itemsRoot,
  });

  useEffect(() => {
    if (activeIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveIndex(null);
      if (e.key === 'ArrowRight') {
        setActiveIndex((prev) =>
          prev === null || visibleItems.length === 0
            ? null
            : (prev + 1) % visibleItems.length
        );
      }
      if (e.key === 'ArrowLeft') {
        setActiveIndex((prev) =>
          prev === null || visibleItems.length === 0
            ? null
            : (prev - 1 + visibleItems.length) % visibleItems.length
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, visibleItems.length]);

  const activeStatus =
    activeIndex !== null && visibleItems[activeIndex]
      ? visibleItems[activeIndex]
      : null;

  useEffect(() => {
    setModalVideoFailed(false);
    setModalZoomed(false);
    if (activeIndex !== null) {
      activeStatusThumbRef.current?.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [activeStatus?.id, activeStatus?.media_url, activeIndex]);

  const totalStatusesDisplay = serverPaged ? srvTotalStatuses : statuses.length;
  const totalDeletedDisplay = serverPaged
    ? srvTotalDeleted
    : statuses.filter((s) => s.deleted_early).length;

  return (
    <div className="flex-1 flex min-w-0 h-full bg-[#f4f7f5] dark:bg-[#0b1110]">
      {/* Columna izquierda: contactos con estados (más reciente primero + infinite scroll) */}
      <section
        aria-label="Contactos con estados"
        className={`${
          mobileDetailOpen ? 'hidden md:flex' : 'flex'
        } flex-col h-full w-full md:w-[332px] lg:w-[356px] shrink-0 bg-white dark:bg-[#111917] border-r border-[#dde5e0] dark:border-[#1f2d29]`}
      >
        <div className="px-4 pt-5 pb-3 border-b border-[#eaf0ec] dark:border-[#1b2723]">
          <div className="flex items-baseline justify-between gap-2">
            <h1 className="font-display text-xl font-semibold tracking-tight text-[#10201b] dark:text-[#eaf2ef]">
              Estados
            </h1>
            <span className="text-[11px] font-mono tabular-nums text-[#5c716a] dark:text-[#849b93] shrink-0">
              {contactsTotalCount} contactos
            </span>
          </div>
          <p className="mt-0.5 text-[12px] text-[#5c716a] dark:text-[#849b93] font-mono tabular-nums">
            {totalStatusesDisplay} capturas
            {totalDeletedDisplay > 0 ? ` · ${totalDeletedDisplay} eliminados` : ''}
          </p>

          <div className="relative mt-3.5">
            <Search className="w-4 h-4 text-[#6d827a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={contactQuery}
              onChange={(e) => setContactQuery(e.target.value)}
              placeholder="Buscar contacto o texto..."
              className="w-full h-9 pl-9 pr-8 rounded-lg bg-[#f3f6f4] dark:bg-[#16211e] border border-transparent focus:border-[#0d7a5f] dark:focus:border-[#2fb892] text-sm text-[#10201b] dark:text-[#eaf2ef] placeholder:text-[#758a82] focus:outline-none transition-colors"
            />
            {contactQuery && (
              <button
                type="button"
                onClick={() => setContactQuery('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#6d827a] hover:text-[#10201b] dark:hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Filtrar contactos"
            className="mt-3 flex items-center gap-1 p-1 rounded-lg bg-[#f1f5f3] dark:bg-[#15201d]"
          >
            {(
              [
                ['all', 'Todos'],
                ['deleted', 'Con eliminados'],
              ] as Array<[ContactFilter, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={contactFilter === id}
                type="button"
                onClick={() => setContactFilter(id)}
                className={`flex-1 py-1.5 px-2 text-[11.5px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  contactFilter === id
                    ? 'bg-white dark:bg-[#21312c] text-[#10201b] dark:text-[#eaf2ef] shadow-xs'
                    : 'text-[#52665f] dark:text-[#89a098] hover:text-[#10201b] dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div
          ref={setContactsRoot}
          className="flex-1 overflow-y-auto slim-scroll pb-20 md:pb-4"
        >
          {loadingContacts && contactsList.length === 0 ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[#5c716a] dark:text-[#849b93]">
              <Loader2 className="w-5 h-5 animate-spin text-[#0d7a5f] dark:text-[#44cfab]" />
              <span>Cargando contactos recientes...</span>
            </div>
          ) : contactsList.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-medium text-[#283c36] dark:text-[#c7dad3]">
                Sin contactos para mostrar
              </p>
              <p className="mt-1 text-xs text-[#5c716a] dark:text-[#849b93]">
                Ajusta el filtro o verifica que la tabla estados contenga registros.
              </p>
            </div>
          ) : (
            <>
              <ul className="divide-y divide-[#eff3f1] dark:divide-[#192420]">
                {contactsList.map((group) => {
                  const selected = group.key === selectedContactKey;
                  return (
                    <li key={group.key}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedContactKey(group.key);
                          setItemFilter('all');
                          setActiveIndex(null);
                          setMobileDetailOpen(true);
                        }}
                        className={`w-full text-left px-4 py-3.5 flex items-start gap-3 transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#eaf3ef] dark:bg-[#162823]'
                            : 'hover:bg-[#f6f9f7] dark:hover:bg-[#15201d]'
                        }`}
                      >
                        <Avatar
                          name={group.name}
                          src={group.avatar_url}
                          size="md"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span
                              className={`text-sm font-semibold truncate ${
                                selected
                                  ? 'text-[#084737] dark:text-[#eaf7f2]'
                                  : 'text-[#10201b] dark:text-[#eaf2ef]'
                              }`}
                            >
                              {group.name}
                            </span>
                            <span className="text-[11px] font-mono tabular-nums text-[#637870] dark:text-[#849b93] shrink-0">
                              {formatShortDate(group.lastPostedAt)}
                            </span>
                          </div>
                          <p className="mt-1 text-[12.5px] truncate text-[#52665f] dark:text-[#91a8a0]">
                            {group.latestText}
                          </p>
                          <div className="mt-1.5 flex items-center gap-2 text-[11px] text-[#637870] dark:text-[#80978f] font-mono tabular-nums">
                            <span>
                              {group.totalCount}{' '}
                              {group.totalCount === 1 ? 'estado' : 'estados'}
                            </span>
                            {group.deletedCount > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400">
                                  <Trash2 className="w-3 h-3" />
                                  {group.deletedCount} elim.
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {contactsHasMore && (
                <div
                  ref={contactsSentinelRef}
                  className="py-4 flex items-center justify-center gap-2 text-xs text-[#5c716a] dark:text-[#849b93]"
                >
                  {loadingMoreContacts ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0d7a5f] dark:text-[#44cfab]" />
                      <span>Cargando más contactos...</span>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={loadMoreContacts}
                      className="text-[#0d7a5f] dark:text-[#44cfab] hover:underline cursor-pointer"
                    >
                      Cargar más contactos
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* Panel derecho: historial cronológico descendente (más reciente primero + infinite scroll) */}
      <section
        aria-label="Historial de estados del contacto"
        className={`${
          mobileDetailOpen ? 'flex' : 'hidden md:flex'
        } flex-1 flex-col min-w-0 h-full overflow-hidden`}
      >
        {!selectedGroup ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="w-12 h-12 rounded-2xl bg-white dark:bg-[#16221e] border border-[#dde5e0] dark:border-[#24342f] flex items-center justify-center text-[#0d7a5f] dark:text-[#44cfab]">
              <CircleDot className="w-6 h-6" />
            </div>
            <h2 className="mt-4 font-display text-xl font-semibold">
              Selecciona un contacto
            </h2>
            <p className="mt-1.5 text-sm text-[#4a5d56] dark:text-[#8ca39b] max-w-sm">
              Visualiza los estados más recientes primero y desliza para cargar los anteriores.
            </p>
          </div>
        ) : (
          <>
            <header className="px-4 sm:px-6 py-4 bg-white/95 dark:bg-[#111917]/95 backdrop-blur-sm border-b border-[#dde5e0] dark:border-[#1f2d29] flex flex-col lg:flex-row lg:items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileDetailOpen(false)}
                  aria-label="Volver a lista de contactos"
                  className="md:hidden p-2 -ml-2 rounded-lg text-[#4a5d56] hover:bg-[#f2f6f4] dark:text-[#96ada5] dark:hover:bg-[#182420] cursor-pointer"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <Avatar
                  name={selectedGroup.name}
                  src={selectedGroup.avatar_url}
                  size="md"
                />
                <div className="min-w-0">
                  <h2 className="font-display text-[17px] font-semibold leading-tight text-[#10201b] dark:text-[#eaf2ef] truncate">
                    {selectedGroup.name}
                  </h2>
                  <p className="text-[12px] text-[#5c716a] dark:text-[#849b93] font-mono tabular-nums truncate">
                    {getDisplayPhone(selectedGroup.jid)} · {selectedGroup.totalCount}{' '}
                    {selectedGroup.totalCount === 1 ? 'estado' : 'estados'}
                    {selectedGroup.deletedCount > 0
                      ? ` · ${selectedGroup.deletedCount} eliminados`
                      : ''}
                  </p>
                </div>
              </div>

              <div
                role="tablist"
                aria-label="Filtrar estados del contacto"
                className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#edf2ef] dark:bg-[#15201d] self-start lg:self-auto"
              >
                {(
                  [
                    ['all', 'Todos'],
                    ['image', 'Imágenes'],
                    ['video', 'Videos'],
                    ['text', 'Texto'],
                    ['deleted', 'Eliminados'],
                  ] as Array<[ItemFilter, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    role="tab"
                    aria-selected={itemFilter === id}
                    type="button"
                    onClick={() => {
                      setItemFilter(id);
                      setActiveIndex(null);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      itemFilter === id
                        ? 'bg-white dark:bg-[#21312c] text-[#10201b] dark:text-[#eaf2ef] shadow-xs'
                        : 'text-[#52665f] dark:text-[#89a098] hover:text-[#10201b] dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </header>

            <div
              ref={setItemsRoot}
              className="flex-1 overflow-y-auto slim-scroll px-5 sm:px-7 py-6 pb-24 md:pb-8"
            >
              {loadingItems && visibleItems.length === 0 ? (
                <div className="py-20 flex flex-col items-center justify-center gap-2 text-xs text-[#5c716a] dark:text-[#849b93]">
                  <Loader2 className="w-5 h-5 animate-spin text-[#0d7a5f] dark:text-[#44cfab]" />
                  <span>Cargando estados recientes...</span>
                </div>
              ) : visibleItems.length === 0 ? (
                <div className="py-16 text-center">
                  <p className="text-sm font-medium">
                    No hay estados en este filtro
                  </p>
                  <p className="mt-1 text-xs text-[#5c716a] dark:text-[#849b93]">
                    Selecciona &quot;Todos&quot; para ver todo el historial de{' '}
                    {selectedGroup.name}.
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5 max-w-5xl">
                    {visibleItems.map((status, idx) => (
                      <article
                        key={status.id}
                        className="group rounded-2xl overflow-hidden bg-white dark:bg-[#111917] border border-[#dde5e0] dark:border-[#1f2d29] flex flex-col"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveIndex(idx);
                            setShowJson(false);
                          }}
                          className="relative aspect-[4/3] w-full overflow-hidden text-left cursor-pointer"
                        >
                          {status.kind === 'video' && status.media_url ? (
                            <div className="relative w-full h-full bg-black">
                              <video
                                src={`${status.media_url}#t=0.1`}
                                preload="metadata"
                                muted
                                playsInline
                                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                              />
                              <div className="absolute inset-0 bg-black/25 group-hover:bg-black/15 transition-colors flex items-center justify-center">
                                <div className="w-11 h-11 rounded-full bg-black/65 text-white flex items-center justify-center border border-white/20">
                                  <Play className="w-5 h-5 ml-0.5" />
                                </div>
                              </div>
                              {status.text && (
                                <>
                                  <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/80 to-transparent" />
                                  <p className="absolute bottom-3 left-3.5 right-3.5 text-sm text-white leading-snug line-clamp-2">
                                    {status.text}
                                  </p>
                                </>
                              )}
                            </div>
                          ) : status.kind === 'video' && !status.media_url ? (
                            <div className="w-full h-full bg-[#15201d] p-5 flex flex-col items-center justify-center gap-1.5 text-center text-[#9cb2aa]">
                              <Video className="w-5 h-5 opacity-80" />
                              <span className="text-xs font-mono truncate max-w-full">
                                {status.storage_path.split(/[\\/]/).pop()}
                              </span>
                              {status.text && (
                                <p className="mt-1 text-xs text-[#d5e5df] line-clamp-2">
                                  {status.text}
                                </p>
                              )}
                            </div>
                          ) : status.kind === 'image' && status.media_url ? (
                            <>
                              <img
                                src={status.media_url}
                                alt={status.text || status.contact_name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                              />
                              {status.text && (
                                <>
                                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                                  <p className="absolute bottom-3 left-3.5 right-3.5 text-sm text-white leading-snug line-clamp-2">
                                    {status.text}
                                  </p>
                                </>
                              )}
                            </>
                          ) : status.kind === 'image' && !status.media_url ? (
                            <div className="w-full h-full bg-[#e9efec] dark:bg-[#16211e] p-5 flex flex-col items-center justify-center text-center text-[#4f645c] dark:text-[#8ba29a]">
                              <span className="text-xs font-mono truncate max-w-full">
                                {status.storage_path.split(/[\\/]/).pop()}
                              </span>
                              {status.text && (
                                <p className="mt-2 text-xs text-[#263a33] dark:text-[#d5e5df] line-clamp-3">
                                  {status.text}
                                </p>
                              )}
                            </div>
                          ) : (
                            <div
                              style={{
                                backgroundColor: status.background_hex ?? '#0D5C48',
                              }}
                              className="w-full h-full p-6 flex items-center justify-center text-center"
                            >
                              <p className="font-display text-lg font-medium text-white leading-snug line-clamp-4">
                                {status.text || 'Estado sin texto'}
                              </p>
                            </div>
                          )}
                        </button>

                        <div className="p-4 flex-1 flex flex-col justify-between gap-2">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-xs font-mono tabular-nums text-[#20332d] dark:text-[#d6e6e0]">
                              {formatDateTime(status.posted_at)}
                            </span>
                            <span className="text-[11px] font-mono text-[#5c716a] dark:text-[#849b93] shrink-0">
                              {status.kind === 'video'
                                ? 'Video'
                                : status.kind === 'image'
                                ? 'Imagen'
                                : 'Texto'}
                            </span>
                          </div>

                          {(typeof status.view_count === 'number' || status.deleted_early || (status.size_bytes ?? 0) > 0) && (
                            <div className="flex items-center justify-between gap-2 text-[11.5px] font-mono tabular-nums text-[#52665f] dark:text-[#89a098]">
                              <div className="flex items-center gap-2 min-w-0">
                                {typeof status.view_count === 'number' && (
                                  <span className="inline-flex items-center gap-1">
                                    <Eye className="w-3 h-3" />
                                    {status.view_count} vistas
                                  </span>
                                )}
                                {typeof status.view_count !== 'number' &&
                                  (status.size_bytes ?? 0) > 0 && (
                                    <span>{formatBytes(status.size_bytes!)}</span>
                                  )}
                              </div>
                              {status.deleted_early && (
                                <span className="inline-flex items-center gap-1 font-sans font-medium text-rose-700 dark:text-rose-400 shrink-0">
                                  <Trash2 className="w-3 h-3 shrink-0" />
                                  {status.deleted_at
                                    ? `Eliminado ${formatTime(status.deleted_at)}`
                                    : 'Eliminado'}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>

                  {itemsHasMore && (
                    <div
                      ref={itemsSentinelRef}
                      className="max-w-5xl py-6 flex items-center justify-center gap-2 text-xs text-[#5c716a] dark:text-[#849b93]"
                    >
                      {loadingMoreItems ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin text-[#0d7a5f] dark:text-[#44cfab]" />
                          <span>Cargando estados anteriores...</span>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={loadMoreItems}
                          className="px-4 py-1.5 rounded-lg border border-[#d6e0da] dark:border-[#24342f] bg-white dark:bg-[#111917] text-[#0d7a5f] dark:text-[#44cfab] cursor-pointer"
                        >
                          Cargar más estados ({itemsTotal - visibleItems.length} restantes)
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </section>

      {/* Modal visor de estado estilo WhatsApp */}
      {activeStatus && activeIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Estado de ${activeStatus.contact_name}`}
          className="fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex flex-col text-white select-none"
          onClick={() => setActiveIndex(null)}
          onTouchStart={(e) => {
            if (modalZoomed || visibleItems.length <= 1) return;
            modalTouchStartXRef.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            if (modalZoomed || visibleItems.length <= 1 || modalTouchStartXRef.current === null) return;
            const endX = e.changedTouches[0]?.clientX ?? modalTouchStartXRef.current;
            const delta = endX - modalTouchStartXRef.current;
            modalTouchStartXRef.current = null;
            if (Math.abs(delta) < 48) return;
            setActiveIndex(
              delta > 0
                ? (activeIndex - 1 + visibleItems.length) % visibleItems.length
                : (activeIndex + 1) % visibleItems.length
            );
          }}
        >
          <div
            className="flex-1 flex flex-col min-h-0 w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-6 h-16 shrink-0 flex items-center justify-between gap-3 bg-gradient-to-b from-black/80 to-transparent">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar
                  name={activeStatus.contact_name}
                  src={activeStatus.avatar_url}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">
                    {activeStatus.contact_name}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-white/65 truncate">
                    {activeIndex + 1} / {visibleItems.length} ·{' '}
                    {activeStatus.fecha_local || formatDateTime(activeStatus.posted_at)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                {activeStatus.kind === 'image' && activeStatus.media_url && !showJson && (
                  <button
                    type="button"
                    onClick={() => setModalZoomed((z) => !z)}
                    title={modalZoomed ? 'Alejar' : 'Acercar'}
                    aria-label={modalZoomed ? 'Alejar imagen' : 'Acercar imagen'}
                    className="p-2 rounded-full hover:bg-white/15 cursor-pointer"
                  >
                    {modalZoomed ? (
                      <ZoomOut className="w-4 h-4" />
                    ) : (
                      <ZoomIn className="w-4 h-4" />
                    )}
                  </button>
                )}
                {activeStatus.media_url && (
                  <>
                    <a
                      href={activeStatus.media_url}
                      download={activeStatus.storage_path.split(/[\\/]/).pop() || true}
                      title="Descargar archivo"
                      aria-label="Descargar archivo"
                      className="p-2 rounded-full hover:bg-white/15"
                    >
                      <Download className="w-4 h-4" />
                    </a>
                    <a
                      href={activeStatus.media_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Abrir en pestaña nueva"
                      aria-label="Abrir en pestaña nueva"
                      className="p-2 rounded-full hover:bg-white/15"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setShowJson((p) => !p)}
                  className="px-2.5 py-1.5 text-xs rounded-md bg-white/10 hover:bg-white/20 cursor-pointer ml-1"
                >
                  {showJson ? 'Ver' : 'JSON'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveIndex(null)}
                  aria-label="Cerrar estado"
                  className="p-2 rounded-full hover:bg-white/15 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {showJson ? (
              <div className="flex-1 min-h-0 flex items-center justify-center p-4 sm:p-8">
                <pre className="w-full max-w-3xl p-5 rounded-2xl bg-[#101816] border border-white/10 text-xs font-mono text-emerald-200 overflow-auto max-h-full slim-scroll">
                  {JSON.stringify(activeStatus, null, 2)}
                </pre>
              </div>
            ) : (
              <div className="relative flex-1 min-h-0 flex items-center justify-center px-3 sm:px-16 py-2">
                {visibleItems.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setActiveIndex(
                        (activeIndex - 1 + visibleItems.length) % visibleItems.length
                      )
                    }
                    aria-label="Estado anterior"
                    className="absolute left-2 sm:left-5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-white/10 hover:bg-white/25 flex items-center justify-center backdrop-blur-sm cursor-pointer"
                  >
                    <ChevronLeft className="w-6 h-6" />
                  </button>
                )}

                <div
                  className={`w-full h-full flex items-center justify-center ${
                    modalZoomed ? 'overflow-auto' : 'overflow-hidden'
                  }`}
                >
                  {activeStatus.kind === 'video' && activeStatus.media_url ? (
                    modalVideoFailed ? (
                      <div className="px-8 py-10 rounded-2xl bg-[#101816] border border-white/10 flex flex-col items-center justify-center gap-3 text-center max-w-md">
                        <Video className="w-8 h-8 text-white/60" />
                        <p className="text-sm text-white/85">
                          El navegador no pudo reproducir este formato de video.
                        </p>
                        <div className="flex items-center gap-2">
                          <a
                            href={activeStatus.media_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0d7a5f] hover:bg-[#0b6851] text-white text-xs font-medium transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Abrir afuera
                          </a>
                          <a
                            href={activeStatus.media_url}
                            download={activeStatus.storage_path.split(/[\\/]/).pop() || true}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Descargar
                          </a>
                        </div>
                      </div>
                    ) : (
                      <video
                        key={activeStatus.media_url}
                        src={activeStatus.media_url}
                        controls
                        autoPlay
                        playsInline
                        preload="metadata"
                        onError={() => setModalVideoFailed(true)}
                        className="max-h-full max-w-full rounded-lg bg-black shadow-2xl"
                      />
                    )
                  ) : activeStatus.kind === 'image' && activeStatus.media_url ? (
                    <img
                      src={activeStatus.media_url}
                      alt={activeStatus.text || activeStatus.contact_name}
                      referrerPolicy="no-referrer"
                      onClick={() => setModalZoomed((z) => !z)}
                      style={{ transform: `scale(${modalZoomed ? 2 : 1})` }}
                      className={`max-h-full max-w-full object-contain rounded-lg transition-transform duration-200 ${
                        modalZoomed ? 'cursor-zoom-out' : 'cursor-zoom-in'
                      }`}
                    />
                  ) : (
                    <div
                      style={{
                        backgroundColor: activeStatus.background_hex ?? '#0D5C48',
                      }}
                      className="w-full max-w-xl aspect-[4/3] px-10 rounded-2xl flex items-center justify-center text-center shadow-2xl"
                    >
                      <p className="font-display text-2xl sm:text-3xl font-medium leading-snug">
                        {activeStatus.text || 'Sin vista previa disponible'}
                      </p>
                    </div>
                  )}
                </div>

                {visibleItems.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setActiveIndex((activeIndex + 1) % visibleItems.length)
                    }
                    aria-label="Siguiente estado"
                    className="absolute right-2 sm:right-5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-white/10 hover:bg-white/25 flex items-center justify-center backdrop-blur-sm cursor-pointer"
                  >
                    <ChevronRight className="w-6 h-6" />
                  </button>
                )}
              </div>
            )}

            <div className="shrink-0 px-4 sm:px-6 pt-2 pb-4 bg-gradient-to-t from-black/85 to-transparent space-y-2.5">
              {(activeStatus.kind === 'image' || activeStatus.kind === 'video') &&
                activeStatus.text && (
                  <p className="text-sm text-white/90 text-center max-w-2xl mx-auto">
                    {activeStatus.text}
                  </p>
                )}
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-white/60">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  Registrado {activeStatus.fecha_local || formatDateTime(activeStatus.captured_at)}
                </span>
                {typeof activeStatus.view_count === 'number' && (
                  <span>{activeStatus.view_count} vistas</span>
                )}
                {(activeStatus.size_bytes ?? 0) > 0 && (
                  <span>{formatBytes(activeStatus.size_bytes!)}</span>
                )}
                {activeStatus.deleted_early && (
                  <span className="inline-flex items-center gap-1 text-rose-300 font-sans">
                    <Trash2 className="w-3.5 h-3.5" />
                    {activeStatus.deleted_at
                      ? `Eliminado ${formatDateTime(activeStatus.deleted_at)}`
                      : 'Eliminado antes de expirar'}
                  </span>
                )}
              </div>

              {visibleItems.length > 1 && (
                <div className="flex items-center justify-center gap-1.5 overflow-x-auto slim-scroll py-1 px-2">
                  {visibleItems.map((st, i) => {
                    const active = i === activeIndex;
                    return (
                      <button
                        key={`${st.id}_${i}`}
                        ref={active ? activeStatusThumbRef : null}
                        type="button"
                        onClick={() => setActiveIndex(i)}
                        aria-label={`Ver estado ${i + 1}`}
                        className={`relative w-12 h-12 sm:w-14 sm:h-14 rounded-lg overflow-hidden shrink-0 bg-[#15201d] transition-all cursor-pointer ${
                          active
                            ? 'ring-2 ring-white scale-105 opacity-100'
                            : 'opacity-50 hover:opacity-85'
                        }`}
                      >
                        {st.kind === 'video' && st.media_url ? (
                          <>
                            <video
                              src={`${st.media_url}#t=0.1`}
                              preload="metadata"
                              muted
                              playsInline
                              className="w-full h-full object-cover pointer-events-none"
                            />
                            <span className="absolute inset-0 bg-black/30 flex items-center justify-center">
                              <Play className="w-3.5 h-3.5 text-white fill-white/80 ml-0.5" />
                            </span>
                          </>
                        ) : st.kind === 'image' && st.media_url ? (
                          <img
                            src={st.media_url}
                            alt={st.text || st.contact_name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover pointer-events-none"
                          />
                        ) : (
                          <div
                            style={{ backgroundColor: st.background_hex ?? '#0D5C48' }}
                            className="w-full h-full flex items-center justify-center p-1 text-[9px] leading-tight text-white/90 text-center overflow-hidden"
                          >
                            {st.text ? st.text.slice(0, 18) : 'Texto'}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
