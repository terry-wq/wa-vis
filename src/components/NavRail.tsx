import React from 'react';
import {
  CircleDot,
  Database,
  LogOut,
  MessageSquareText,
  Moon,
  Sun,
  UserCircle2,
} from 'lucide-react';
import { AppSection } from '../types/archive';

interface NavRailProps {
  active: AppSection;
  onSelect: (section: AppSection) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
  auditCount: number;
  statusCount: number;
}

const PRIMARY_NAV_ITEMS: Array<{
  id: AppSection;
  label: string;
  shortLabel: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'chats',
    label: 'Chats',
    shortLabel: 'Chats',
    title: 'Conversaciones y cambios',
    icon: MessageSquareText,
  },
  {
    id: 'statuses',
    label: 'Estados',
    shortLabel: 'Estados',
    title: 'Estados por contacto',
    icon: CircleDot,
  },
  {
    id: 'profiles',
    label: 'Perfiles',
    shortLabel: 'Perfiles',
    title: 'Historial de fotos de perfil',
    icon: UserCircle2,
  },
];

const MOBILE_NAV_ITEMS = [
  ...PRIMARY_NAV_ITEMS,
  {
    id: 'schema' as AppSection,
    label: 'Datos',
    shortLabel: 'Datos',
    title: 'Origen de datos',
    icon: Database,
  },
];

export const NavRail: React.FC<NavRailProps> = ({
  active,
  onSelect,
  isDark,
  onToggleTheme,
  onLogout,
  auditCount,
  statusCount,
}) => {
  return (
    <>
      {/* Desktop rail lateral: 3 apartados principales + utilidades */}
      <aside
        aria-label="Navegación principal"
        className="hidden md:flex flex-col items-center justify-between w-[80px] shrink-0 py-5 border-r border-[#dde5e0] dark:border-[#1f2d29] bg-white dark:bg-[#111917]"
      >
        <div className="flex flex-col items-center gap-6 w-full">
          <button
            type="button"
            onClick={() => onSelect('chats')}
            className="w-10 h-10 rounded-xl bg-[#0d7a5f] dark:bg-[#2fb892] text-white dark:text-[#081310] font-display font-bold text-sm flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d7a5f]"
            title="Archivo WA"
          >
            WA
          </button>

          <nav className="flex flex-col items-center gap-2 w-full px-2">
            {PRIMARY_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive =
                active === item.id ||
                (item.id === 'chats' && active === 'audit');
              const badgeCount =
                item.id === 'chats'
                  ? auditCount
                  : item.id === 'statuses'
                  ? statusCount
                  : 0;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelect(item.id)}
                  title={item.title}
                  className={`relative w-full py-2.5 px-1 rounded-xl flex flex-col items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d7a5f] ${
                    isActive
                      ? 'bg-[#e6f2ee] text-[#0a5e49] dark:bg-[#16312a] dark:text-[#5ad6b2]'
                      : 'text-[#52665f] hover:bg-[#f2f6f4] hover:text-[#10201b] dark:text-[#89a098] dark:hover:bg-[#182420] dark:hover:text-[#eaf2ef]'
                  }`}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <Icon className="w-[18px] h-[18px]" />
                  <span>{item.label}</span>
                  {badgeCount > 0 && (
                    <span className="absolute top-1.5 right-2 text-[10px] font-mono tabular-nums font-semibold text-[#0d7a5f] dark:text-[#5ad6b2]">
                      {badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-col items-center gap-2 w-full px-2">
          <button
            type="button"
            onClick={() => onSelect('schema')}
            title="Configuración y fuente de datos"
            aria-current={active === 'schema' ? 'page' : undefined}
            className={`w-full py-2.5 rounded-xl flex flex-col items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer ${
              active === 'schema'
                ? 'bg-[#e6f2ee] text-[#0a5e49] dark:bg-[#16312a] dark:text-[#5ad6b2]'
                : 'text-[#52665f] hover:bg-[#f2f6f4] hover:text-[#10201b] dark:text-[#89a098] dark:hover:bg-[#182420] dark:hover:text-[#eaf2ef]'
            }`}
          >
            <Database className="w-[18px] h-[18px]" />
            <span>Datos</span>
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            title={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            className="w-full py-2.5 rounded-xl flex flex-col items-center gap-1 text-[11px] font-medium text-[#52665f] hover:bg-[#f2f6f4] hover:text-[#10201b] dark:text-[#89a098] dark:hover:bg-[#182420] dark:hover:text-[#eaf2ef] transition-colors cursor-pointer"
          >
            {isDark ? (
              <Sun className="w-[18px] h-[18px]" />
            ) : (
              <Moon className="w-[18px] h-[18px]" />
            )}
            <span>{isDark ? 'Claro' : 'Oscuro'}</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            title="Cerrar sesión"
            className="w-full py-2.5 rounded-xl flex flex-col items-center gap-1 text-[11px] font-medium text-[#52665f] hover:bg-rose-50 hover:text-rose-700 dark:text-[#89a098] dark:hover:bg-rose-950/40 dark:hover:text-rose-300 transition-colors cursor-pointer"
          >
            <LogOut className="w-[18px] h-[18px]" />
            <span>Salir</span>
          </button>
        </div>
      </aside>

      {/* Mobile barra inferior */}
      <nav
        aria-label="Navegación móvil"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-white/95 dark:bg-[#111917]/95 backdrop-blur-md border-t border-[#dde5e0] dark:border-[#1f2d29] grid grid-cols-4 px-1"
      >
        {MOBILE_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive =
            active === item.id ||
            (item.id === 'chats' && active === 'audit');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[44px] ${
                isActive
                  ? 'text-[#0d7a5f] dark:text-[#44cfab]'
                  : 'text-[#52665f] dark:text-[#89a098]'
              }`}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon className="w-[19px] h-[19px]" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};
