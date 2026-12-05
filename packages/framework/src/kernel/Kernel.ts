import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { validateConfig, type FrameworkConfig } from '../config/config.ts';
import { HttpError, toErrorResponse } from '../http/errors.ts';
import { Route } from '../routing/Route.ts';
import { Router } from '../routing/Router.ts';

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
  res.writeHead(status, { ...headers, 'content-type': JSON_TYPE });
  res.end(JSON.stringify(body));
}

/**
 * Cycle de vie de l'application : validation de la config, enregistrement des routes,
 * démarrage, arrêt gracieux. À compléter : base de données, pipeline de middlewares.
 */
export class Kernel {
  readonly config: FrameworkConfig;
  private server: Server | undefined;

  constructor(config: unknown) {
    // Refuse de construire le kernel si la configuration est absente ou incohérente.
    this.config = validateConfig(config);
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

  /** Ne rejette jamais : toute erreur, synchrone ou asynchrone, devient une réponse au format unique. */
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

  private dispatch(router: Router, req: IncomingMessage): unknown {
    const { method, path, query } = readTarget(req.method, req.url);
    const resolution = router.resolve(method, path);

    if (resolution.kind === 'not-found') {
      throw new HttpError(404, 'NOT_FOUND', `Aucune route pour ${method} ${path}`);
    }
    if (resolution.kind === 'method-not-allowed') {
      const allow = resolution.allow.join(', ');
      throw new HttpError(
        405,
        'METHOD_NOT_ALLOWED',
        `Méthode ${method} non autorisée pour ${path}`,
        { allowed: resolution.allow },
        { allow },
      );
    }

    const { route, params } = resolution;
    // Les middlewares de la route (route.middlewares) seront exécutés par le pipeline, prochaine étape.
    return route.controller.handle({
      request: req,
      params,
      query,
      route: { name: route.name, version: route.version, path: route.path },
      url: (name, urlParams) => router.url(name, urlParams),
    });
  }
}
