import fs from 'fs';
import path from 'path';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { logger } from './config/logger';
import { swaggerSpec } from './config/swagger';
import { prisma } from './database/prisma';
import { errorMiddleware, notFoundMiddleware } from './common/middleware/error.middleware';
import { requestIdMiddleware } from './common/middleware/request-id.middleware';
import { sendSuccess } from './common/utils/response';
import { authRoutes } from './modules/auth/auth.routes';
import { staffRoutes } from './modules/staff/staff.routes';
import { attendanceRoutes } from './modules/attendance/attendance.routes';
import { payrollRoutes } from './modules/payroll/payroll.routes';
import { functionsRoutes } from './modules/functions/functions.routes';
import { expensesRoutes } from './modules/expenses/expenses.routes';
import { purchasesRoutes } from './modules/purchases/purchases.routes';
import { whatsappRoutes } from './modules/whatsapp/whatsapp.routes';
import { visionRoutes } from './modules/vision/vision.routes';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(requestIdMiddleware);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          upgradeInsecureRequests: null,
        },
      },
    }),
  );

  const configuredOrigins = env.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter((o) => Boolean(o) && o !== '*');

  const devPreviewOrigins =
    env.NODE_ENV === 'production' ? [] : ['http://localhost:4173', 'http://127.0.0.1:4173'];

  const allowedOrigins = Array.from(new Set([...configuredOrigins, ...devPreviewOrigins]));

  app.use(
    cors({
      origin: (origin, callback) => {
        const isDevTunnel =
          env.NODE_ENV !== 'production' &&
          Boolean(origin && origin.startsWith('https://') && origin.endsWith('.trycloudflare.com'));
        const matchesWildcard = Boolean(
          origin &&
            allowedOrigins.some(
              (pattern) =>
                pattern.startsWith('https://*.') &&
                origin.startsWith('https://') &&
                origin.endsWith(pattern.slice('https://*'.length)),
            ),
        );
        if (!origin || allowedOrigins.includes(origin) || isDevTunnel || matchesWildcard) {
          callback(null, true);
          return;
        }
        callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
    }),
  );

  app.use(
    pinoHttp({
      logger,
      customProps: (req) => ({ requestId: req.requestId }),
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));

  // Health Check
  app.get('/api/v1/health', async (req, res) => {
    let dbStatus: 'connected' | 'disconnected' = 'disconnected';
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbStatus = 'connected';
    } catch {
      dbStatus = 'disconnected';
    }

    const statusCode = dbStatus === 'connected' ? 200 : 503;
    sendSuccess(
      req,
      res,
      {
        status: dbStatus === 'connected' ? 'ok' : 'degraded',
        service: 'restaurantos-backend',
        database: dbStatus,
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      },
      statusCode,
    );
  });

  // Swagger Documentation (development / non-production)
  if (env.NODE_ENV !== 'production') {
    app.use('/api/v1/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
    app.get('/api/v1/docs.json', (_req, res) => {
      res.json(swaggerSpec);
    });
  }

  // API v1 Routes
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/staff', staffRoutes);
  app.use('/api/v1/attendance', attendanceRoutes);
  app.use('/api/v1/payroll', payrollRoutes);
  app.use('/api/v1/functions', functionsRoutes);
  app.use('/api/v1/expenses', expensesRoutes);
  app.use('/api/v1/purchases', purchasesRoutes);
  app.use('/api/v1/whatsapp', whatsappRoutes);
  app.use('/api/v1/vision', visionRoutes);

  // Serve built React SPA in production (or when SERVE_FRONTEND=true)
  const shouldServeFrontend =
    env.SERVE_FRONTEND === 'true' ||
    (env.NODE_ENV === 'production' && env.SERVE_FRONTEND !== 'false');

  if (shouldServeFrontend) {
    const frontendDistPath = path.resolve(process.cwd(), 'frontend', 'dist');
    const indexHtmlPath = path.join(frontendDistPath, 'index.html');
    if (fs.existsSync(indexHtmlPath)) {
      app.use(express.static(frontendDistPath));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api/')) {
          next();
          return;
        }
        res.sendFile(indexHtmlPath);
      });
    }
  }

  // Error handling
  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}
