import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { ENV_CONFIG } from './server/config/env';
import { authRouter } from './server/routes/authRoutes';
import { orgRouter } from './server/routes/orgRoutes';
import { workspaceRouter } from './server/routes/workspaceRoutes';
import { createInMemoryRateLimiter } from './server/middleware/rateLimit';
import { platformErrorHandler, platformRouter } from './server/platform/coreRoutes';

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  app.use('/api/v1/integrations/webhooks', createInMemoryRateLimiter({ windowMs: 60 * 1000, max: 300 }));
  app.use('/api/v1/integrations/webhooks', express.raw({ type: 'application/json', limit: '2mb' }));
  app.use('/api/v1/integrations/shopify/webhooks', createInMemoryRateLimiter({ windowMs: 60 * 1000, max: 300 }));
  app.use('/api/v1/integrations/shopify/webhooks', express.raw({ type: 'application/json', limit: '2mb' }));
  app.use(express.json({ limit: '20mb', verify: (req, _res, body) => { (req as typeof req & { rawBody?: Buffer }).rawBody = Buffer.from(body); } }));
  app.use(express.urlencoded({ extended: true, limit: '20mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'expertos-api' });
  });

  if (ENV_CONFIG.nodeEnv === 'production' && (!process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY)) {
    throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY are required in production.');
  }

  app.use('/api/v1/auth', createInMemoryRateLimiter({ windowMs: 15 * 60 * 1000, max: 30 }));
  app.use('/api/v1', platformRouter);
  app.use('/api/v1', platformErrorHandler);

  // File-backed prototype APIs are development-only. Production serves the Supabase/RLS platform API.
  if (ENV_CONFIG.nodeEnv !== 'production') {
    app.use('/api/auth', createInMemoryRateLimiter({ windowMs: 15 * 60 * 1000, max: 30 }));
    app.use('/api/auth', authRouter);
    app.use('/api/orgs', orgRouter);
    app.use('/api', workspaceRouter);
  }

  if (ENV_CONFIG.nodeEnv !== 'production') {
    const vitePromise = createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    vitePromise.catch((err) => {
      console.error('Failed to initialize Vite middleware:', err);
      process.exit(1);
    });
    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  httpServer.listen(ENV_CONFIG.port, '0.0.0.0', () => {
    console.log(`EXPERTOS server listening on http://0.0.0.0:${ENV_CONFIG.port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start EXPERTOS server:', err);
  process.exit(1);
});
