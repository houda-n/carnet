import {
  HttpError,
  string,
  integer,
  oneOf,
  array,
  object,
  optional,
  withDefault,
  validate,
  type Rule,
} from '@carnet/framework';

import type {
  JourneyInput,
  JourneyPatch,
  JourneyFilters,
} from './journey.types.ts';

const titleRule = string({
  min: 1,
  max: 200,
  pattern: /\S/u,
});

const summaryRule = string({
  max: 5000,
});

const visibilityRule = oneOf(
  ['public', 'private'] as const
);

const imageRule = string({
  min: 1,
  max: 2048,
});

const coverImageRule: Rule<string | null> = (
  value,
  path,
  issues
) => {
  return value === null
    ? null
    : imageRule(value, path, issues);
};

const tagsRule = array(
  string({
    min: 1,
    max: 50,
  })
);

const createSchema = object<JourneyInput>({
  title: titleRule,
  summary: withDefault(summaryRule, ''),
  visibility: withDefault(
    visibilityRule,
    'private'
  ),
  coverImage: optional(coverImageRule),
  tags: withDefault(tagsRule, []),
});

const updateSchema = object<JourneyPatch>({
  title: optional(titleRule),
  summary: optional(summaryRule),
  visibility: optional(visibilityRule),
  coverImage: optional(coverImageRule),
  tags: optional(tagsRule),
});

const filtersSchema = object<JourneyFilters>({
  authorId: optional(
    integer({
      min: 1,
      max: 2147483647,
    })
  ),
  visibility: optional(visibilityRule),
  q: optional(string({ min: 1, max: 200 })),
  sort: withDefault(
    oneOf(['date', 'steps', 'comments'] as const),
    'date'
  ),
  order: withDefault(
    oneOf(['asc', 'desc'] as const),
    'desc'
  ),
  limit: withDefault(
    integer({
      min: 1,
      max: Number.MAX_SAFE_INTEGER,
    }),
    20
  ),
  offset: withDefault(
    integer({
      min: 0,
      max: Number.MAX_SAFE_INTEGER,
    }),
    0
  ),
});

export function validateCreate(
  input: unknown
): JourneyInput {
  return validate(createSchema, input);
}

export function validateUpdate(
  input: unknown
): JourneyPatch {
  const result = validate(
    updateSchema,
    input
  );

  if (Object.keys(result).length === 0) {
    throw new HttpError(
      422,
      'VALIDATION_ERROR',
      'Aucune modification fournie'
    );
  }

  return result;
}

function numericParam(
  value: string | null
): number | undefined {
  if (value === null) {
    return undefined;
  }

  return /^\d+$/.test(value)
    ? Number(value)
    : NaN;
}

export function validateFilters(
  query: URLSearchParams,
  maxPageSize: number
): JourneyFilters {
  const filters = validate(filtersSchema, {
    authorId: numericParam(
      query.get('authorId')
    ),
    visibility:
      query.get('visibility') ?? undefined,
    q: query.get('q') ?? undefined,
    sort: query.get('sort') ?? undefined,
    order: query.get('order') ?? undefined,
    limit: numericParam(query.get('limit')),
    offset: numericParam(query.get('offset')),
  });

  return {
    ...filters,
    limit: Math.min(
      filters.limit,
      maxPageSize
    ),
  };
}

export function validateId(
  raw: string | undefined
): number {
  const id = numericParam(raw ?? null);

  if (
    id === undefined ||
    !Number.isInteger(id) ||
    id < 1 ||
    id > 2147483647
  ) {
    throw new HttpError(
      404,
      'NOT_FOUND',
      'Carnet introuvable'
    );
  }

  return id;
}