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
  getSafeMediaMime,
  inspectConfiguredDataDir,
  queryWaAuditPage,
  queryWaChatMediaGallery,
  queryWaChatMessagesPage,
  queryWaChatsPage,
  queryWaProfileEventsPage,
  queryWaProfilesPage,
  queryWaStatusContactsPage,
  queryWaStatusesPage,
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

  // Lee data/historial.db completo en modo solo lectura (protegida, compatibilidad)
  app.get('/api/archive', requireAuth, (_req, res) => {
    const result = readWaAppArchiveFromEnv();
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result.archive);
  });

  // --- Endpoints paginados (más reciente primero · infinite scroll) ---
  app.get('/api/chats', requireAuth, (req, res) => {
    const result = queryWaChatsPage({
      limit: Number(req.query.limit),
      offset: Number(req.query.offset),
      q: typeof req.query.q === 'string' ? req.query.q : '',
      filter: typeof req.query.filter === 'string' ? req.query.filter : 'all',
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.get('/api/chats/:chatId/messages', requireAuth, (req, res) => {
    const chatId = String(req.params.chatId ?? '');
    if (!chatId) {
      res.status(400).json({ error: 'chatId requerido.' });
      return;
    }
    const result = queryWaChatMessagesPage({
      chatId,
      limit: Number(req.query.limit),
      offset: Number(req.query.offset),
      q: typeof req.query.q === 'string' ? req.query.q : '',
      filter: typeof req.query.filter === 'string' ? req.query.filter : 'all',
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.get('/api/chats/:chatId/media', requireAuth, (req, res) => {
    const rawChatId = String(req.params.chatId ?? '');
    if (!rawChatId) {
      res.status(400).json({ error: 'chatId requerido.' });
      return;
    }
    const result = queryWaChatMediaGallery(rawChatId, Number(req.query.limit) || 300);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.get('/api/audit', requireAuth, (req, res) => {
    const result = queryWaAuditPage({
      limit: Number(req.query.limit),
      offset: Number(req.query.offset),
      q: typeof req.query.q === 'string' ? req.query.q : '',
      type: typeof req.query.type === 'string' ? req.query.type : 'all',
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.get('/api/status-contacts', requireAuth, (req, res) => {
    const result = queryWaStatusContactsPage({
      limit: Number(req.query.limit),
      offset: Number(req.query.offset),
      q: typeof req.query.q === 'string' ? req.query.q : '',
      filter: typeof req.query.filter === 'string' ? req.query.filter : 'all',
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.get('/api/statuses', requireAuth, (req, res) => {
    const result = queryWaStatusesPage({
      contactKey: typeof req.query.contactKey === 'string' ? req.query.contactKey : undefined,
      limit: Number(req.query.limit),
      offset: Number(req.query.offset),
      filter: typeof req.query.filter === 'string' ? req.query.filter : 'all',
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.get('/api/profiles', requireAuth, (req, res) => {
    const result = queryWaProfilesPage({
      limit: Number(req.query.limit),
      offset: Number(req.query.offset),
      q: typeof req.query.q === 'string' ? req.query.q : '',
      filter: typeof req.query.filter === 'string' ? req.query.filter : 'all',
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.get('/api/profiles/events', requireAuth, (req, res) => {
    const profileKey = typeof req.query.key === 'string' ? req.query.key : '';
    if (!profileKey) {
      res.status(400).json({ error: 'key requerido.' });
      return;
    }
    const result = queryWaProfileEventsPage({
      profileKey,
      jid: typeof req.query.jid === 'string' ? req.query.jid : undefined,
      limit: Number(req.query.limit),
      offset: Number(req.query.offset),
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result);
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

    const stat = fs.statSync(resolved);
    const totalSize = stat.size;
    const contentType = getSafeMediaMime(resolved);
    const isInline =
      contentType.startsWith('image/') ||
      contentType.startsWith('video/') ||
      contentType.startsWith('audio/') ||
      contentType === 'application/pdf';
    const fileName = path.basename(resolved).replace(/["\r\n]/g, '_');

    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `${isInline ? 'inline' : 'attachment'}; filename="${fileName}"`
    );

    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        return;
      }
      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      const end = match[2] ? Number.parseInt(match[2], 10) : totalSize - 1;
      if (
        Number.isNaN(start) ||
        Number.isNaN(end) ||
        start >= totalSize ||
        end < start
      ) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        return;
      }
      const clampedEnd = Math.min(end, totalSize - 1);
      const chunkSize = clampedEnd - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${clampedEnd}/${totalSize}`);
      res.setHeader('Content-Length', String(chunkSize));
      const stream = fs.createReadStream(resolved, { start, end: clampedEnd });
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
      });
      stream.pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(totalSize));
    const stream = fs.createReadStream(resolved);
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
    });
    stream.pipe(res);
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
