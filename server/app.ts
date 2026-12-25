import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import { setAuthRuntimeHooks } from './auth.ts';
import apiRoutes from './routes/apiRoutes.ts';
import { ensureDbLoaded, isAccountRoleOperational, resolveAppUserByAuthId } from './store.ts';

export function createApp() {
  setAuthRuntimeHooks({
    resolveAppUserByAuthId,
    validateAccountRole: isAccountRoleOperational,
  });
  const app = express();
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use('/api', async (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    try {
      await ensureDbLoaded(true);
      next();
    } catch (err) {
      next(err);
    }
  });

  app.use(express.json({ limit: '8mb' }));
  app.use('/api', apiRoutes);
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[API error]', err);
    if (res.headersSent) return;
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });

  return app;
}
