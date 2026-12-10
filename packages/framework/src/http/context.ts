import type { IncomingMessage } from 'node:http';

/** Valeurs acceptées pour générer une URL : `{ userId: 42, slug: 'paris' }`. */
export type UrlParams = Readonly<Record<string, string | number>>;

/**
 * Noms des paramètres d'un motif, déduits à la compilation :
 * `ParamNames<'/users/{userId}/files/{path*}'>` → `'userId' | 'path'`.
 */
export type ParamNames<Path extends string> = Path extends `${string}{${infer Name}}${infer Rest}`
  ? (Name extends `${infer Wildcard}*` ? Wildcard : Name) | ParamNames<Rest>
  : never;

/**
 * Paramètres de chemin d'une route : ceux de son motif sont des `string` garanties,
 * les autres (ceux d'un préfixe de groupe par exemple) sont `string | undefined`.
 */
export type RouteParams<Path extends string = string> = Readonly<Record<ParamNames<Path>, string>> &
  Readonly<Record<string, string | undefined>>;

/** Informations sur la route résolue. */
export interface ResolvedRoute {
  readonly name: string | undefined;
  readonly version: string;
  readonly path: string;
}

/** Tout ce dont un contrôleur a besoin ; il est décomposé à l'usage : `({ params, query }) => …`. */
export interface Context<Params = RouteParams> {
  readonly request: IncomingMessage;
  readonly params: Params;
  readonly query: URLSearchParams;
  readonly route: ResolvedRoute;
  /** Génère l'URL d'une route nommée, version comprise. */
  readonly url: (name: string, params?: UrlParams) => string;
}

/**
 * Un contrôleur reçoit le contexte et renvoie la donnée à répondre.
 * Pour l'instant : une valeur est envoyée en JSON (200), `undefined` donne un 204.
 */
export type Controller<Params = RouteParams> = (context: Context<Params>) => unknown;

/**
 * Contexte vu par un middleware. Un middleware global s'exécute aussi quand aucune route
 * ne correspond (404, 405, pré-vérification CORS…) : `route` vaut alors `undefined`
 * et `params` est vide.
 */
export interface MiddlewareContext extends Omit<Context, 'route'> {
  readonly route: ResolvedRoute | undefined;
}

/** La suite de la chaîne : renvoie ce que renvoient les middlewares suivants puis le contrôleur. */
export type Next = () => Promise<unknown>;

/**
 * Un middleware reçoit le contexte et la suite de la chaîne.
 * - `return next()` (ou `await next()`) passe la main, puis la reprend au retour : c'est l'oignon ;
 * - renvoyer une valeur sans appeler `next()` répond directement, le contrôleur n'est pas appelé ;
 * - lever une erreur, avant ou après `next()`, donne une réponse d'erreur au format unique.
 */
export type Middleware = (context: MiddlewareContext, next: Next) => unknown;
