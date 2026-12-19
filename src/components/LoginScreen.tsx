import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';

const COVER_IMAGE = '/src/assets/images/login_archive_cover_1797649988848.jpg';

interface LoginScreenProps {
  onLogin: (session: { email: string; token: string }) => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

interface AuthStateResponse {
  configuredByEnv: boolean;
  claimed: boolean;
  dataDirConfigured: boolean;
  historyDbFound: boolean;
  mediaDirFound: boolean;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onLogin,
  isDark,
  onToggleTheme,
}) => {
  const [authState, setAuthState] = useState<AuthStateResponse | null>(null);
  const [loadingState, setLoadingState] = useState(true);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/state')
      .then(async (res) => {
        if (!res.ok) throw new Error('state_error');
        return (await res.json()) as AuthStateResponse;
      })
      .then((data) => {
        if (active) setAuthState(data);
      })
      .catch(() => {
        if (active) {
          setError('No se pudo conectar con el servidor de autenticación.');
        }
      })
      .finally(() => {
        if (active) setLoadingState(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const needsInitialSetup = Boolean(
    authState && !authState.configuredByEnv && !authState.claimed
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password) {
      setError('Ingresa tu correo electrónico y contraseña para continuar.');
      return;
    }

    if (needsInitialSetup) {
      if (password.length < 6) {
        setError('La contraseña inicial debe tener al menos 6 caracteres.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Las contraseñas no coinciden.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = needsInitialSetup ? '/api/auth/setup' : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizedEmail, password }),
      });

      const body = (await res.json()) as {
        email?: string;
        token?: string;
        error?: string;
      };

      if (!res.ok || !body.token || !body.email) {
        setError(body.error ?? 'No se pudo iniciar sesión.');
        return;
      }

      onLogin({ email: body.email, token: body.token });
    } catch {
      setError('Error de red al verificar credenciales con el servidor.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-12 bg-[#f4f7f5] dark:bg-[#0b1110] text-[#10201b] dark:text-[#eaf2ef] transition-colors">
      {/* Panel editorial izquierdo */}
      <div className="hidden lg:flex lg:col-span-6 relative overflow-hidden bg-[#10241e] items-stretch">
        {!coverFailed ? (
          <img
            src={COVER_IMAGE}
            alt="Arquitectura minimalista con vidrio esmerilado"
            referrerPolicy="no-referrer"
            onError={() => setCoverFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#0d3b2e] via-[#132924] to-[#0a1412]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#081310]/90 via-[#081310]/35 to-[#081310]/20" />

        <div className="absolute inset-0 p-12 flex flex-col justify-between">
          <div className="flex items-center gap-3 text-white">
            <div className="w-9 h-9 rounded-lg bg-white/15 backdrop-blur-sm border border-white/20 flex items-center justify-center">
              <Lock className="w-4 h-4" />
            </div>
            <span className="font-display text-lg font-semibold tracking-tight">
              Archivo WA
            </span>
          </div>

          <div className="max-w-lg text-white">
            <h1 className="font-display text-4xl font-semibold tracking-tight leading-[1.12] [text-wrap:balance]">
              Conversaciones preservadas con historial completo.
            </h1>
            <p className="mt-4 text-[15px] text-white/80 leading-relaxed">
              Consulta de solo lectura para la carpeta <span className="font-mono">data/</span> de
              <span className="font-mono"> terry-wq/wa-app</span>: mensajes, estados, ediciones,
              eliminaciones e historial de fotos de perfil sin bloquear el monitor.
            </p>
            <div className="mt-8 pt-6 border-t border-white/15 flex items-center gap-6 text-xs text-white/75 font-mono tabular-nums">
              <span>Lectura segura SQLite</span>
              <span aria-hidden="true">·</span>
              <span>Configurado por .env</span>
            </div>
          </div>
        </div>
      </div>

      {/* Panel de formulario */}
      <div className="lg:col-span-6 flex flex-col justify-between p-6 sm:p-10 lg:p-14">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 lg:hidden">
            <div className="w-8 h-8 rounded-lg bg-[#0d7a5f] text-white flex items-center justify-center">
              <Lock className="w-4 h-4" />
            </div>
            <span className="font-display text-lg font-semibold tracking-tight">
              Archivo WA
            </span>
          </div>
          <div className="hidden lg:block text-xs text-[#4a5d56] dark:text-[#8ca39b]">
            Acceso protegido · Solo lectura
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-[#d6e0da] dark:border-[#24342f] bg-white dark:bg-[#111917] text-[#283c36] dark:text-[#c7dad3] hover:bg-[#edf2ef] dark:hover:bg-[#192522] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
          >
            {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{isDark ? 'Claro' : 'Oscuro'}</span>
          </button>
        </div>

        <div className="w-full max-w-md mx-auto py-10">
          {loadingState ? (
            <div className="space-y-4">
              <div className="h-8 w-56 rounded-lg bg-[#e3eae6] dark:bg-[#192521] animate-pulse" />
              <div className="h-4 w-full rounded bg-[#e8efeb] dark:bg-[#16211e] animate-pulse" />
              <div className="h-11 w-full rounded-lg bg-[#e8efeb] dark:bg-[#16211e] animate-pulse mt-6" />
              <div className="h-11 w-full rounded-lg bg-[#e8efeb] dark:bg-[#16211e] animate-pulse" />
            </div>
          ) : (
            <>
              <h2 className="font-display text-3xl font-semibold tracking-tight [text-wrap:balance]">
                {needsInitialSetup
                  ? 'Configura el acceso inicial'
                  : 'Iniciar sesión en el visor'}
              </h2>
              <p className="mt-2.5 text-sm text-[#4a5d56] dark:text-[#8ca39b] leading-relaxed">
                {needsInitialSetup
                  ? 'Aún no hay AUTH_EMAIL ni AUTH_PASSWORD definidos en el archivo .env. Crea las credenciales de acceso para esta sesión del servidor.'
                  : 'Ingresa las credenciales configuradas en el servidor (.env) para leer el archivo en modo solo lectura.'}
              </p>

              <form onSubmit={handleSubmit} className="mt-8 space-y-5" noValidate>
                <div>
                  <label
                    htmlFor="login-email"
                    className="block text-xs font-medium text-[#283c36] dark:text-[#c7dad3] mb-1.5"
                  >
                    Correo de acceso
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="tu-correo@ejemplo.com"
                    className="w-full h-11 px-3.5 rounded-lg border border-[#cfd9d3] dark:border-[#253631] bg-white dark:bg-[#111917] text-sm text-[#10201b] dark:text-[#eaf2ef] placeholder:text-[#7c9089] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0d7a5f] dark:focus-visible:ring-[#2fb892] transition-shadow"
                  />
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-medium text-[#283c36] dark:text-[#c7dad3] mb-1.5"
                  >
                    Contraseña
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={needsInitialSetup ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full h-11 pl-3.5 pr-11 rounded-lg border border-[#cfd9d3] dark:border-[#253631] bg-white dark:bg-[#111917] text-sm text-[#10201b] dark:text-[#eaf2ef] placeholder:text-[#7c9089] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0d7a5f] dark:focus-visible:ring-[#2fb892] transition-shadow"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-[#5c716a] hover:text-[#10201b] dark:text-[#8ca39b] dark:hover:text-white cursor-pointer"
                      aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {needsInitialSetup && (
                  <div>
                    <label
                      htmlFor="login-password-confirm"
                      className="block text-xs font-medium text-[#283c36] dark:text-[#c7dad3] mb-1.5"
                    >
                      Confirmar contraseña
                    </label>
                    <input
                      id="login-password-confirm"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repite la contraseña"
                      className="w-full h-11 px-3.5 rounded-lg border border-[#cfd9d3] dark:border-[#253631] bg-white dark:bg-[#111917] text-sm text-[#10201b] dark:text-[#eaf2ef] placeholder:text-[#7c9089] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0d7a5f] dark:focus-visible:ring-[#2fb892] transition-shadow"
                    />
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="px-3.5 py-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-800 dark:text-rose-200"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-11 inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-[#0d7a5f] hover:bg-[#0a634d] dark:bg-[#2fb892] dark:hover:bg-[#26a07e] text-white dark:text-[#081310] text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#0d7a5f]"
                >
                  <span>
                    {submitting
                      ? 'Verificando...'
                      : needsInitialSetup
                      ? 'Guardar acceso y entrar'
                      : 'Entrar al archivo'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="mt-8 pt-6 border-t border-[#dde5e0] dark:border-[#1f2d29]">
                <div className="flex items-start gap-2.5 text-xs text-[#4a5d56] dark:text-[#8ca39b]">
                  <ShieldCheck className="w-4 h-4 shrink-0 text-[#0d7a5f] dark:text-[#2fb892] mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-medium text-[#283c36] dark:text-[#c7dad3]">
                      Variables de entorno en el servidor
                    </p>
                    <p className="font-mono text-[11.5px]">
                      DATA_DIR · AUTH_EMAIL · AUTH_PASSWORD
                    </p>
                    <p>
                      {authState?.historyDbFound
                        ? 'Se detectó historial.db en DATA_DIR listo para lectura.'
                        : 'Puedes definir DATA_DIR en .env o seleccionar un snapshot local al entrar.'}
                    </p>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="text-xs text-[#5c716a] dark:text-[#738a82] flex items-center justify-between">
          <span>Archivo WA · terry-wq/wa-app</span>
          <span>Solo lectura</span>
        </div>
      </div>
    </div>
  );
};
