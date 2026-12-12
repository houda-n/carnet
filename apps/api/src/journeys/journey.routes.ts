import {
  Route,
  HttpError,
  auth,
  currentUser,
  requestBody,
  json,
  type Kernel,
  type Middleware,
  type RequestState,
} from '@carnet/framework';

import { JourneyRepository } from './journey.repository.ts';
import { JourneyService } from './journey.service.ts';

import {
  validateCreate,
  validateUpdate,
  validateFilters,
  validateId,
} from './journey.validation.ts';

import type {
  ApiVersion,
} from './journey.types.ts';

function requireUserId(
  state: RequestState
): number {
  const user = state.get(currentUser);

  if (user === undefined) {
    throw new HttpError(
      401,
      'UNAUTHORIZED',
      'Authentification requise'
    );
  }

  return user.userId;
}

export function registerJourneyRoutes(
  kernel: Kernel
): void {
  const repository = new JourneyRepository(
    kernel.database
  );

  const service = new JourneyService(
    repository
  );

  const requiredAuth = auth(
    kernel.config.auth.jwtSecret
  );

  // Authentification facultative pour la lecture
  const optionalAuth: Middleware = (
    context,
    next
  ) => {
    if (
      context.request.headers.authorization
      === undefined
    ) {
      return next();
    }

    return requiredAuth(context, next);
  };

  function registerVersion(
    version: ApiVersion
  ): void {
    Route.group(
      {
        version,
        name: `journeys.${version}.`,
      },
      () => {
        // GET /journeys
        Route.get(
          '/journeys',
          async ({ query, state }) => {
            const filters = validateFilters(
              query,
              kernel.config.pagination.maxPageSize
            );

            const userId =
              state.get(currentUser)?.userId;

            const result = await service.list(
              filters,
              userId,
              version
            );

            return json(result)
              .setHeader('cache-control', 'no-store');
          }
        )
          .middleware(optionalAuth)
          .name('list');

        // GET /journeys/{id}
        Route.get(
          '/journeys/{id}',
          async ({ params, state }) => {
            const id = validateId(params.id);

            const userId =
              state.get(currentUser)?.userId;

            const result = await service.get(
              id,
              userId,
              version
            );

            return json(result)
              .setHeader('cache-control', 'no-store');
          }
        )
          .middleware(optionalAuth)
          .name('show');

        // POST /journeys
        Route.post(
          '/journeys',
          async ({ state, url }) => {
            const userId =
              requireUserId(state);

            const input = validateCreate(
              state.get(requestBody)
            );

            const journey = await service.create(
              input,
              userId,
              version
            );

            return json(journey, 201)
              .setHeader(
                'location',
                url(
                  `journeys.${version}.show`,
                  { id: journey.id }
                )
              )
              .setHeader(
                'cache-control',
                'no-store'
              );
          }
        )
          .middleware(requiredAuth)
          .name('create');

        // PATCH /journeys/{id}
        Route.patch(
          '/journeys/{id}',
          async ({ params, state }) => {
            const id = validateId(params.id);

            const userId =
              requireUserId(state);

            const input = validateUpdate(
              state.get(requestBody)
            );

            const result = await service.update(
              id,
              userId,
              input,
              version
            );

            return json(result)
              .setHeader(
                'cache-control',
                'no-store'
              );
          }
        )
          .middleware(requiredAuth)
          .name('update');

        // DELETE /journeys/{id}
        Route.delete(
          '/journeys/{id}',
          async ({ params, state }) => {
            const id = validateId(params.id);

            const userId =
              requireUserId(state);

            await service.remove(
              id,
              userId
            );
          }
        )
          .middleware(requiredAuth)
          .name('delete');
      }
    );
  }

  registerVersion('v1');
  registerVersion('v2');
}