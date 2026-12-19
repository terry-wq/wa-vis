import React, { useMemo, useState } from 'react';
import {
  Camera,
  Search,
  Trash2,
  UserCircle2,
  X,
} from 'lucide-react';
import { ProfilePicEvent, TrackedContactProfile } from '../types/archive';
import { formatDateTime } from '../utils/formatters';
import { Avatar } from './Avatar';

interface ProfilesViewProps {
  contacts: TrackedContactProfile[];
  events: ProfilePicEvent[];
  onOpenImage: (url: string, caption: string) => void;
}

type ProfileTab = 'events' | 'contacts';

export const ProfilesView: React.FC<ProfilesViewProps> = ({
  contacts,
  events,
  onOpenImage,
}) => {
  const [tab, setTab] = useState<ProfileTab>(
    events.length > 0 ? 'events' : 'contacts'
  );
  const [query, setQuery] = useState('');

  const filteredEvents = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return events;
    return events.filter(
      (e) =>
        e.nombre_contacto.toLowerCase().includes(q) ||
        e.telefono.toLowerCase().includes(q) ||
        e.jid.toLowerCase().includes(q) ||
        e.evento.toLowerCase().includes(q)
    );
  }, [events, query]);

  const filteredContacts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.nombre.toLowerCase().includes(q) ||
        c.telefono.toLowerCase().includes(q) ||
        c.grupos.toLowerCase().includes(q) ||
        c.jid.toLowerCase().includes(q)
    );
  }, [contacts, query]);

  const removedCount = events.filter((e) => e.evento === 'eliminada').length;

  return (
    <div className="flex-1 h-full overflow-y-auto slim-scroll bg-[#f4f7f5] dark:bg-[#0b1110] pb-24 md:pb-10">
      <div className="max-w-6xl mx-auto px-5 sm:px-8 lg:px-10 py-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-[#dde5e0] dark:border-[#1f2d29]">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
              Fotos de perfil y contactos
            </h1>
            <p className="mt-1.5 text-sm text-[#4a5d56] dark:text-[#8ca39b] font-mono tabular-nums">
              {contacts.length} monitoreados · {events.length} cambios de foto
              {removedCount > 0 ? ` · ${removedCount} eliminadas` : ''}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Vista de perfiles"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#e8efeb] dark:bg-[#141f1c] self-start"
          >
            <button
              role="tab"
              aria-selected={tab === 'events'}
              type="button"
              onClick={() => setTab('events')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'events'
                  ? 'bg-white dark:bg-[#21312c] text-[#10201b] dark:text-[#eaf2ef] shadow-xs'
                  : 'text-[#52665f] dark:text-[#89a098] hover:text-[#10201b] dark:hover:text-white'
              }`}
            >
              Historial ({events.length})
            </button>
            <button
              role="tab"
              aria-selected={tab === 'contacts'}
              type="button"
              onClick={() => setTab('contacts')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'contacts'
                  ? 'bg-white dark:bg-[#21312c] text-[#10201b] dark:text-[#eaf2ef] shadow-xs'
                  : 'text-[#52665f] dark:text-[#89a098] hover:text-[#10201b] dark:hover:text-white'
              }`}
            >
              Contactos ({contacts.length})
            </button>
          </div>
        </div>

        {/* Buscador */}
        <div className="relative mt-6 max-w-md">
          <Search className="w-4 h-4 text-[#6d827a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar contacto, teléfono o grupo..."
            className="w-full h-10 pl-9 pr-8 rounded-lg bg-white dark:bg-[#111917] border border-[#d6e0da] dark:border-[#24342f] text-sm focus:outline-none focus:border-[#0d7a5f] dark:focus:border-[#2fb892]"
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

        {tab === 'events' ? (
          filteredEvents.length === 0 ? (
            <div className="mt-8 py-16 text-center rounded-2xl bg-white dark:bg-[#111917] border border-[#dde5e0] dark:border-[#1f2d29]">
              <Camera className="w-7 h-7 mx-auto text-[#6d827a]" />
              <p className="mt-3 text-sm font-medium">
                Sin eventos en fotos_perfil
              </p>
              <p className="mt-1 text-xs text-[#5c716a] dark:text-[#849b93]">
                Carga data/historial.db y la carpeta data/ para ver cambios y eliminaciones de foto.
              </p>
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredEvents.map((ev) => (
                <article
                  key={`${ev.id_registro}_${ev.contacto_key}`}
                  className="rounded-2xl overflow-hidden bg-white dark:bg-[#111917] border border-[#dde5e0] dark:border-[#1f2d29] flex flex-col"
                >
                  <div className="aspect-square bg-[#edf2ef] dark:bg-[#15201d] relative overflow-hidden">
                    {ev.media_url ? (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenImage(
                            ev.media_url!,
                            `${ev.nombre_contacto} · ${ev.evento} (${ev.fecha_local || formatDateTime(ev.timestamp)})`
                          )
                        }
                        className="w-full h-full block cursor-zoom-in"
                      >
                        <img
                          src={ev.media_url}
                          alt={ev.nombre_contacto}
                          referrerPolicy="no-referrer"
                          className={`w-full h-full object-cover ${
                            ev.evento === 'eliminada' ? 'opacity-65 grayscale' : ''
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
                      <h3 className="text-sm font-semibold truncate">
                        {ev.nombre_contacto}
                      </h3>
                      <span
                        className={`text-[11px] font-medium shrink-0 inline-flex items-center gap-1 ${
                          ev.evento === 'eliminada'
                            ? 'text-rose-700 dark:text-rose-400'
                            : ev.evento === 'cambio'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-[#0d7a5f] dark:text-[#44cfab]'
                        }`}
                      >
                        {ev.evento === 'eliminada' && <Trash2 className="w-3 h-3" />}
                        {ev.evento === 'inicial'
                          ? 'Inicial'
                          : ev.evento === 'cambio'
                          ? 'Cambio'
                          : 'Eliminada'}
                      </span>
                    </div>
                    <p className="text-[11.5px] font-mono tabular-nums text-[#5c716a] dark:text-[#849b93]">
                      {ev.telefono || ev.jid}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[#6d827a] dark:text-[#7e958d]">
                      {ev.fecha_local || formatDateTime(ev.timestamp)}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          )
        ) : (
          <div className="mt-6 rounded-2xl bg-white dark:bg-[#111917] border border-[#dde5e0] dark:border-[#1f2d29] overflow-x-auto">
            {filteredContacts.length === 0 ? (
              <div className="py-14 text-center text-sm text-[#5c716a] dark:text-[#849b93]">
                No hay contactos monitoreados para mostrar.
              </div>
            ) : (
              <table className="w-full text-left text-sm min-w-[620px]">
                <thead>
                  <tr className="border-b border-[#eaf0ec] dark:border-[#1b2723] text-xs text-[#5c716a] dark:text-[#849b93]">
                    <th className="py-3 px-4 font-semibold">Contacto / Grupo</th>
                    <th className="py-3 px-4 font-semibold">Teléfono / JID</th>
                    <th className="py-3 px-4 font-semibold">Origen</th>
                    <th className="py-3 px-4 font-semibold">Grupos</th>
                    <th className="py-3 px-4 font-semibold">Foto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eff3f1] dark:divide-[#192420]">
                  {filteredContacts.map((c) => (
                    <tr
                      key={c.contacto_key}
                      className="hover:bg-[#f8faf9] dark:hover:bg-[#15201d]"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <Avatar
                            name={c.nombre}
                            src={c.avatar_url}
                            isGroup={c.jid.endsWith('@g.us')}
                            size="sm"
                          />
                          <span className="font-medium truncate max-w-[200px]">
                            {c.nombre}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-[#4a5d56] dark:text-[#96ada5]">
                        {c.telefono || c.jid}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#52665f] dark:text-[#89a098]">
                        {c.origen || (c.es_contacto ? 'Agenda' : 'Chat')}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#52665f] dark:text-[#89a098] max-w-[220px] truncate">
                        {c.grupos || '—'}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono">
                        {c.tiene_foto ? 'Activa' : 'Sin foto'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
