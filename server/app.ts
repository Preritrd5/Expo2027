import 'dotenv/config';
import express from 'express';
import apiRoutes from './routes/apiRoutes.ts';
import { getDb } from './store.ts';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  getDb();

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  app.use(express.json({ limit: '8mb' }));
  app.use('/api', apiRoutes);
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  return app;
}
