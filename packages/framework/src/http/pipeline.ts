import type { Middleware, MiddlewareContext } from './context.ts';

/** Erreur de programmation dans un middleware : `next()` appelé deux fois. */
export class PipelineError extends Error {
  override readonly name = 'PipelineError';
}

const ignore = (): void => {};

/**
 * Exécute les middlewares en oignon, puis `last` (le contrôleur, ou l'erreur 404/405).
 *
 * ```
 * m1 avant → m2 avant → contrôleur → m2 après → m1 après
 * ```
 *
 * - Chaque `next()` renvoie une promesse de ce que renvoie la suite de la chaîne.
 * - Toutes les erreurs, synchrones ou asynchrones, avant ou après `next()`, rejettent
 *   la promesse renvoyée : l'appelant n'a qu'un seul endroit où les rattraper.
 * - Un middleware qui renvoie une valeur sans appeler `next()` interrompt la chaîne.
 */
export function runPipeline(
  middlewares: readonly Middleware[],
  context: MiddlewareContext,
  last: () => unknown,
): Promise<unknown> {
  // Indice du dernier maillon lancé : un `next()` qui ne fait pas avancer la chaîne est un second appel.
  let reached = -1;

  // `async` : une erreur levée de façon synchrone devient elle aussi une promesse rejetée.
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
      // Si le middleware n'attend pas `next()`, un rejet ici ne doit pas faire planter
      // le processus (« unhandled rejection ») : il reste visible pour qui l'attend.
      rest.catch(ignore);
      return rest;
    });
  };

  return step(0);
}
