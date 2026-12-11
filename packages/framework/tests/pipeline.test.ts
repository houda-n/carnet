import { describe, expect, it } from 'vitest';
import type { Middleware, MiddlewareContext } from '../src/http/context.ts';
import { PipelineError, runPipeline } from '../src/http/pipeline.ts';
import type { HttpResponse } from '../src/http/response.ts';
import { RequestState } from '../src/http/state.ts';

const context: MiddlewareContext = {
  request: {} as MiddlewareContext['request'],
  params: {},
  query: new URLSearchParams(),
  route: undefined,
  url: () => '/',
  state: new RequestState(),
};

/** Donnée JSON contenue dans la réponse. */
const dataOf = (response: HttpResponse): unknown => JSON.parse(String(response.body));

/** Middleware qui note son passage avant et après `next()`. */
const trace =
  (log: string[], name: string): Middleware =>
  async (_context, next) => {
    log.push(`${name} avant`);
    const result = await next();
    log.push(`${name} après`);
    return result;
  };

describe('runPipeline — ordre en oignon', () => {
  it('exécute chaque middleware avant et après la suite, dans l’ordre de la liste', async () => {
    const log: string[] = [];
    const result = await runPipeline([trace(log, 'global'), trace(log, 'groupe'), trace(log, 'route')], context, () => {
      log.push('contrôleur');
      return 'résultat';
    });
    expect(dataOf(result)).toBe('résultat');
    expect(log).toEqual([
      'global avant',
      'groupe avant',
      'route avant',
      'contrôleur',
      'route après',
      'groupe après',
      'global après',
    ]);
  });

  it('appelle directement la fin de chaîne sans middleware', async () => {
    expect(dataOf(await runPipeline([], context, () => 42))).toBe(42);
  });

  it('transmet le même contexte à tous les maillons', async () => {
    const seen: MiddlewareContext[] = [];
    const spy: Middleware = (received, next) => {
      seen.push(received);
      return next();
    };
    await runPipeline([spy, spy], context, () => undefined);
    expect(seen).toEqual([context, context]);
  });

  it('laisse un middleware modifier la réponse au retour de next()', async () => {
    const tag: Middleware = async (_context, next) => (await next()).setHeader('X-Tag', 'oui');
    const response = await runPipeline([tag], context, () => [1, 2]);
    expect(response.headers['x-tag']).toBe('oui');
    expect(dataOf(response)).toEqual([1, 2]);
  });

  it('renvoie un 204 sans corps quand rien n’est renvoyé', async () => {
    const response = await runPipeline([], context, () => undefined);
    expect(response.status).toBe(204);
    expect(response.body).toBeUndefined();
  });
});

describe('runPipeline — robustesse', () => {
  it('un middleware peut répondre sans appeler next() : la suite n’est pas exécutée', async () => {
    const log: string[] = [];
    const cache: Middleware = () => 'depuis le cache';
    const result = await runPipeline([trace(log, 'global'), cache, trace(log, 'route')], context, () => {
      log.push('contrôleur');
    });
    expect(dataOf(result)).toBe('depuis le cache');
    expect(log).toEqual(['global avant', 'global après']);
  });

  it('une erreur levée après next() est rattrapée par l’appelant', async () => {
    const after: Middleware = async (_context, next) => {
      await next();
      throw new Error('après next');
    };
    await expect(runPipeline([after], context, () => 'ok')).rejects.toThrowError('après next');
  });

  it('une erreur du contrôleur remonte à travers les middlewares, qui peuvent la rattraper', async () => {
    const rescue: Middleware = async (_context, next) => {
      try {
        return await next();
      } catch (error) {
        return { rattrapé: error instanceof Error ? error.message : error };
      }
    };
    const result = await runPipeline([rescue], context, () => {
      throw new Error('contrôleur');
    });
    expect(dataOf(result)).toEqual({ rattrapé: 'contrôleur' });
  });

  it('une erreur synchrone dans un middleware devient une promesse rejetée', async () => {
    const sync: Middleware = () => {
      throw new Error('synchrone');
    };
    const pending = runPipeline([sync], context, () => 'ok');
    expect(pending).toBeInstanceOf(Promise);
    await expect(pending).rejects.toThrowError('synchrone');
  });

  it('une erreur asynchrone dans un middleware est capturée', async () => {
    const later: Middleware = async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      throw new Error('asynchrone');
    };
    await expect(runPipeline([later], context, () => 'ok')).rejects.toThrowError('asynchrone');
  });

  it('refuse un second appel à next() dans le même middleware', async () => {
    const twice: Middleware = async (_context, next) => {
      await next();
      return next();
    };
    let calls = 0;
    await expect(
      runPipeline([twice], context, () => {
        calls += 1;
      }),
    ).rejects.toThrowError(PipelineError);
    expect(calls).toBe(1);
  });

  it('un next() non attendu qui échoue ne fait pas planter le processus', async () => {
    // Sans protection, le rejet de next() serait une « unhandled rejection » et vitest échouerait.
    const careless: Middleware = (_context, next) => {
      void next();
      return 'réponse immédiate';
    };
    const result = await runPipeline([careless], context, () => {
      throw new Error('ignorée');
    });
    expect(dataOf(result)).toBe('réponse immédiate');
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
});
