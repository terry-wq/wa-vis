import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  claimFirstRunAdmin,
  getAuthState,
  revokeSessionToken,
  verifyLogin,
  verifyMediaSignature,
  verifySessionToken,
} from './server/auth.ts';
import {
  getPublicDataStatus,
  inspectConfiguredDataDir,
  readWaAppArchiveFromEnv,
  resolveMediaFileSafe,
} from './server/waReader.ts';

const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';

function extractBearer(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice('Bearer '.length).trim();
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sesión no válida o expirada.' });
    return;
  }
  (req as Request & { authEmail?: string }).authEmail = payload.sub;
  next();
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Estado público mínimo (no expone secretos ni rutas absolutas del servidor)
  app.get('/api/auth/state', (_req, res) => {
    const auth = getAuthState();
    const data = getPublicDataStatus();
    res.json({
      ...auth,
      ...data,
    });
  });

  // Configuración inicial de credenciales solo cuando AUTH_EMAIL/AUTH_PASSWORD no están en .env
  app.post('/api/auth/setup', (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = claimFirstRunAdmin(email, password);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    const loginResult = verifyLogin(email, password);
    if (!loginResult.ok) {
      res.status(loginResult.status).json({ error: loginResult.error });
      return;
    }
    res.status(201).json({ email: loginResult.email, token: loginResult.token });
  });

  app.post('/api/auth/login', (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = verifyLogin(email, password);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ email: result.email, token: result.token });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ email: (req as Request & { authEmail?: string }).authEmail });
  });

  app.post('/api/auth/logout', requireAuth, (req, res) => {
    revokeSessionToken(extractBearer(req));
    res.json({ ok: true });
  });

  // Información de DATA_DIR y conteos de tablas (protegida)
  app.get('/api/source-info', requireAuth, (_req, res) => {
    res.json(inspectConfiguredDataDir());
  });

  // Lee data/historial.db en modo solo lectura (protegida)
  app.get('/api/archive', requireAuth, (_req, res) => {
    const result = readWaAppArchiveFromEnv();
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result.archive);
  });

  // Sirve archivos multimedia estrictamente dentro de DATA_DIR/media/ (firma temporal o Bearer)
  app.get('/api/media', (req, res) => {
    const rel = typeof req.query.rel === 'string' ? req.query.rel : '';
    const exp = typeof req.query.exp === 'string' ? req.query.exp : '';
    const sig = typeof req.query.sig === 'string' ? req.query.sig : '';

    const bearerPayload = verifySessionToken(extractBearer(req));
    const sigValid = rel && exp && sig ? verifyMediaSignature(rel, exp, sig) : false;

    if (!bearerPayload && !sigValid) {
      res.status(401).json({ error: 'Acceso no autorizado a multimedia.' });
      return;
    }

    const resolved = resolveMediaFileSafe(rel);
    if (!resolved) {
      res.status(404).json({ error: 'Archivo multimedia no encontrado.' });
      return;
    }

    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolved);
  });

  // Integración con Vite en desarrollo o dist/ en producción
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    const info = inspectConfiguredDataDir();
    console.log(
      `[Archivo WA] Servidor iniciado en http://0.0.0.0:${PORT} | DATA_DIR=${info.dataDirDisplay} | historial.db=${info.historyDbFound ? 'OK' : 'no encontrado'}`
    );
  });
}

void startServer();
