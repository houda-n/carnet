import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { Database } from '../database/Database.ts';
import { pipeline } from 'node:stream/promises';
import { validateConfig, type FrameworkConfig } from '../config/config.ts';
import type { Context, Middleware, MiddlewareContext } from '../http/context.ts';
import { HttpError, toErrorResponse } from '../http/errors.ts';
import { runPipeline } from '../http/pipeline.ts';
import { json, type HttpResponse } from '../http/response.ts';
import { RequestState } from '../http/state.ts';
import { Route } from '../routing/Route.ts';
import { Router, type Resolution } from '../routing/Router.ts';

/** Méthode, chemin brut et paramètres de requête d'une requête entrante. */
export interface RequestTarget {
  readonly method: string;
  readonly path: string;
  readonly query: URLSearchParams;
}

/** Analyse `request.url` (relatif, d'où la base). Le chemin reste encodé ; URL invalide → chemin vide (404). */
export function readTarget(method: string | undefined, url: string | undefined): RequestTarget {
  const parsed = URL.parse(url ?? '/', 'http://localhost');
  return {
    method: method ?? 'GET',
    path: parsed === null ? '' : parsed.pathname,
    query: parsed === null ? new URLSearchParams() : parsed.searchParams,
  };
}

/** Écrit la réponse ; les en-têtes de sécurité passent sous ceux de la réponse, qui peut les surcharger. */
async function send(res: ServerResponse, response: HttpResponse, securityHeaders: Readonly<Record<string, string>>): Promise<void> {
  res.writeHead(response.status, { ...securityHeaders, ...response.headers });
  if (response.body instanceof Readable) {
    await pipeline(response.body, res);
    return;
  }
  res.end(response.body);
}

/** 404 ou 405 selon la résolution. */
function routingError(resolution: Exclude<Resolution, { kind: 'found' }>, method: string, path: string): HttpError {
  if (resolution.kind === 'not-found') {
    return new HttpError(404, 'NOT_FOUND', `Aucune route pour ${method} ${path}`);
  }
  return new HttpError(
    405,
    'METHOD_NOT_ALLOWED',
    `Méthode ${method} non autorisée pour ${path}`,
    { allowed: resolution.allow },
    { allow: resolution.allow.join(', ') },
  );
}

/** Cycle de vie : config, routes, middlewares globaux, démarrage, arrêt. */
export class Kernel {
  readonly config: FrameworkConfig;
  readonly database: Database;
  private server: Server | undefined;
  readonly #middlewares: Middleware[] = [];
  readonly #onStop: (() => void)[] = [];

  constructor(config: unknown) {
  this.config = validateConfig(config);

  this.database = new Database(
    this.config.database.url
  );
}

  /** Middlewares globaux : avant groupes et routes, même en 404/405. */
  use(...middlewares: readonly Middleware[]): this {
    this.#middlewares.push(...middlewares);
    return this;
  }

  /** Nettoyage exécuté par `stop()` (ex. minuteurs du rate limit). */
  onStop(cleanup: () => void): this {
    this.#onStop.push(cleanup);
    return this;
  }

  async start(): Promise<Server> {
    if (this.server !== undefined) {
      throw new Error('Le serveur est déjà démarré');
    }
    // Un doublon de route empêche le démarrage.
    const router = new Router(Route.definitions(), this.config.api.defaultVersion);
    const server = createServer((req, res) => {
      void this.handle(router, req, res);
    });
    await this.database.open();

try {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);

    server.listen(
      this.config.server.port,
      this.config.server.host,
      () => {
        server.off('error', reject);

        resolve();
      }
    );
  });
} catch (error) {
  await this.database.close();

  throw error;
}
    this.server = server;
    return server;
  }

  /** Arrêt gracieux : plus de nouvelles connexions, les requêtes en cours se terminent. */
async stop(): Promise<void> {
  for (const cleanup of this.#onStop) {
    cleanup();
  }

  const server = this.server;

  if (server === undefined) {
    return;
  }

  this.server = undefined;

  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });

    server.closeIdleConnections();
  });

  await this.database.close();
}

  /** Seul endroit qui écrit la réponse ; ne rejette jamais. */
  private async handle(router: Router, req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      await send(res, await this.dispatch(router, req), this.config.securityHeaders);
    } catch (error) {
      if (res.headersSent) {
        // Erreur pendant un flux déjà commencé : impossible d'envoyer une autre réponse.
        res.destroy();
        return;
      }
      const { status, headers, body } = toErrorResponse(error, this.config.env !== 'production');
      await send(res, json(body, status).setHeaders(headers), this.config.securityHeaders);
    }
  }

  /** Globaux → groupes → route → contrôleur. */
  private dispatch(router: Router, req: IncomingMessage): Promise<HttpResponse> {
    const { method, path, query } = readTarget(req.method, req.url);
    const resolution = router.resolve(method, path);
    const url = (name: string, params?: Readonly<Record<string, string | number>>): string => router.url(name, params);

    if (resolution.kind !== 'found') {
      // Les globaux tournent aussi (logger, CORS…), puis 404/405.
      const context: MiddlewareContext = {
        request: req,
        params: {},
        query,
        route: undefined,
        url,
        state: new RequestState(),
      };
      return runPipeline(this.#middlewares, context, () => {
        throw routingError(resolution, method, path);
      });
    }

    const { route, params } = resolution;
    const context: Context = {
      request: req,
      params,
      query,
      route: { name: route.name, version: route.version, path: route.path },
      url,
      state: new RequestState(),
    };
    return runPipeline([...this.#middlewares, ...route.middlewares], context, () => route.controller.handle(context));
  }
}
