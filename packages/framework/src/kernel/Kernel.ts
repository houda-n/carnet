import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { validateConfig, type FrameworkConfig } from '../config/config.ts';
import type { Context, Middleware, MiddlewareContext } from '../http/context.ts';
import { HttpError, toErrorResponse } from '../http/errors.ts';
import { runPipeline } from '../http/pipeline.ts';
import { Route } from '../routing/Route.ts';
import { Router, type Resolution } from '../routing/Router.ts';

/** Méthode, chemin brut et paramètres de requête d'une requête entrante. */
export interface RequestTarget {
  readonly method: string;
  readonly path: string;
  readonly query: URLSearchParams;
}

/**
 * Analyse `request.url` avec la classe URL (séance 4). `request.url` est relatif
 * (`/users?email=a%40b.fr`), d'où la base obligatoire.
 * `pathname` reste encodé : le routeur décode chaque segment séparément, un `%2F` reste donc dans son segment.
 * Une URL impossible à analyser donne un chemin vide, que le routeur ne fait correspondre à rien (404).
 */
export function readTarget(method: string | undefined, url: string | undefined): RequestTarget {
  const parsed = URL.parse(url ?? '/', 'http://localhost');
  return {
    method: method ?? 'GET',
    path: parsed === null ? '' : parsed.pathname,
    query: parsed === null ? new URLSearchParams() : parsed.searchParams,
  };
}

const JSON_TYPE = 'application/json; charset=utf-8';

function sendJson(res: ServerResponse, status: number, headers: Readonly<Record<string, string>>, body: unknown): void {
  // Sérialiser AVANT d'écrire les en-têtes : si la valeur n'est pas sérialisable (BigInt, référence circulaire),
  // l'erreur est levée alors que rien n'est encore parti, et une réponse 500 propre reste possible.
  const payload = JSON.stringify(body);
  res.writeHead(status, { ...headers, 'content-type': JSON_TYPE });
  res.end(payload);
}

/** Erreur à lever quand le routeur n'a pas trouvé de route (404) ou pas pour cette méthode (405). */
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

/**
 * Cycle de vie de l'application : validation de la config, enregistrement des routes,
 * middlewares globaux, démarrage, arrêt gracieux. À compléter : base de données.
 */
export class Kernel {
  readonly config: FrameworkConfig;
  private server: Server | undefined;
  readonly #middlewares: Middleware[] = [];

  constructor(config: unknown) {
    // Refuse de construire le kernel si la configuration est absente ou incohérente.
    this.config = validateConfig(config);
  }

  /**
   * Ajoute des middlewares globaux : ils s'exécutent pour toutes les requêtes, avant ceux des groupes
   * et des routes, y compris quand aucune route ne correspond (404, 405).
   */
  use(...middlewares: readonly Middleware[]): this {
    this.#middlewares.push(...middlewares);
    return this;
  }

  async start(): Promise<Server> {
    if (this.server !== undefined) {
      throw new Error('Le serveur est déjà démarré');
    }
    // Les routes du registre sont compilées ici : un doublon empêche le démarrage.
    const router = new Router(Route.definitions(), this.config.api.defaultVersion);
    const server = createServer((req, res) => {
      void this.handle(router, req, res);
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.config.server.port, this.config.server.host, () => {
        server.off('error', reject);
        resolve();
      });
    });
    this.server = server;
    return server;
  }

  /** Arrêt gracieux : plus de nouvelles connexions, les requêtes en cours se terminent. */
  async stop(): Promise<void> {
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
  }

  /**
   * Ne rejette jamais : toute erreur, synchrone ou asynchrone, devient une réponse au format unique.
   * C'est le seul endroit qui écrit la réponse : elle part donc une seule fois.
   */
  private async handle(router: Router, req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const result = await this.dispatch(router, req);
      if (result === undefined) {
        res.writeHead(204).end();
        return;
      }
      sendJson(res, 200, {}, result);
    } catch (error) {
      const { status, headers, body } = toErrorResponse(error, this.config.env !== 'production');
      sendJson(res, status, headers, body);
    }
  }

  /** Résout la route, puis exécute middlewares globaux → groupes → route → contrôleur. */
  private dispatch(router: Router, req: IncomingMessage): Promise<unknown> {
    const { method, path, query } = readTarget(req.method, req.url);
    const resolution = router.resolve(method, path);
    const url = (name: string, params?: Readonly<Record<string, string | number>>): string => router.url(name, params);

    if (resolution.kind !== 'found') {
      // Les middlewares globaux s'exécutent quand même (journalisation, CORS…), puis le 404 ou le 405 est levé.
      const context: MiddlewareContext = { request: req, params: {}, query, route: undefined, url };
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
    };
    return runPipeline([...this.#middlewares, ...route.middlewares], context, () => route.controller.handle(context));
  }
}
