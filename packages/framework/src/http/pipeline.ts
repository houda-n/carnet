import type { Middleware, MiddlewareContext } from './context.ts';

export class PipelineError extends Error {
  override readonly name = 'PipelineError';
}

const ignore = (): void => {};

/** Exécute les middlewares en oignon, puis `last` (contrôleur ou erreur 404/405). */
export function runPipeline(
  middlewares: readonly Middleware[],
  context: MiddlewareContext,
  last: () => unknown,
): Promise<unknown> {
  let reached = -1;

  // `async` : une erreur synchrone devient aussi une promesse rejetée.
  const step = async (index: number): Promise<unknown> => {
    if (index <= reached) {
      throw new PipelineError('next() a été appelé plusieurs fois dans le même middleware');
    }
    reached = index;
    const middleware = middlewares[index];
    if (middleware === undefined) {
      return last();
    }
    return middleware(context, () => {
      const rest = step(index + 1);
      // Évite un « unhandled rejection » si le middleware n'attend pas next().
      rest.catch(ignore);
      return rest;
    });
  };

  return step(0);
}
