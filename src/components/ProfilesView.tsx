import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Loader2,
  Search,
  Trash2,
  UserCircle2,
  X,
} from 'lucide-react';
import {
  MediaGalleryItem,
  ProfilePicEvent,
  TrackedContactProfile,
} from '../types/archive';
import { formatDateTime, formatShortDate } from '../utils/formatters';
import { useInfiniteSentinel } from '../hooks/useInfiniteSentinel';
import { Avatar } from './Avatar';

interface ProfilesViewProps {
  contacts: TrackedContactProfile[];
  events: ProfilePicEvent[];
  authToken?: string | null;
  serverPaged?: boolean;
  onOpenImage: (url: string, caption: string) => void;
  onOpenGallery?: (items: MediaGalleryItem[], startIndex: number) => void;
}

interface UnifiedProfile {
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
  events?: ProfilePicEvent[];
}

type ProfileFilter = 'all' | 'changes' | 'deleted' | 'groups';

const PROFILES_PAGE_SIZE = 25;
const EVENTS_PAGE_SIZE = 18;

export const ProfilesView: React.FC<ProfilesViewProps> = ({
  contacts,
  events,
  authToken = null,
  serverPaged = false,
  onOpenImage,
  onOpenGallery,
}) => {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [filter, setFilter] = useState<ProfileFilter>('all');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  // Estado paginado del servidor (perfiles)
  const [srvProfiles, setSrvProfiles] = useState<UnifiedProfile[]>([]);
  const [srvProfilesTotal, setSrvProfilesTotal] = useState(0);
  const [srvTotalEvents, setSrvTotalEvents] = useState(0);
  const [srvTotalRemoved, setSrvTotalRemoved] = useState(0);
  const [srvProfilesHasMore, setSrvProfilesHasMore] = useState(false);
  const [srvProfilesOffset, setSrvProfilesOffset] = useState(0);
  const [loadingProfiles, setLoadingProfiles] = useState(false);
  const [loadingMoreProfiles, setLoadingMoreProfiles] = useState(false);

  // Estado paginado del servidor (eventos de foto del perfil seleccionado)
  const [srvEvents, setSrvEvents] = useState<ProfilePicEvent[]>([]);
  const [srvEventsTotal, setSrvEventsTotal] = useState(0);
  const [srvEventsHasMore, setSrvEventsHasMore] = useState(false);
  const [srvEventsOffset, setSrvEventsOffset] = useState(0);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [loadingMoreEvents, setLoadingMoreEvents] = useState(false);

  // Contadores locales
  const [localProfilesLimit, setLocalProfilesLimit] = useState(PROFILES_PAGE_SIZE);
  const [localEventsLimit, setLocalEventsLimit] = useState(EVENTS_PAGE_SIZE);

  const [profilesRoot, setProfilesRoot] = useState<HTMLDivElement | null>(null);
  const [eventsRoot, setEventsRoot] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => window.clearTimeout(t);
  }, [query]);

  // Agrupación local (modo ejemplo o snapshot importado)
  const localProfilesAll = useMemo<UnifiedProfile[]>(() => {
    if (serverPaged) return [];
    const map = new Map<string, UnifiedProfile>();
    const keyByJid = new Map<string, string>();

    for (const c of contacts) {
      const key = (c.contacto_key || c.jid || c.telefono || c.nombre).trim();
      if (!key) continue;
      if (c.jid) keyByJid.set(c.jid, key);
      map.set(key, {
        key,
        jid: c.jid,
        nombre: c.nombre || c.telefono || c.jid || key,
        telefono: c.telefono || '',
        origen: c.origen || (c.es_contacto ? 'Agenda' : 'Chat'),
        grupos: c.grupos || '',
        isGroup: c.jid.endsWith('@g.us'),
        tieneFoto: c.tiene_foto,
        avatar_url: c.avatar_url,
        eventCount: 0,
        changesCount: 0,
        deletedCount: 0,
        lastTimestamp: c.actualizado_en || c.ultima_revision || '',
        events: [],
      });
    }

    for (const ev of events) {
      const rawKey = (ev.contacto_key || '').trim();
      const targetKey =
        (rawKey && map.has(rawKey) ? rawKey : undefined) ??
        (ev.jid ? keyByJid.get(ev.jid) : undefined) ??
        rawKey ??
        ev.jid ??
        ev.nombre_contacto;

      if (!targetKey) continue;

      let prof = map.get(targetKey);
      if (!prof) {
        prof = {
          key: targetKey,
          jid: ev.jid,
          nombre: ev.nombre_contacto || ev.telefono || ev.jid || targetKey,
          telefono: ev.telefono || '',
          origen: ev.jid.endsWith('@g.us') ? 'Grupo' : 'Historial',
          grupos: '',
          isGroup: ev.jid.endsWith('@g.us'),
          tieneFoto: ev.evento !== 'eliminada',
          avatar_url: ev.media_url,
          eventCount: 0,
          changesCount: 0,
          deletedCount: 0,
          lastTimestamp: ev.timestamp,
          events: [],
        };
        map.set(targetKey, prof);
        if (ev.jid) keyByJid.set(ev.jid, targetKey);
      }

      prof.events!.push(ev);
      prof.eventCount += 1;
      if (ev.evento === 'cambio') prof.changesCount += 1;
      if (ev.evento === 'eliminada') prof.deletedCount += 1;
      if (!prof.avatar_url && ev.media_url) prof.avatar_url = ev.media_url;
      if (
        !prof.lastTimestamp ||
        new Date(ev.timestamp).getTime() > new Date(prof.lastTimestamp).getTime()
      ) {
        prof.lastTimestamp = ev.timestamp;
      }
    }

    return Array.from(map.values())
      .map((p) => {
        const sortedEvents = [...(p.events ?? [])].sort(
          (a, b) =>
            new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
        );
        const latestWithUrl = sortedEvents.find(
          (e) => e.evento !== 'eliminada' && e.media_url
        );
        return {
          ...p,
          avatar_url: p.avatar_url || latestWithUrl?.media_url,
          events: sortedEvents,
        };
      })
      .sort(
        (a, b) =>
          new Date(b.lastTimestamp || 0).getTime() -
          new Date(a.lastTimestamp || 0).getTime()
      );
  }, [serverPaged, contacts, events]);

  const localFilteredProfiles = useMemo(() => {
    const q = debouncedQuery.toLowerCase();
    return localProfilesAll.filter((p) => {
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
    });
  }, [localProfilesAll, debouncedQuery, filter]);

  // Carga paginada de perfiles desde el servidor
  useEffect(() => {
    setLocalProfilesLimit(PROFILES_PAGE_SIZE);
    if (!serverPaged || !authToken) return;

    let cancelled = false;
    setLoadingProfiles(true);
    setSrvProfiles([]);
    setSrvProfilesOffset(0);
    setSrvProfilesHasMore(false);

    const params = new URLSearchParams({
      limit: String(PROFILES_PAGE_SIZE),
      offset: '0',
      filter,
      q: debouncedQuery,
    });

    fetch(`/api/profiles?${params.toString()}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((r) => r.json())
      .then(
        (data: {
          profiles: UnifiedProfile[];
          total: number;
          totalEvents: number;
          totalRemoved: number;
          hasMore: boolean;
          nextOffset: number;
        }) => {
          if (cancelled) return;
          setSrvProfiles(data.profiles ?? []);
          setSrvProfilesTotal(data.total ?? 0);
          setSrvTotalEvents(data.totalEvents ?? 0);
          setSrvTotalRemoved(data.totalRemoved ?? 0);
          setSrvProfilesHasMore(Boolean(data.hasMore));
          setSrvProfilesOffset(data.nextOffset ?? 0);
          if (
            data.profiles?.length > 0 &&
            (!selectedKey || !data.profiles.some((p) => p.key === selectedKey))
          ) {
            setSelectedKey(data.profiles[0].key);
          }
        }
      )
      .catch(() => {
        if (!cancelled) setSrvProfiles([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingProfiles(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverPaged, authToken, filter, debouncedQuery]);

  const loadMoreProfiles = useCallback(() => {
    if (loadingProfiles || loadingMoreProfiles) return;
    if (!serverPaged || !authToken) {
      if (localProfilesLimit < localFilteredProfiles.length) {
        setLocalProfilesLimit((p) => p + PROFILES_PAGE_SIZE);
      }
      return;
    }
    if (!srvProfilesHasMore) return;

    setLoadingMoreProfiles(true);
    const params = new URLSearchParams({
      limit: String(PROFILES_PAGE_SIZE),
      offset: String(srvProfilesOffset),
      filter,
      q: debouncedQuery,
    });

    fetch(`/api/profiles?${params.toString()}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((r) => r.json())
      .then(
        (data: {
          profiles: UnifiedProfile[];
          total: number;
          hasMore: boolean;
          nextOffset: number;
        }) => {
          setSrvProfiles((prev) => {
            const seen = new Set(prev.map((p) => p.key));
            return [...prev, ...(data.profiles ?? []).filter((p) => !seen.has(p.key))];
          });
          setSrvProfilesTotal(data.total ?? 0);
          setSrvProfilesHasMore(Boolean(data.hasMore));
          setSrvProfilesOffset(data.nextOffset ?? 0);
        }
      )
      .finally(() => setLoadingMoreProfiles(false));
  }, [
    loadingProfiles,
    loadingMoreProfiles,
    serverPaged,
    authToken,
    localProfilesLimit,
    localFilteredProfiles.length,
    srvProfilesHasMore,
    srvProfilesOffset,
    filter,
    debouncedQuery,
  ]);

  useEffect(() => {
    if (!serverPaged && localProfilesAll.length > 0) {
      if (!selectedKey || !localProfilesAll.some((p) => p.key === selectedKey)) {
        setSelectedKey(localProfilesAll[0].key);
      }
    }
  }, [serverPaged, localProfilesAll, selectedKey]);

  const profilesList = serverPaged
    ? srvProfiles
    : localFilteredProfiles.slice(0, localProfilesLimit);
  const profilesHasMore = serverPaged
    ? srvProfilesHasMore
    : localProfilesLimit < localFilteredProfiles.length;
  const profilesTotalCount = serverPaged
    ? srvProfilesTotal
    : localFilteredProfiles.length;

  const selectedProfile = useMemo(() => {
    const src = serverPaged ? srvProfiles : localProfilesAll;
    return src.find((p) => p.key === selectedKey) ?? null;
  }, [serverPaged, srvProfiles, localProfilesAll, selectedKey]);

  // Carga paginada del historial de fotos del perfil seleccionado (más reciente primero)
  useEffect(() => {
    setLocalEventsLimit(EVENTS_PAGE_SIZE);
    if (!serverPaged || !authToken || !selectedProfile) return;

    let cancelled = false;
    setLoadingEvents(true);
    setSrvEvents([]);
    setSrvEventsOffset(0);
    setSrvEventsHasMore(false);

    const params = new URLSearchParams({
      key: selectedProfile.key,
      jid: selectedProfile.jid || '',
      limit: String(EVENTS_PAGE_SIZE),
      offset: '0',
    });

    fetch(`/api/profiles/events?${params.toString()}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((r) => r.json())
      .then(
        (data: {
          events: ProfilePicEvent[];
          total: number;
          hasMore: boolean;
          nextOffset: number;
        }) => {
          if (cancelled) return;
          setSrvEvents(data.events ?? []);
          setSrvEventsTotal(data.total ?? 0);
          setSrvEventsHasMore(Boolean(data.hasMore));
          setSrvEventsOffset(data.nextOffset ?? 0);
        }
      )
      .catch(() => {
        if (!cancelled) setSrvEvents([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingEvents(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverPaged, authToken, selectedProfile?.key, selectedProfile?.jid]);

  const localEventsAll = selectedProfile?.events ?? [];
  const visibleEvents = serverPaged
    ? srvEvents
    : localEventsAll.slice(0, localEventsLimit);
  const eventsHasMore = serverPaged
    ? srvEventsHasMore
    : localEventsLimit < localEventsAll.length;
  const eventsTotal = serverPaged ? srvEventsTotal : localEventsAll.length;

  const loadMoreEvents = useCallback(() => {
    if (loadingEvents || loadingMoreEvents || !selectedProfile) return;
    if (!serverPaged || !authToken) {
      if (localEventsLimit < localEventsAll.length) {
        setLocalEventsLimit((p) => p + EVENTS_PAGE_SIZE);
      }
      return;
    }
    if (!srvEventsHasMore) return;

    setLoadingMoreEvents(true);
    const params = new URLSearchParams({
      key: selectedProfile.key,
      jid: selectedProfile.jid || '',
      limit: String(EVENTS_PAGE_SIZE),
      offset: String(srvEventsOffset),
    });

    fetch(`/api/profiles/events?${params.toString()}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((r) => r.json())
      .then(
        (data: {
          events: ProfilePicEvent[];
          total: number;
          hasMore: boolean;
          nextOffset: number;
        }) => {
          setSrvEvents((prev) => {
            const seen = new Set(prev.map((e) => `${e.id_registro}_${e.timestamp}`));
            return [
              ...prev,
              ...(data.events ?? []).filter(
                (e) => !seen.has(`${e.id_registro}_${e.timestamp}`)
              ),
            ];
          });
          setSrvEventsTotal(data.total ?? 0);
          setSrvEventsHasMore(Boolean(data.hasMore));
          setSrvEventsOffset(data.nextOffset ?? 0);
        }
      )
      .finally(() => setLoadingMoreEvents(false));
  }, [
    loadingEvents,
    loadingMoreEvents,
    selectedProfile,
    serverPaged,
    authToken,
    localEventsLimit,
    localEventsAll.length,
    srvEventsHasMore,
    srvEventsOffset,
  ]);

  const profilesSentinelRef = useInfiniteSentinel<HTMLDivElement>({
    hasMore: profilesHasMore,
    loading: loadingProfiles || loadingMoreProfiles,
    onLoadMore: loadMoreProfiles,
    root: profilesRoot,
  });

  const eventsSentinelRef = useInfiniteSentinel<HTMLDivElement>({
    hasMore: eventsHasMore,
    loading: loadingEvents || loadingMoreEvents,
    onLoadMore: loadMoreEvents,
    root: eventsRoot,
  });

  const totalEventsDisplay = serverPaged ? srvTotalEvents : events.length;
  const totalRemovedDisplay = serverPaged
    ? srvTotalRemoved
    : events.filter((e) => e.evento === 'eliminada').length;

  return (
    <div className="flex-1 flex min-w-0 h-full bg-[#f4f7f5] dark:bg-[#0b1110]">
      {/* Columna izquierda: lista de perfiles y grupos (más reciente primero + infinite scroll) */}
      <section
        aria-label="Lista de perfiles monitoreados"
        className={`${
          mobileDetailOpen ? 'hidden md:flex' : 'flex'
        } flex-col h-full w-full md:w-[332px] lg:w-[356px] shrink-0 bg-white dark:bg-[#111917] border-r border-[#dde5e0] dark:border-[#1f2d29]`}
      >
        <div className="px-4 pt-5 pb-3 border-b border-[#eaf0ec] dark:border-[#1b2723]">
          <div className="flex items-baseline justify-between gap-2">
            <h1 className="font-display text-xl font-semibold tracking-tight text-[#10201b] dark:text-[#eaf2ef]">
              Fotos de perfil
            </h1>
            <span className="text-[11px] font-mono tabular-nums text-[#5c716a] dark:text-[#849b93] shrink-0">
              {profilesTotalCount} perfiles
            </span>
          </div>
          <p className="mt-0.5 text-[12px] text-[#5c716a] dark:text-[#849b93] font-mono tabular-nums">
            {totalEventsDisplay} registros
            {totalRemovedDisplay > 0 ? ` · ${totalRemovedDisplay} eliminadas` : ''}
          </p>

          <div className="relative mt-3.5">
            <Search className="w-4 h-4 text-[#6d827a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar perfil, teléfono o grupo..."
              className="w-full h-9 pl-9 pr-8 rounded-lg bg-[#f3f6f4] dark:bg-[#16211e] border border-transparent focus:border-[#0d7a5f] dark:focus:border-[#2fb892] text-sm text-[#10201b] dark:text-[#eaf2ef] placeholder:text-[#758a82] focus:outline-none transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#6d827a] hover:text-[#10201b] dark:hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Filtrar perfiles"
            className="mt-3 flex items-center gap-1 p-1 rounded-lg bg-[#f1f5f3] dark:bg-[#15201d]"
          >
            {(
              [
                ['all', 'Todos'],
                ['changes', 'Cambios'],
                ['deleted', 'Eliminadas'],
                ['groups', 'Grupos'],
              ] as Array<[ProfileFilter, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={filter === id}
                type="button"
                onClick={() => setFilter(id)}
                className={`flex-1 py-1.5 px-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  filter === id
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
          ref={setProfilesRoot}
          className="flex-1 overflow-y-auto slim-scroll pb-20 md:pb-4"
        >
          {loadingProfiles && profilesList.length === 0 ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[#5c716a] dark:text-[#849b93]">
              <Loader2 className="w-5 h-5 animate-spin text-[#0d7a5f] dark:text-[#44cfab]" />
              <span>Cargando perfiles recientes...</span>
            </div>
          ) : profilesList.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-medium text-[#283c36] dark:text-[#c7dad3]">
                Sin perfiles coincidentes
              </p>
              <p className="mt-1 text-xs text-[#5c716a] dark:text-[#849b93]">
                Ajusta el filtro o la búsqueda para explorar los cambios de foto.
              </p>
            </div>
          ) : (
            <>
              <ul className="divide-y divide-[#eff3f1] dark:divide-[#192420]">
                {profilesList.map((prof) => {
                  const selected = prof.key === selectedKey;
                  return (
                    <li key={prof.key}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedKey(prof.key);
                          setMobileDetailOpen(true);
                        }}
                        className={`w-full text-left px-4 py-3.5 flex items-start gap-3 transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#eaf3ef] dark:bg-[#162823]'
                            : 'hover:bg-[#f6f9f7] dark:hover:bg-[#15201d]'
                        }`}
                      >
                        <Avatar
                          name={prof.nombre}
                          src={prof.avatar_url}
                          isGroup={prof.isGroup}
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
                              {prof.nombre}
                            </span>
                            {prof.lastTimestamp && (
                              <span className="text-[11px] font-mono tabular-nums text-[#637870] dark:text-[#849b93] shrink-0">
                                {formatShortDate(prof.lastTimestamp)}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-[12px] font-mono truncate text-[#52665f] dark:text-[#91a8a0]">
                            {prof.telefono || prof.jid}
                          </p>
                          <div className="mt-1.5 flex items-center gap-2 text-[11px] text-[#637870] dark:text-[#80978f] font-mono tabular-nums">
                            <span>
                              {prof.eventCount}{' '}
                              {prof.eventCount === 1 ? 'foto' : 'fotos'}
                            </span>
                            {prof.deletedCount > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400">
                                  <Trash2 className="w-3 h-3" />
                                  {prof.deletedCount} elim.
                                </span>
                              </>
                            )}
                            {prof.isGroup && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Grupo</span>
                              </>
                            )}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {profilesHasMore && (
                <div
                  ref={profilesSentinelRef}
                  className="py-4 flex items-center justify-center gap-2 text-xs text-[#5c716a] dark:text-[#849b93]"
                >
                  {loadingMoreProfiles ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0d7a5f] dark:text-[#44cfab]" />
                      <span>Cargando más perfiles...</span>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={loadMoreProfiles}
                      className="text-[#0d7a5f] dark:text-[#44cfab] hover:underline cursor-pointer"
                    >
                      Cargar más perfiles
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* Panel derecho: historial cronológico descendente de fotos del perfil */}
      <section
        aria-label="Historial de fotos del perfil"
        className={`${
          mobileDetailOpen ? 'flex' : 'hidden md:flex'
        } flex-1 flex-col min-w-0 h-full overflow-hidden`}
      >
        {!selectedProfile ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="w-12 h-12 rounded-2xl bg-white dark:bg-[#16221e] border border-[#dde5e0] dark:border-[#24342f] flex items-center justify-center text-[#0d7a5f] dark:text-[#44cfab]">
              <Camera className="w-6 h-6" />
            </div>
            <h2 className="mt-4 font-display text-xl font-semibold">
              Selecciona un perfil
            </h2>
            <p className="mt-1.5 text-sm text-[#4a5d56] dark:text-[#8ca39b] max-w-sm">
              Revisa las fotos más recientes primero y desliza para ver cambios anteriores.
            </p>
          </div>
        ) : (
          <>
            <header className="px-4 sm:px-6 py-4 bg-white/95 dark:bg-[#111917]/95 backdrop-blur-sm border-b border-[#dde5e0] dark:border-[#1f2d29] flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileDetailOpen(false)}
                  aria-label="Volver a lista de perfiles"
                  className="md:hidden p-2 -ml-2 rounded-lg text-[#4a5d56] hover:bg-[#f2f6f4] dark:text-[#96ada5] dark:hover:bg-[#182420] cursor-pointer"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                {selectedProfile.avatar_url ? (
                  <button
                    type="button"
                    onClick={() => {
                      const items: MediaGalleryItem[] = visibleEvents
                        .filter((ev) => Boolean(ev.media_url))
                        .map((ev, i) => ({
                          id: `${ev.id_registro}_${i}`,
                          type: 'image',
                          url: ev.media_url!,
                          senderName: selectedProfile.nombre,
                          caption:
                            ev.evento === 'inicial'
                              ? 'Foto inicial'
                              : ev.evento === 'cambio'
                              ? 'Cambio de foto'
                              : 'Foto eliminada',
                          filename: ev.ruta_archivo?.split(/[\\/]/).pop(),
                          timestamp: ev.timestamp,
                          fechaLocal: ev.fecha_local || undefined,
                        }));
                      if (onOpenGallery && items.length > 0) {
                        const matchIdx = items.findIndex(
                          (it) => it.url === selectedProfile.avatar_url
                        );
                        onOpenGallery(items, matchIdx !== -1 ? matchIdx : 0);
                      } else {
                        onOpenImage(
                          selectedProfile.avatar_url!,
                          `${selectedProfile.nombre} · Foto actual`
                        );
                      }
                    }}
                    className="cursor-zoom-in shrink-0"
                  >
                    <Avatar
                      name={selectedProfile.nombre}
                      src={selectedProfile.avatar_url}
                      isGroup={selectedProfile.isGroup}
                      size="lg"
                    />
                  </button>
                ) : (
                  <Avatar
                    name={selectedProfile.nombre}
                    isGroup={selectedProfile.isGroup}
                    size="lg"
                  />
                )}
                <div className="min-w-0">
                  <h2 className="font-display text-[18px] font-semibold leading-tight text-[#10201b] dark:text-[#eaf2ef] truncate">
                    {selectedProfile.nombre}
                  </h2>
                  <p className="mt-0.5 text-[12px] font-mono tabular-nums text-[#5c716a] dark:text-[#849b93] truncate">
                    {selectedProfile.telefono || selectedProfile.jid} ·{' '}
                    {selectedProfile.origen} ·{' '}
                    {selectedProfile.tieneFoto ? 'Con foto activa' : 'Sin foto activa'}
                  </p>
                  {selectedProfile.grupos && (
                    <p className="mt-0.5 text-[12px] text-[#4a5d56] dark:text-[#91a8a0] truncate">
                      Grupos: {selectedProfile.grupos}
                    </p>
                  )}
                </div>
              </div>
              <div className="hidden sm:block text-right shrink-0">
                <p className="text-lg font-display font-semibold tabular-nums text-[#10201b] dark:text-[#eaf2ef]">
                  {selectedProfile.eventCount}
                </p>
                <p className="text-[11px] font-mono text-[#5c716a] dark:text-[#849b93]">
                  {selectedProfile.eventCount === 1 ? 'evento' : 'eventos'}
                </p>
              </div>
            </header>

            <div
              ref={setEventsRoot}
              className="flex-1 overflow-y-auto slim-scroll px-5 sm:px-7 py-6 pb-24 md:pb-8"
            >
              {loadingEvents && visibleEvents.length === 0 ? (
                <div className="py-20 flex flex-col items-center justify-center gap-2 text-xs text-[#5c716a] dark:text-[#849b93]">
                  <Loader2 className="w-5 h-5 animate-spin text-[#0d7a5f] dark:text-[#44cfab]" />
                  <span>Cargando fotos más recientes...</span>
                </div>
              ) : visibleEvents.length === 0 ? (
                <div className="py-16 text-center max-w-md mx-auto rounded-2xl bg-white dark:bg-[#111917] border border-[#dde5e0] dark:border-[#1f2d29] px-6">
                  <Camera className="w-7 h-7 mx-auto text-[#6d827a]" />
                  <p className="mt-3 text-sm font-medium">
                    Sin cambios registrados aún
                  </p>
                  <p className="mt-1 text-xs text-[#5c716a] dark:text-[#849b93]">
                    Este perfil está monitoreado, pero no tiene eventos adicionales en la tabla fotos_perfil.
                  </p>
                </div>
              ) : (
                <>
                  <div className="max-w-5xl grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
                    {visibleEvents.map((ev, idx) => {
                      const isLatest = idx === 0;
                      const eventLabel =
                        ev.evento === 'inicial'
                          ? 'Foto inicial'
                          : ev.evento === 'cambio'
                          ? 'Cambio de foto'
                          : 'Foto eliminada';

                      return (
                        <article
                          key={`${ev.id_registro}_${idx}`}
                          className="rounded-2xl overflow-hidden bg-white dark:bg-[#111917] border border-[#dde5e0] dark:border-[#1f2d29] flex flex-col"
                        >
                          <div className="aspect-square bg-[#edf2ef] dark:bg-[#15201d] relative overflow-hidden">
                            {ev.media_url ? (
                              <button
                                type="button"
                                onClick={() => {
                                  const items: MediaGalleryItem[] = visibleEvents
                                    .filter((item) => Boolean(item.media_url))
                                    .map((item, i) => ({
                                      id: `${item.id_registro}_${i}`,
                                      type: 'image',
                                      url: item.media_url!,
                                      senderName: selectedProfile.nombre,
                                      caption:
                                        item.evento === 'inicial'
                                          ? 'Foto inicial'
                                          : item.evento === 'cambio'
                                          ? 'Cambio de foto'
                                          : 'Foto eliminada',
                                      filename: item.ruta_archivo?.split(/[\\/]/).pop(),
                                      timestamp: item.timestamp,
                                      fechaLocal: item.fecha_local || undefined,
                                    }));
                                  const targetIdx = items.findIndex(
                                    (it) => it.url === ev.media_url
                                  );
                                  if (onOpenGallery && targetIdx !== -1) {
                                    onOpenGallery(items, targetIdx);
                                  } else {
                                    onOpenImage(
                                      ev.media_url!,
                                      `${selectedProfile.nombre} · ${eventLabel} (${ev.fecha_local || formatDateTime(ev.timestamp)})`
                                    );
                                  }
                                }}
                                className="w-full h-full block cursor-zoom-in"
                              >
                                <img
                                  src={ev.media_url}
                                  alt={`${selectedProfile.nombre} - ${eventLabel}`}
                                  referrerPolicy="no-referrer"
                                  className={`w-full h-full object-cover hover:scale-[1.02] transition-transform duration-300 ${
                                    ev.evento === 'eliminada'
                                      ? 'opacity-60 grayscale'
                                      : ''
                                  }`}
                                />
                              </button>
                            ) : (
                              <div className="w-full h-full flex flex-col items-center justify-center text-[#5c716a] dark:text-[#849b93] px-4 text-center">
                                <UserCircle2 className="w-10 h-10 opacity-60" />
                                <span className="mt-2 text-xs font-mono truncate max-w-full">
                                  {ev.ruta_archivo
                                    ? ev.ruta_archivo.split(/[\\/]/).pop()
                                    : 'Sin imagen local'}
                                </span>
                              </div>
                            )}
                          </div>

                          <div className="p-4 space-y-1.5">
                            <div className="flex items-baseline justify-between gap-2">
                              <span
                                className={`text-xs font-semibold inline-flex items-center gap-1 ${
                                  ev.evento === 'eliminada'
                                    ? 'text-rose-700 dark:text-rose-400'
                                    : ev.evento === 'cambio'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-[#0d7a5f] dark:text-[#44cfab]'
                                }`}
                              >
                                {ev.evento === 'eliminada' && (
                                  <Trash2 className="w-3 h-3" />
                                )}
                                {eventLabel}
                              </span>
                              {isLatest && (
                                <span className="text-[11px] font-mono text-[#5c716a] dark:text-[#849b93]">
                                  Más reciente
                                </span>
                              )}
                            </div>

                            <p className="text-[12px] font-mono tabular-nums text-[#1e322c] dark:text-[#dcebe5]">
                              {ev.fecha_local || formatDateTime(ev.timestamp)}
                            </p>

                            {(ev.ruta_archivo || ev.sha256) && (
                              <p className="text-[11px] font-mono truncate text-[#637870] dark:text-[#7f968e]">
                                {ev.ruta_archivo
                                  ? ev.ruta_archivo.split(/[\\/]/).pop()
                                  : `sha256: ${ev.sha256?.slice(0, 12)}...`}
                              </p>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>

                  {eventsHasMore && (
                    <div
                      ref={eventsSentinelRef}
                      className="max-w-5xl py-6 flex items-center justify-center gap-2 text-xs text-[#5c716a] dark:text-[#849b93]"
                    >
                      {loadingMoreEvents ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin text-[#0d7a5f] dark:text-[#44cfab]" />
                          <span>Cargando fotos anteriores...</span>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={loadMoreEvents}
                          className="px-4 py-1.5 rounded-lg border border-[#d6e0da] dark:border-[#24342f] bg-white dark:bg-[#111917] text-[#0d7a5f] dark:text-[#44cfab] cursor-pointer"
                        >
                          Cargar fotos anteriores ({eventsTotal - visibleEvents.length} restantes)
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
    </div>
  );
};
