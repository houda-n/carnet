import type { Controller, Middleware, RouteParams } from '../http/context.ts';
import { joinPaths } from './pattern.ts';
import type { HttpMethod, RouteDefinition, StoredController } from './Router.ts';

/** Options d'un groupe de routes. Les groupes s'imbriquent : préfixes, middlewares et noms se concatènent. */
export interface GroupOptions {
  /** Préfixe de chemin : `/journeys/{journeyId}`. */
  readonly prefix?: string;
  /** Middlewares appliqués à toutes les routes du groupe. */
  readonly middleware?: readonly Middleware[];
  /** Préfixe de nom : `journeys.` → `journeys.show`. */
  readonly name?: string;
  /** Version des routes du groupe : `v2`. Le groupe le plus interne l'emporte. */
  readonly version?: string;
}

/** Route en cours de déclaration : on peut encore lui donner un nom et des middlewares. */
export class PendingRoute {
  readonly method: HttpMethod;
  readonly path: string;
  readonly controller: StoredController;
  /** Groupes ouverts au moment de la déclaration, du plus externe au plus interne. */
  readonly groups: readonly GroupOptions[];
  #name: string | undefined;
  readonly #middlewares: Middleware[] = [];

  constructor(method: HttpMethod, path: string, controller: StoredController, groups: readonly GroupOptions[]) {
    this.method = method;
    this.path = path;
    this.controller = controller;
    this.groups = groups;
  }

  /** Nomme la route ; le préfixe de nom des groupes est ajouté devant. */
  name(name: string): this {
    this.#name = name;
    return this;
  }

  /** Ajoute des middlewares propres à la route, exécutés après ceux des groupes. */
  middleware(...middlewares: readonly Middleware[]): this {
    this.#middlewares.push(...middlewares);
    return this;
  }

  toDefinition(): RouteDefinition {
    const name = this.#name;
    return {
      method: this.method,
      path: joinPaths(...this.groups.map((group) => group.prefix ?? ''), this.path),
      version: this.groups.findLast((group) => group.version !== undefined)?.version,
      name: name === undefined ? undefined : this.groups.map((group) => group.name ?? '').join('') + name,
      middlewares: [...this.groups.flatMap((group) => group.middleware ?? []), ...this.#middlewares],
      controller: this.controller,
    };
  }
}

/**
 * Registre statique des routes, à la manière de Laravel :
 *
 * ```ts
 * Route.get('/users/{id}', ({ params }) => findUser(params.id)).name('users.show');
 * Route.group({ prefix: '/admin', middleware: [auth], name: 'admin.' }, () => { … });
 * ```
 *
 * Le kernel lit ce registre au démarrage. `Route.clear()` le vide (indispensable entre deux tests).
 */
export class Route {
  static #routes: PendingRoute[] = [];
  static #groups: GroupOptions[] = [];

  static get<Path extends string>(path: Path, controller: Controller<RouteParams<Path>>): PendingRoute {
    return Route.#add('GET', path, controller);
  }

  static post<Path extends string>(path: Path, controller: Controller<RouteParams<Path>>): PendingRoute {
    return Route.#add('POST', path, controller);
  }

  static put<Path extends string>(path: Path, controller: Controller<RouteParams<Path>>): PendingRoute {
    return Route.#add('PUT', path, controller);
  }

  static patch<Path extends string>(path: Path, controller: Controller<RouteParams<Path>>): PendingRoute {
    return Route.#add('PATCH', path, controller);
  }

  static delete<Path extends string>(path: Path, controller: Controller<RouteParams<Path>>): PendingRoute {
    return Route.#add('DELETE', path, controller);
  }

  /** Déclare des routes partageant un préfixe, des middlewares, un préfixe de nom et une version. */
  static group(options: GroupOptions, declare: () => void): void {
    Route.#groups.push(options);
    try {
      declare();
    } finally {
      Route.#groups.pop();
    }
  }

  /** Vide le registre. */
  static clear(): void {
    Route.#routes = [];
    Route.#groups = [];
  }

  /** Routes déclarées, dans l'ordre de déclaration. */
  static definitions(): readonly RouteDefinition[] {
    return Route.#routes.map((route) => route.toDefinition());
  }

  static #add<Path extends string>(method: HttpMethod, path: Path, controller: Controller<RouteParams<Path>>): PendingRoute {
    const route = new PendingRoute(method, path, { handle: controller }, [...Route.#groups]);
    Route.#routes.push(route);
    return route;
  }
}
