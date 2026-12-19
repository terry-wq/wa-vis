import crypto from 'node:crypto';

interface ClaimedAdmin {
  email: string;
  salt: string;
  passwordHash: string;
}

interface SessionPayload {
  sub: string;
  exp: number;
  jti: string;
}

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const MEDIA_SIG_TTL_MS = 6 * 60 * 60 * 1000;

const sessionSecret =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const revokedTokenIds = new Set<string>();
let claimedAdmin: ClaimedAdmin | null = null;

function envAuthCredentials(): { email: string; password: string } | null {
  const email = (process.env.AUTH_EMAIL ?? '').trim().toLowerCase();
  const password = process.env.AUTH_PASSWORD ?? '';
  if (!email || !password) return null;
  return { email, password };
}

function safeEqualText(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Mantiene tiempo constante aproximado
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function signHmac(input: string): string {
  return crypto
    .createHmac('sha256', sessionSecret)
    .update(input)
    .digest('base64url');
}

export function getAuthState(): {
  configuredByEnv: boolean;
  claimed: boolean;
} {
  return {
    configuredByEnv: envAuthCredentials() !== null,
    claimed: claimedAdmin !== null,
  };
}

export function claimFirstRunAdmin(
  emailRaw: string,
  passwordRaw: string
): { ok: true; email: string } | { ok: false; status: number; error: string } {
  if (envAuthCredentials() !== null) {
    return {
      ok: false,
      status: 409,
      error: 'Las credenciales ya están definidas en el archivo .env del servidor.',
    };
  }
  if (claimedAdmin !== null) {
    return {
      ok: false,
      status: 409,
      error: 'La cuenta inicial de acceso ya fue configurada.',
    };
  }

  const email = emailRaw.trim().toLowerCase();
  if (!email || !email.includes('@')) {
    return { ok: false, status: 400, error: 'Ingresa un correo electrónico válido.' };
  }
  if (passwordRaw.length < 6) {
    return {
      ok: false,
      status: 400,
      error: 'La contraseña debe tener al menos 6 caracteres.',
    };
  }

  const salt = crypto.randomBytes(16).toString('hex');
  claimedAdmin = {
    email,
    salt,
    passwordHash: hashPassword(passwordRaw, salt),
  };

  return { ok: true, email };
}

export function verifyLogin(
  emailRaw: string,
  passwordRaw: string
): { ok: true; email: string; token: string } | { ok: false; status: number; error: string } {
  const email = emailRaw.trim().toLowerCase();
  const envCreds = envAuthCredentials();

  if (envCreds !== null) {
    const emailOk = safeEqualText(email, envCreds.email);
    const passOk = safeEqualText(passwordRaw, envCreds.password);
    if (!emailOk || !passOk) {
      return { ok: false, status: 401, error: 'Correo o contraseña incorrectos.' };
    }
    return {
      ok: true,
      email: envCreds.email,
      token: issueSessionToken(envCreds.email),
    };
  }

  if (claimedAdmin === null) {
    return {
      ok: false,
      status: 409,
      error: 'Configura primero la cuenta de acceso o define AUTH_EMAIL y AUTH_PASSWORD en .env.',
    };
  }

  const emailOk = safeEqualText(email, claimedAdmin.email);
  const candidateHash = hashPassword(passwordRaw, claimedAdmin.salt);
  const passOk = safeEqualText(candidateHash, claimedAdmin.passwordHash);
  if (!emailOk || !passOk) {
    return { ok: false, status: 401, error: 'Correo o contraseña incorrectos.' };
  }

  return {
    ok: true,
    email: claimedAdmin.email,
    token: issueSessionToken(claimedAdmin.email),
  };
}

export function issueSessionToken(email: string): string {
  const payload: SessionPayload = {
    sub: email,
    exp: Date.now() + TOKEN_TTL_MS,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signHmac(`session:${encoded}`);
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = signHmac(`session:${encoded}`);
  if (!safeEqualText(sig, expected)) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (!payload.sub || !payload.exp || !payload.jti) return null;
    if (Date.now() > payload.exp) return null;
    if (revokedTokenIds.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string | undefined): void {
  const payload = verifySessionToken(token);
  if (payload) {
    revokedTokenIds.add(payload.jti);
  }
}

export function createSignedMediaUrl(relPath: string): string {
  const cleanRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const exp = Date.now() + MEDIA_SIG_TTL_MS;
  const sig = signHmac(`media:${cleanRel}:${exp}`);
  const params = new URLSearchParams({
    rel: cleanRel,
    exp: String(exp),
    sig,
  });
  return `/api/media?${params.toString()}`;
}

export function verifyMediaSignature(
  relPath: string,
  expRaw: string,
  sig: string
): boolean {
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  const cleanRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const expected = signHmac(`media:${cleanRel}:${exp}`);
  return safeEqualText(sig, expected);
}
