import { HttpError, integer, object, string, validate, withDefault } from '@carnet/framework';

export interface CommentInput {
  readonly content: string;
}

export interface CommentPage {
  readonly limit: number;
  readonly offset: number;
}

// le commentaire est du texte brut et il doit contenir autre chose que des espaces
const commentSchema = object<CommentInput>({
  content: string({ min: 1, max: 2000, pattern: /\S/ }),
});

const pageSchema = object<CommentPage>({
  limit: withDefault(integer({ min: 1, max: Number.MAX_SAFE_INTEGER }), 20),
  offset: withDefault(integer({ min: 0, max: Number.MAX_SAFE_INTEGER }), 0),
});

export function validateComment(input: unknown): CommentInput {
  return validate(commentSchema, input);
}

// les paramètres de requête arrivent en texte donc je les transforme en nombre avant de valider
function toNumber(value: string | null): number | undefined {
  if (value === null) {
    return undefined;
  }
  return /^\d+$/.test(value) ? Number(value) : NaN;
}

export function validatePage(query: URLSearchParams, maxPageSize: number): CommentPage {
  const page = validate(pageSchema, {
    limit: toNumber(query.get('limit')),
    offset: toNumber(query.get('offset')),
  });
  // une taille trop grande est ramenée au maximum et pas refusée
  return { limit: Math.min(page.limit, maxPageSize), offset: page.offset };
}

// un identifiant qui n'est pas un nombre valide donne un 404 comme une ressource absente
export function validateCommentId(raw: string | undefined): number {
  const id = toNumber(raw ?? null);
  if (id === undefined || !Number.isInteger(id) || id < 1 || id > 2147483647) {
    throw new HttpError(404, 'NOT_FOUND', 'Commentaire introuvable');
  }
  return id;
}