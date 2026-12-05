import type { UrlParams } from '../http/context.ts';

/** Erreur de déclaration ou d'utilisation des routes (motif invalide, nom inconnu, paramètre manquant…). */
export class RoutingError extends Error {
  override readonly name = 'RoutingError';
}

/**
 * Un segment de chemin compilé :
 * - `literal` : `users`      → comparé exactement ;
 * - `param`   : `{id}`       → un segment entier, non vide ;
 *               `{nom}.json` → un segment non vide terminé par le suffixe fixe `.json`.
 */
export type Segment =
  | { readonly kind: 'literal'; readonly value: string }
  | { readonly kind: 'param'; readonly name: string; readonly suffix: string };

/**
 * Motif compilé. `wildcard` est le nom du paramètre `{chemin*}` qui retient toute la fin
 * du chemin, séparateurs compris ; il n'est autorisé qu'en dernier segment.
 */
export interface Pattern {
  readonly segments: readonly Segment[];
  readonly wildcard: string | undefined;
}

const PARAM = /^\{[A-Za-z_][A-Za-z0-9_]*\*?\}[^{}]*$/;

/** Découpe un chemin en segments : `/a/b/` → `['a', 'b']`, `/` → `[]`. */
export function splitPath(path: string): string[] {
  const parts = path.split('/');
  parts.shift();
  if (parts.at(-1) === '') {
    parts.pop();
  }
  return parts;
}

/** Concatène des morceaux de chemin : `('v1', '/users/', '{id}')` → `/v1/users/{id}`. */
export function joinPaths(...paths: readonly string[]): string {
  return `/${paths
    .flatMap((path) => path.split('/'))
    .filter((part) => part !== '')
    .join('/')}`;
}

/** Compile un motif (`/users/{userId}/files/{path*}`), ou lève une RoutingError explicite. */
export function compilePattern(pattern: string): Pattern {
  if (!pattern.startsWith('/')) {
    throw new RoutingError(`Motif de route "${pattern}" : il doit commencer par "/"`);
  }
  const parts = splitPath(pattern);
  const names = new Set<string>();
  const segments: Segment[] = [];
  let wildcard: string | undefined;

  for (const [index, part] of parts.entries()) {
    if (!part.includes('{') && !part.includes('}')) {
      if (part === '') {
        throw new RoutingError(`Motif de route "${pattern}" : segment vide`);
      }
      segments.push({ kind: 'literal', value: part });
      continue;
    }

    if (!PARAM.test(part)) {
      throw new RoutingError(`Motif de route "${pattern}" : segment "${part}" invalide`);
    }
    // Forme validée par PARAM : "{nom}", "{nom*}" ou "{nom}suffixe".
    const close = part.indexOf('}');
    const inner = part.slice(1, close);
    const suffix = part.slice(close + 1);
    const isWildcard = inner.endsWith('*');
    const name = isWildcard ? inner.slice(0, -1) : inner;
    if (names.has(name)) {
      throw new RoutingError(`Motif de route "${pattern}" : paramètre "${name}" en double`);
    }
    names.add(name);

    if (!isWildcard) {
      segments.push({ kind: 'param', name, suffix });
    } else if (suffix === '' && index === parts.length - 1) {
      wildcard = name;
    } else {
      throw new RoutingError(
        `Motif de route "${pattern}" : "{${name}*}" doit être le dernier segment, sans suffixe`,
      );
    }
  }
  return { segments, wildcard };
}

/** Noms des paramètres d'un motif, dans l'ordre du chemin. */
export function paramNames(pattern: Pattern): string[] {
  const names = pattern.segments.flatMap((segment) => (segment.kind === 'param' ? [segment.name] : []));
  return pattern.wildcard === undefined ? names : [...names, pattern.wildcard];
}

/**
 * Génère un chemin à partir d'un motif compilé.
 * Même encodage que la résolution : chaque valeur passe par encodeURIComponent,
 * donc un "/", un "?" ou un espace reste contenu dans un seul segment.
 */
export function buildPath(routeName: string, pattern: Pattern, params: UrlParams): string {
  const known = new Set(paramNames(pattern));
  for (const key of Object.keys(params)) {
    if (!known.has(key)) {
      throw new RoutingError(`Route "${routeName}" : paramètre "${key}" inconnu`);
    }
  }
  const valueOf = (name: string): string => {
    const value = params[name];
    if (value === undefined || String(value) === '') {
      throw new RoutingError(`Route "${routeName}" : paramètre "${name}" manquant`);
    }
    return String(value);
  };

  const parts = pattern.segments.map((segment) =>
    segment.kind === 'literal'
      ? encodeURIComponent(segment.value)
      : encodeURIComponent(valueOf(segment.name)) + encodeURIComponent(segment.suffix),
  );
  if (pattern.wildcard !== undefined) {
    // Le paramètre de fin garde ses séparateurs : chaque morceau est encodé séparément.
    parts.push(valueOf(pattern.wildcard).split('/').map(encodeURIComponent).join('/'));
  }
  return `/${parts.join('/')}`;
}
