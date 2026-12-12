import { unlink } from 'node:fs/promises';
import { join } from 'node:path';
import {
  HttpError,
  Route,
  auth,
  currentUser,
  json,
  requestBody,
  saveFormUpload,
  serveFile,
  type Kernel,
  type Middleware,
} from '@carnet/framework';
import { JourneyRepository } from '../journeys/journey.repository.ts';
import type { StepRow } from '../journeys/journey.types.ts';
import { validateId } from '../journeys/journey.validation.ts';
import { StepRepository } from './step.repository.ts';
import { validateMove, validateStepForm, validateStepId } from './step.validation.ts';

/** Nom de fichier produit par le téléversement : uuid + extension d'image. */
const PHOTO_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|gif)$/i;

const notFound = (): HttpError => new HttpError(404, 'NOT_FOUND', 'Carnet ou étape introuvable');

/** Ce que reçoit le client ; la photo passe par une route qui vérifie l'accès au carnet. */
export function toStep(row: StepRow, version: string) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    photoUrl: `/${version}/journeys/${row.journey_id}/steps/${row.id}/photo`,
    latitude: row.latitude,
    longitude: row.longitude,
    position: row.position,
    createdAt: row.created_at,
  };
}

export function registerStepRoutes(kernel: Kernel): void {
  const journeys = new JourneyRepository(kernel.database);
  const steps = new StepRepository(kernel.database);
  const requiredAuth = auth(kernel.config.auth.jwtSecret);
  const optionalAuth: Middleware = (context, next) =>
    context.request.headers.authorization === undefined ? next() : requiredAuth(context, next);

  const photoOptions = {
    ...kernel.config.upload,
    directory: join(kernel.config.upload.directory, 'step-photos'),
    allowedTypes: kernel.config.upload.allowedTypes.filter((type) => type.startsWith('image/')),
  };

  for (const version of ['v1', 'v2'] as const) {
    Route.group({ version, prefix: '/journeys/{id}/steps', name: `steps.${version}.` }, () => {
      // POST /journeys/{id}/steps en multipart : photo, title, description, position, latitude, longitude
      Route.post('/', async ({ params, request, state, url }) => {
        const journeyId = validateId(params.id);
        const userId = state.require(currentUser).userId;
        // Carnet d'un autre ou privé : 404, et la photo n'est même pas lue.
        if ((await journeys.findById(journeyId, userId))?.author_id !== userId) {
          throw notFound();
        }
        const { data, file } = await saveFormUpload(request, photoOptions, 'photo', validateStepForm);
        let row: StepRow | undefined;
        try {
          row = await steps.add(journeyId, userId, data, file.fileName);
        } catch (error) {
          await unlink(join(photoOptions.directory, file.fileName)).catch(() => {});
          throw error;
        }
        if (row === undefined) {
          // Carnet supprimé entre-temps : on ne garde pas une photo orpheline.
          await unlink(join(photoOptions.directory, file.fileName)).catch(() => {});
          throw notFound();
        }
        return json(toStep(row, version), 201).setHeader(
          'location',
          url(`journeys.${version}.show`, { id: journeyId }),
        );
      })
        .middleware(requiredAuth)
        .name('create');

      // PATCH /journeys/{id}/steps/{stepId} avec { "position": 2 }
      Route.patch('/{stepId}', async ({ params, state }) => {
        const journeyId = validateId(params.id);
        const stepId = validateStepId(params.stepId);
        const position = validateMove(state.get(requestBody));
        const result = await steps.move(journeyId, stepId, state.require(currentUser).userId, position);
        if (result === undefined) {
          throw notFound();
        }
        return { data: result.map((row) => toStep(row, version)) };
      })
        .middleware(requiredAuth)
        .name('move');

      // GET /journeys/{id}/steps/{stepId}/photo : mêmes droits que la lecture du carnet
      Route.get('/{stepId}/photo', async ({ params, state }) => {
        const journeyId = validateId(params.id);
        const stepId = validateStepId(params.stepId);
        if ((await journeys.findById(journeyId, state.get(currentUser)?.userId)) === undefined) {
          throw notFound();
        }
        const step = await steps.find(journeyId, stepId);
        if (step === undefined || !PHOTO_NAME.test(step.photo_url)) {
          throw notFound();
        }
        const response = await serveFile(photoOptions.directory, step.photo_url);
        return response.setHeader('cache-control', 'no-store');
      })
        .middleware(optionalAuth)
        .name('photo');
    });
  }
}
