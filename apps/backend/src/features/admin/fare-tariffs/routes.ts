import { Elysia } from 'elysia';
import { safeCall } from '../../../shared/lib/route-utils';
import type { AuthUser } from '../../../shared/middleware/auth';
import { authGuard } from '../../../shared/middleware/require-auth';
import { applyBody, previewQuery, proposeFromFuelBody, putDraftBody } from './schema';
import { fareTariffsService } from './service';

function isAdmin(user: AuthUser, set: { status: number }): boolean {
  if (user.role !== 'admin') {
    set.status = 403;
    return false;
  }
  return true;
}

export const fareTariffsRoutes = new Elysia({ prefix: '/admin' })
  .use(authGuard)
  .get(
    '/fare-tariffs/live',
    ({ user, set }) => {
      if (!isAdmin(user, set)) return { error: 'Forbidden' };
      return safeCall(() => fareTariffsService.getLive(), set);
    },
    { requireAuth: true },
  )
  .get(
    '/fare-tariffs/draft',
    ({ user, set }) => {
      if (!isAdmin(user, set)) return { error: 'Forbidden' };
      return safeCall(() => fareTariffsService.getDraft(), set);
    },
    { requireAuth: true },
  )
  .put(
    '/fare-tariffs/draft',
    ({ user, body, set }) => {
      if (!isAdmin(user, set)) return { error: 'Forbidden' };
      return safeCall(() => fareTariffsService.putDraft(body, user.email ?? user.id), set);
    },
    { body: putDraftBody, requireAuth: true },
  )
  .post(
    '/fare-tariffs/propose-from-fuel',
    ({ user, body, set }) => {
      if (!isAdmin(user, set)) return { error: 'Forbidden' };
      return safeCall(
        () => fareTariffsService.proposeFromFuel(user.email ?? user.id, body ?? {}),
        set,
      );
    },
    { body: proposeFromFuelBody, requireAuth: true },
  )
  .post(
    '/fare-tariffs/apply',
    ({ user, body, set }) => {
      if (!isAdmin(user, set)) return { error: 'Forbidden' };
      return safeCall(() => fareTariffsService.apply(user.email ?? user.id, body ?? {}), set);
    },
    { body: applyBody, requireAuth: true },
  )
  .get(
    '/fare-tariffs/apply-history',
    ({ user, set }) => {
      if (!isAdmin(user, set)) return { error: 'Forbidden' };
      return safeCall(() => fareTariffsService.getHistory(), set);
    },
    { requireAuth: true },
  )
  .get(
    '/fare-tariffs/preview',
    ({ user, query, set }) => {
      if (!isAdmin(user, set)) return { error: 'Forbidden' };
      return safeCall(() => fareTariffsService.preview(query), set);
    },
    { query: previewQuery, requireAuth: true },
  );
