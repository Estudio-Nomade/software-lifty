import { swagger } from '@elysiajs/swagger';
import { Elysia } from 'elysia';
import {
  accountDeletionInternalRoutes,
  accountDeletionRoutes,
} from './features/account-deletion/routes';
import { fareTariffsRoutes } from './features/admin/fare-tariffs/routes';
import { fuelPriceRoutes } from './features/admin/fuel-price/routes';
import { adminApproveRoute, adminRoutes } from './features/admin/routes';
import { transitOperatorsRoutes } from './features/admin/transit-operators/routes';
import { authRoutes } from './features/auth/routes';
import { cancellationService } from './features/cancellations/service';
import { districtsRoutes } from './features/districts/routes';
import { driversRoutes } from './features/drivers/routes';
import { driverStatsRoutes, earningsRoutes } from './features/earnings/routes';
import { kycRoutes } from './features/kyc/routes';
import { locationHttpPlugin, locationWsPlugin } from './features/location/routes';
import { mapsRoutes } from './features/maps/routes';
import { notificationsRoutes } from './features/notifications/routes';
import { passengerTripRoutes } from './features/passenger-trips/routes';
import { passengersRoutes } from './features/passengers/routes';
import { paymentMethodsRoutes } from './features/payment-methods/routes';
import { ratingsRoutes } from './features/ratings/routes';
import { startServiceMarketsReload } from './features/service-markets/reload-scheduler';
import {
  serviceMarketsAdminRoutes,
  serviceMarketsPublicRoutes,
} from './features/service-markets/routes';
import { reloadServiceMarketsCache } from './features/service-markets/service';
import { sosRoutes } from './features/sos/routes';
import { transitBridgeRoutes } from './features/transit-bridge/routes';
import { transitRoutes } from './features/transit/routes';
import { tripRoutes, tripWebhookRoute } from './features/trips/routes';
import { tripService } from './features/trips/service';
import { getDb, getPool, resetDb } from './shared/db/client';
import { startStaleDriverCleanup, stopStaleDriverCleanup } from './shared/lib/cleanup';
import { getDiditEnv } from './shared/lib/didit';
import { runReadyChecks } from './shared/lib/health';
import { logger } from './shared/lib/logger';
import { dbPoolAvailable, dbPoolSize, registry } from './shared/lib/metrics';
import { closeRedis, getRedis } from './shared/lib/redis';
import { authPlugin } from './shared/middleware/auth';
import { metricsMiddleware } from './shared/middleware/metrics';
import { rateLimit } from './shared/middleware/ratelimit';
import { requestId } from './shared/middleware/request-id';
import { cors, securityHeaders } from './shared/middleware/security';

function validateEnv() {
  const required = ['SUPABASE_URL', 'DATABASE_URL', 'RESEND_API_KEY'];
  for (const key of required) {
    if (!process.env[key]) throw new Error(`Missing required env var: ${key}`);
  }
  const port = process.env.PORT;
  if (port !== undefined && (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)) {
    throw new Error('PORT must be a valid port number (1-65535)');
  }
}

if (process.env.NODE_ENV === 'production') {
  validateEnv();
}

export function createApp(customAuthPlugin?: typeof authPlugin) {
  getDiditEnv(); // fail fast on an invalid DIDIT_ENV
  const app = new Elysia();

  if (process.env.NODE_ENV !== 'production') {
    app.use(
      swagger({
        path: '/docs',
        documentation: {
          info: {
            title: 'Lifty API',
            version: '1.0.0',
            description: 'Driver-Side MVP — Lifty backend. 49 endpoints, 15 DB tables, 111 tests.',
          },
          tags: [
            { name: 'auth', description: 'Perfil y logout (auth via Supabase)' },
            { name: 'kyc', description: 'Verificación de identidad DIDIT' },
            { name: 'trips', description: 'State machine de viajes' },
            { name: 'location', description: 'WebSocket ubicación en tiempo real' },
            { name: 'maps', description: 'Proxy Google Maps' },
            { name: 'earnings', description: 'Ganancias y estadísticas' },
            { name: 'ratings', description: 'Calificaciones' },
            { name: 'sos', description: 'Emergencias' },
            { name: 'notifications', description: 'Push tokens (Expo)' },
            { name: 'drivers', description: 'Perfil público y privado' },
            { name: 'districts', description: 'Zonas operativas' },
          ],
        },
      }),
    );
  }

  app
    .use(cors)
    .use(securityHeaders)
    .use(requestId)
    .use(metricsMiddleware)
    .use(
      rateLimit({
        windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 60_000,
        max: Number(process.env.RATE_LIMIT_MAX) || 100,
      }),
    )
    .use(customAuthPlugin ?? authPlugin)
    .use(locationWsPlugin)
    .group('/api', (app) =>
      app
        .use(authRoutes)
        .use(accountDeletionRoutes)
        .use(accountDeletionInternalRoutes)
        .use(adminApproveRoute)
        .use(adminRoutes)
        .use(transitRoutes)
        .use(transitBridgeRoutes)
        .use(fuelPriceRoutes)
        .use(fareTariffsRoutes)
        .use(transitOperatorsRoutes)
        .use(serviceMarketsAdminRoutes)
        .use(serviceMarketsPublicRoutes)
        .use(paymentMethodsRoutes)
        .use(kycRoutes)
        .use(tripRoutes)
        .use(tripWebhookRoute)
        .use(mapsRoutes)
        .use(earningsRoutes)
        .use(driverStatsRoutes)
        .use(ratingsRoutes)
        .use(sosRoutes)
        .use(notificationsRoutes)
        .use(passengersRoutes)
        .use(driversRoutes)
        .use(districtsRoutes)
        .use(passengerTripRoutes)
        .use(locationHttpPlugin),
    )
    .get('/', () => {
      const isProd = process.env.NODE_ENV === 'production';
      return {
        name: 'lifty-api',
        health: '/health',
        ready: '/ready',
        api: '/api',
        ...(isProd ? {} : { docs: '/docs' }),
      };
    })
    .get('/favicon.ico', ({ set }) => {
      set.status = 204;
      return null;
    })
    .get('/health', async ({ set }) => {
      const checks: Record<string, string> = {};
      let degraded = false;

      try {
        await getDb().execute('SELECT 1');
        checks.database = 'connected';
      } catch (err) {
        checks.database = 'disconnected';
        degraded = true;
        logger.warn('[HEALTH] DB check failed', { error: (err as Error).message });
      }

      const redis = getRedis();
      if (redis) {
        try {
          await redis.ping();
          checks.redis = 'connected';
        } catch (err) {
          checks.redis = 'disconnected';
          degraded = true;
          logger.warn('[HEALTH] Redis check failed', { error: (err as Error).message });
        }
      } else {
        checks.redis = 'unconfigured';
      }

      if (process.env.RESEND_API_KEY) {
        checks.resend = 'configured';
      }
      if (process.env.SUPABASE_URL) {
        checks.supabase = 'configured';
      }
      if (process.env.DIDIT_API_KEY) {
        checks.didit = 'configured';
      }

      set.status = degraded ? 200 : 200;
      return {
        status: degraded ? 'degraded' : 'ok',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        checks,
      };
    })
    .get('/ready', async ({ set }) => {
      const { ready, reason } = await runReadyChecks();
      if (!ready) {
        set.status = 503;
        return { status: 'not ready', reason };
      }
      return { status: 'ready' };
    })
    .get('/metrics', ({ set }) => {
      const pool = getPool();
      if (pool) {
        dbPoolSize.set({}, pool.totalCount);
        dbPoolAvailable.set({}, pool.idleCount);
      }
      set.headers['Content-Type'] = 'text/plain; version=0.0.4; charset=utf-8';
      return registry.getPrometheusText();
    });

  app.onError(({ code, error, set, request }) => {
    const e = error as Error;
    const msg = e?.message ?? 'Unknown error';
    const isDev = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test';
    const url = request ? new URL(request.url) : null;
    const path = url?.pathname ?? '?';

    // Resolve status before logging so NOT_FOUND never appears as 200.
    let status: number;
    switch (code) {
      case 'NOT_FOUND':
        status = 404;
        break;
      case 'VALIDATION':
        status = 400;
        break;
      default:
        status = typeof set.status === 'number' ? set.status : 500;
    }
    set.status = status;

    const isBrowserProbe = path === '/' || path === '/favicon.ico';
    if (!(code === 'NOT_FOUND' && isBrowserProbe)) {
      logger.error(`[ERROR] ${code ?? 'UNKNOWN'} ${request?.method ?? '?'} ${path} → ${msg}`, {
        code: code ?? 'UNKNOWN',
        status,
        method: request?.method ?? '?',
        path,
        ...(isDev && e?.stack ? { stack: e.stack } : {}),
      });
    }

    switch (code) {
      case 'NOT_FOUND':
        return {
          error: { code: 'NOT_FOUND', message: msg, status: 404 },
          meta: { timestamp: new Date().toISOString() },
        };
      case 'VALIDATION':
        return {
          error: { code: 'VALIDATION_ERROR', message: msg, status: 400 },
          meta: { timestamp: new Date().toISOString() },
        };
      default:
        return {
          error: {
            code: 'INTERNAL_ERROR',
            message: isDev ? msg : 'Something went wrong',
            status,
          },
          meta: { timestamp: new Date().toISOString() },
        };
    }
  });

  return app;
}

if (process.env.NODE_ENV !== 'test') {
  const app = createApp().listen(process.env.PORT || 3000);
  logger.info('Server running on port', String(app.server?.port));

  reloadServiceMarketsCache().catch((err) => {
    logger.warn('[boot] service markets cache load failed', {
      message: (err as Error).message,
    });
  });
  // Re-read active markets periodically: recovers from a failed boot load and
  // picks up admin changes made by other processes.
  const stopServiceMarketsReload = startServiceMarketsReload();

  startStaleDriverCleanup();

  const offerExpirer = setInterval(() => {
    tripService.expireStaleOffers().catch((err) => {
      logger.error('[offerExpirer] Error:', (err as Error).message);
    });
    cancellationService.expireSearchTimeouts().catch((err) => {
      logger.error('[searchTimeout] Error:', (err as Error).message);
    });
  }, 5_000);

  process.on('SIGINT', async () => {
    logger.info('Shutting down...');
    clearInterval(offerExpirer);
    stopServiceMarketsReload();
    stopStaleDriverCleanup();
    await app.stop();
    resetDb();
    await closeRedis();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    logger.info('Shutting down...');
    clearInterval(offerExpirer);
    stopServiceMarketsReload();
    stopStaleDriverCleanup();
    await app.stop();
    resetDb();
    await closeRedis();
    process.exit(0);
  });
}
