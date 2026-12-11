import type { Middleware, MiddlewareContext } from './context.ts';
import { toResponse, type HttpResponse } from './response.ts';

export class PipelineError extends Error {
  override readonly name = 'PipelineError';
}

const ignore = (): void => {};

/** Exécute les middlewares en oignon, puis last (contrôleur ou erreur 404/405). */
export function runPipeline(
  middlewares: readonly Middleware[],
  context: MiddlewareContext,
  last: () => unknown,
): Promise<HttpResponse> {
  let reached = -1;

  // `async` : une erreur synchrone devient aussi une promesse rejetée.
  const step = async (index: number): Promise<HttpResponse> => {
    if (index <= reached) {
      throw new PipelineError('next() a été appelé plusieurs fois dans le même middleware');
    }
    reached = index;
    const middleware = middlewares[index];
    if (middleware === undefined) {
      return toResponse(await last());
    }
    const result = await middleware(context, () => {
      const rest = step(index + 1);
      // Évite un « unhandled rejection » si le middleware n'attend pas next().
      rest.catch(ignore);
      return rest;
    });
    return toResponse(result);
  };

  return step(0);
}
