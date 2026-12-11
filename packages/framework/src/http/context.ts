import type { IncomingMessage } from 'node:http';
import type { HttpResponse } from './response.ts';
import type { RequestState } from './state.ts';

/** Ex. `{ userId: 42 }`. */
export type UrlParams = Readonly<Record<string, string | number>>;

/** `ParamNames<'/users/{id}/{path*}'>` → `'id' | 'path'`. */
export type ParamNames<Path extends string> = Path extends `${string}{${infer Name}}${infer Rest}`
  ? (Name extends `${infer Wildcard}*` ? Wildcard : Name) | ParamNames<Rest>
  : never;

/** Paramètres du motif garantis ; les autres (préfixe de groupe) peuvent manquer. */
export type RouteParams<Path extends string = string> = Readonly<Record<ParamNames<Path>, string>> &
  Readonly<Record<string, string | undefined>>;

export interface ResolvedRoute {
  readonly name: string | undefined;
  readonly version: string;
  readonly path: string;
}

/** Reçu par les contrôleurs. */
export interface Context<Params = RouteParams> {
  readonly request: IncomingMessage;
  readonly params: Params;
  readonly query: URLSearchParams;
  readonly route: ResolvedRoute;
  /** Génère l'URL d'une route nommée, version comprise. */
  readonly url: (name: string, params?: UrlParams) => string;
  /** Rempli par les middlewares (ex. utilisateur connecté). */
  readonly state: RequestState;
}

/** Renvoie JSON 200, undefined 204 ou HttpResponse (autre format) */
export type Controller<Params = RouteParams> = (context: Context<Params>) => unknown;

/** En 404/405 : `route` est `undefined`, `params` est vide. */
export interface MiddlewareContext extends Omit<Context, 'route'> {
  readonly route: ResolvedRoute | undefined;
}

export type Next = () => Promise<HttpResponse>;

/** Appelle `next()` pour continuer, ou renvoie une valeur pour répondre directement. */
export type Middleware = (context: MiddlewareContext, next: Next) => unknown;
