import {
  Route,
  HttpError,
  auth,
  currentUser,
  requestBody,
  json,
  saveFormUpload,
  serveFile,
  type Kernel,
  type Middleware,
  type RequestState,
} from '@carnet/framework';

import { join } from 'node:path';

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
  JourneyInput,
} from './journey.types.ts';

// Recuperation de l'utilisateur authentifie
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

  // Configuration du stockage des images
  const coverOptions = {
    ...kernel.config.upload,

    directory: join(
      kernel.config.upload.directory,
      'journey-covers'
    ),

    allowedTypes:
      kernel.config.upload.allowedTypes.filter(
        type => type.startsWith('image/')
      ),
  };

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
        // Liste des carnets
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
              .setHeader(
                'cache-control',
                'no-store'
              );
          }
        )
          .middleware(optionalAuth)
          .name('list');

        // GET /journeys/{id}
        // Consultation d'un carnet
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
              .setHeader(
                'cache-control',
                'no-store'
              );
          }
        )
          .middleware(optionalAuth)
          .name('show');

        // POST /journeys
        // Creation avec image de couverture
        Route.post(
          '/journeys',
          async ({ request, state, url }) => {
            const userId =
              requireUserId(state);

            const contentType =
              request.headers['content-type'] ?? '';

            let input: JourneyInput;

            // Creation avec televersement
            if (
              /^multipart\/form-data\s*(;|$)/i.test(
                contentType
              )
            ) {
              const uploaded =
                await saveFormUpload(
                  request,
                  coverOptions,
                  'coverImage',
                  form => validateCreate({
                    title:
                      form.get('title') ?? undefined,

                    summary:
                      form.get('summary') ?? undefined,

                    visibility:
                      form.get('visibility') ?? undefined,

                    tags:
                      form.getAll('tags'),
                  })
                );

              input = {
                ...uploaded.data,
                coverImage: uploaded.file.fileName,
              };

            } else {
              // Creation JSON sans image
              const validated = validateCreate(
                state.get(requestBody)
              );

              input = {
                ...validated,
                coverImage: null,
              };
            }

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

        // GET /journeys/{id}/cover
        // Consultation de l'image de couverture
        Route.get(
          '/journeys/{id}/cover',
          async ({ params, state }) => {
            const id = validateId(params.id);

            const userId =
              state.get(currentUser)?.userId;

            const row = await repository.findById(
              id,
              userId
            );

            // Verification du carnet et du fichier
            if (
              row === undefined ||
              row.cover_image === null ||
              !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|gif)$/i
                .test(row.cover_image)
            ) {
              throw new HttpError(
                404,
                'NOT_FOUND',
                'Image introuvable'
              );
            }

            const response = await serveFile(
              coverOptions.directory,
              row.cover_image
            );

            return response.setHeader(
              'cache-control',
              'no-store'
            );
          }
        )
          .middleware(optionalAuth)
          .name('cover');

        // PATCH /journeys/{id}
        // Modification par le proprietaire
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
        // Suppression par le proprietaire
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

  // Enregistrement des deux versions
  registerVersion('v1');
  registerVersion('v2');
}