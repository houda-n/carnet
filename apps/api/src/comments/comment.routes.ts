import {
  Route,
  HttpError,
  auth,
  currentUser,
  requestBody,
  json,
  escapeHtml,
  type Kernel,
  type Middleware,
} from '@carnet/framework';

import { JourneyRepository } from '../journeys/journey.repository.ts';
import { validateId } from '../journeys/journey.validation.ts';
import { CommentRepository, type CommentRow } from './comment.repository.ts';
import { validateComment, validateCommentId, validatePage } from './comment.validation.ts';

// je construis ce que je renvoie au client
function toComment(row: CommentRow) {
  return {
    id: row.id,
    journeyId: row.journey_id,
    author: { id: row.author_id, name: row.name },
    // le contenu est enregistré tel quel et je l'échappe seulement à l'affichage
    content: escapeHtml(row.content),
    createdAt: row.created_at,
  };
}

export function registerCommentRoutes(kernel: Kernel): void {
  const journeys = new JourneyRepository(kernel.database);
  const comments = new CommentRepository(kernel.database);
  const requiredAuth = auth(kernel.config.auth.jwtSecret);

  // sans jeton on lit seulement les carnets publics et avec un jeton on lit aussi les siens
  const optionalAuth: Middleware = (context, next) =>
    context.request.headers.authorization === undefined ? next() : requiredAuth(context, next);

  // je vérifie que le carnet existe et que l'utilisateur a le droit de le lire
  // un carnet privé d'un autre donne un 404 pour ne pas dévoiler qu'il existe
  async function readableJourney(rawId: string | undefined, userId: number | undefined): Promise<number> {
    const id = validateId(rawId);
    if ((await journeys.findById(id, userId)) === undefined) {
      throw new HttpError(404, 'NOT_FOUND', 'Carnet introuvable');
    }
    return id;
  }

  Route.group({ prefix: '/journeys/{id}/comments', name: 'comments.' }, () => {
    // GET /journeys/{id}/comments?limit=20&offset=0
    Route.get('/', async ({ params, query, state }) => {
      const journeyId = await readableJourney(params.id, state.get(currentUser)?.userId);
      const page = validatePage(query, kernel.config.pagination.maxPageSize);
      const result = await comments.list(journeyId, page.limit, page.offset);
      return {
        data: result.items.map(toComment),
        // je renvoie le total pour que le client puisse afficher la pagination
        pagination: { limit: page.limit, offset: page.offset, total: result.total },
      };
    })
      .middleware(optionalAuth)
      .name('list');

    // POST /journeys/{id}/comments
    Route.post('/', async ({ params, state }) => {
      const userId = state.require(currentUser).userId;
      const journeyId = await readableJourney(params.id, userId);
      const input = validateComment(state.get(requestBody));
      const commentId = await comments.create(journeyId, userId, input.content);
      const row = await comments.findById(journeyId, commentId);
      if (row === undefined) {
        throw new Error('Le commentaire n’a pas été retrouvé');
      }
      return json(toComment(row), 201);
    })
      .middleware(requiredAuth)
      .name('create');

    // DELETE /journeys/{id}/comments/{commentId}
    Route.delete('/{commentId}', async ({ params, state }) => {
      const user = state.require(currentUser);
      const journeyId = await readableJourney(params.id, user.userId);
      const comment = await comments.findById(journeyId, validateCommentId(params.commentId));
      if (comment === undefined) {
        throw new HttpError(404, 'NOT_FOUND', 'Commentaire introuvable');
      }
      // seul l'auteur du commentaire ou un admin peut le supprimer
      if (comment.author_id !== user.userId && user.role !== 'admin') {
        throw new HttpError(403, 'FORBIDDEN', 'Vous ne pouvez pas supprimer ce commentaire');
      }
      await comments.softDelete(comment.id);
    })
      .middleware(requiredAuth)
      .name('delete');
  });
}