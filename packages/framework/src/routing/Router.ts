import type { Context, Middleware, UrlParams } from '../http/context.ts';
import { buildPath, compilePattern, joinPaths, paramNames, RoutingError, splitPath, type Pattern, type Segment } from './pattern.ts';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * Contrôleur stocké sans le type précis de ses paramètres.
 * Il est déclaré comme une méthode : TypeScript compare alors les paramètres de façon bivariante,
 * ce qui permet de ranger un `Controller<RouteParams<'/users/{id}'>>` sans conversion forcée.
 * Le routeur garantit à l'exécution que chaque paramètre du motif est présent.
 */
export interface StoredController {
  handle(context: Context): unknown;
}

/** Route telle que déclarée dans le registre, avant compilation. */
export interface RouteDefinition {
  readonly method: HttpMethod;
  /** Chemin, préfixes de groupes compris, sans la version. */
  readonly path: string;
  /** `undefined` : la version par défaut de la configuration s'applique. */
  readonly version: string | undefined;
  readonly name: string | undefined;
  /** Middlewares des groupes (du plus externe au plus interne), puis ceux de la route. */
  readonly middlewares: readonly Middleware[];
  readonly controller: StoredController;
}

/** Route compilée, prête à être résolue. */
export interface CompiledRoute {
  readonly method: HttpMethod;
  /** Motif complet, version comprise : `/v1/users/{id}`. */
  readonly path: string;
  readonly version: string;
  readonly name: string | undefined;
  readonly middlewares: readonly Middleware[];
  readonly controller: StoredController;
  readonly pattern: Pattern;
  readonly paramNames: readonly string[];
}

export type Resolution =
  | { readonly kind: 'found'; readonly route: CompiledRoute; readonly params: Readonly<Record<string, string>> }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'method-not-allowed'; readonly allow: readonly string[] };

const VERSION = /^v[1-9][0-9]*$/;

/** Une version d'API valide : `v1`, `v2`… */
export const isVersion = (value: string): boolean => VERSION.test(value);

/** Nœud de l'arbre de résolution : un niveau par segment de chemin. */
interface Node {
  readonly statics: Map<string, Node>;
  /** Paramètres, triés du suffixe le plus long au plus court (`{nom}.json` avant `{nom}`). */
  readonly params: { readonly suffix: string; readonly node: Node }[];
  /** Routes qui se terminent sur ce nœud, par méthode. */
  readonly routes: Map<string, CompiledRoute>;
  /** Routes `{chemin*}` qui retiennent toute la fin du chemin depuis ce nœud. */
  readonly wildcard: Map<string, CompiledRoute>;
}

const createNode = (): Node => ({ statics: new Map(), params: [], routes: new Map(), wildcard: new Map() });

interface Candidate {
  readonly routes: Map<string, CompiledRoute>;
  readonly values: readonly string[];
}

/**
 * Parcourt l'arbre et produit les routes candidates, par ordre de priorité :
 * littéral, puis paramètre avec suffixe, puis paramètre seul, puis fin de chemin.
 * Une route entièrement statique est donc toujours trouvée avant une route dynamique,
 * quel que soit l'ordre de déclaration. Le coût dépend de la profondeur du chemin,
 * pas du nombre de routes déclarées.
 */
function* candidates(node: Node, segments: readonly string[], index: number, values: readonly string[]): Generator<Candidate> {
  const segment = segments[index];
  if (segment === undefined) {
    if (node.routes.size > 0) {
      yield { routes: node.routes, values };
    }
    return;
  }

  const child = node.statics.get(segment);
  if (child !== undefined) {
    yield* candidates(child, segments, index + 1, values);
  }
  for (const { suffix, node: next } of node.params) {
    // Un paramètre ne peut pas être vide : il faut au moins un caractère avant le suffixe.
    if (segment.length > suffix.length && segment.endsWith(suffix)) {
      yield* candidates(next, segments, index + 1, [...values, segment.slice(0, segment.length - suffix.length)]);
    }
  }
  const rest = segments.slice(index).join('/');
  if (node.wildcard.size > 0 && rest !== '') {
    yield { routes: node.wildcard, values: [...values, rest] };
  }
}

/** Décode chaque segment séparément : un "%2F" reste dans son segment. `undefined` si l'encodage est invalide. */
function decodeSegments(segments: readonly string[]): string[] | undefined {
  try {
    return segments.map((segment) => decodeURIComponent(segment));
  } catch {
    return undefined;
  }
}

const NOT_FOUND: Resolution = { kind: 'not-found' };

export class Router {
  readonly #root = createNode();
  readonly #named = new Map<string, CompiledRoute>();

  /** Compile toutes les routes ; lève une RoutingError en cas de doublon (nom, ou méthode + chemin). */
  constructor(definitions: readonly RouteDefinition[], defaultVersion: string) {
    for (const definition of definitions) {
      this.#add(definition, definition.version ?? defaultVersion);
    }
  }

  resolve(method: string, path: string): Resolution {
    if (!path.startsWith('/')) {
      return NOT_FOUND;
    }
    const segments = decodeSegments(splitPath(path));
    if (segments === undefined) {
      return NOT_FOUND;
    }

    const allowed = new Set<string>();
    for (const { routes, values } of candidates(this.#root, segments, 0, [])) {
      const route = routes.get(method);
      if (route !== undefined) {
        const params = Object.fromEntries(route.paramNames.map((name, i) => [name, String(values[i])]));
        return { kind: 'found', route, params };
      }
      for (const known of routes.keys()) {
        allowed.add(known);
      }
    }
    return allowed.size === 0 ? NOT_FOUND : { kind: 'method-not-allowed', allow: [...allowed].sort() };
  }

  /** URL d'une route nommée, version comprise. Erreur explicite si la route ou un paramètre est inconnu. */
  url(name: string, params: UrlParams = {}): string {
    const route = this.#named.get(name);
    if (route === undefined) {
      throw new RoutingError(`Route "${name}" inconnue`);
    }
    return buildPath(name, route.pattern, params);
  }

  #add(definition: RouteDefinition, version: string): void {
    if (!isVersion(version)) {
      throw new RoutingError(`Route ${definition.method} ${definition.path} : version "${version}" invalide`);
    }
    const path = joinPaths(version, definition.path);
    const pattern = compilePattern(path);
    const route: CompiledRoute = {
      method: definition.method,
      path,
      version,
      name: definition.name,
      middlewares: definition.middlewares,
      controller: definition.controller,
      pattern,
      paramNames: paramNames(pattern),
    };

    if (route.name !== undefined) {
      if (this.#named.has(route.name)) {
        throw new RoutingError(`Nom de route "${route.name}" déclaré deux fois`);
      }
      this.#named.set(route.name, route);
    }

    const node = pattern.segments.reduce((current, segment) => this.#child(current, segment), this.#root);
    const table = pattern.wildcard === undefined ? node.routes : node.wildcard;
    if (table.has(route.method)) {
      throw new RoutingError(`Route ${route.method} ${path} déclarée deux fois`);
    }
    table.set(route.method, route);
  }

  #child(node: Node, segment: Segment): Node {
    if (segment.kind === 'literal') {
      const existing = node.statics.get(segment.value);
      if (existing !== undefined) {
        return existing;
      }
      const created = createNode();
      node.statics.set(segment.value, created);
      return created;
    }
    const existing = node.params.find((param) => param.suffix === segment.suffix);
    if (existing !== undefined) {
      return existing.node;
    }
    const created = createNode();
    node.params.push({ suffix: segment.suffix, node: created });
    node.params.sort((a, b) => b.suffix.length - a.suffix.length);
    return created;
  }
}
