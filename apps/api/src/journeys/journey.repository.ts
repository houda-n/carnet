import {
  QueryBuilder,
  type QueryExecutor,
} from '@carnet/framework';

import type {
  JourneyInput,
  JourneyPatch,
  JourneyFilters,
  JourneyRow,
  StepRow,
  CommentRow,
} from './journey.types.ts';

const schema = {
  journeys: [
    'id',
    'author_id',
    'title',
    'summary',
    'visibility',
    'cover_image',
    'tags',
    'created_at',
    'updated_at',
  ],
  users: [
    'id',
    'name',
  ],
  steps: [
    'id',
    'journey_id',
    'title',
    'description',
    'photo_url',
    'latitude',
    'longitude',
    'position',
    'created_at',
  ],
  comments: [
    'id',
    'journey_id',
    'author_id',
    'content',
    'created_at',
    'deleted_at',
  ],
} as const;

const sortColumns = {
  date: 'journeys.created_at',
  steps: 'step_count',
  comments: 'comment_count',
} as const;

// Restrictions de lecture
function readable<T extends object>(
  query: QueryBuilder<T>,
  userId: number | undefined
): QueryBuilder<T> {
  if (userId === undefined) {
    return query.where(
      'visibility',
      '=',
      'public'
    );
  }

  return query.whereAny([
    {
      column: 'visibility',
      value: 'public',
    },
    {
      column: 'author_id',
      value: userId,
    },
  ]);
}

// Filtres de recherche
function applyFilters<T extends object>(
  query: QueryBuilder<T>,
  filters: JourneyFilters
): QueryBuilder<T> {
  if (filters.authorId !== undefined) {
    query.where(
      'author_id',
      '=',
      filters.authorId
    );
  }

  if (filters.visibility !== undefined) {
    query.where(
      'visibility',
      '=',
      filters.visibility
    );
  }

  if (filters.q !== undefined) {
    query.search(
      ['title', 'summary'],
      filters.q
    );
  }

  return query;
}

export class JourneyRepository {
  private readonly db: QueryExecutor;

  constructor(db: QueryExecutor) {
    this.db = db;
  }

  // Requete commune avec auteur et compteurs
  private detailedQuery(): QueryBuilder<JourneyRow> {
    return new QueryBuilder<JourneyRow>(
      schema,
      'journeys'
    )
      .join(
        'users',
        'journeys.author_id',
        'users.id'
      )
      .join(
        'steps',
        'journeys.id',
        'steps.journey_id',
        'LEFT'
      )
      .join(
        'comments',
        'journeys.id',
        'comments.journey_id',
        'LEFT',
        'comments.deleted_at'
      )
      .select(
        'journeys.id',
        'journeys.author_id',
        'journeys.title',
        'journeys.summary',
        'journeys.visibility',
        'journeys.cover_image',
        'journeys.tags',
        'journeys.created_at',
        'journeys.updated_at',
        'users.name'
      )
      .aggregate(
        'COUNT',
        'steps.id',
        'step_count',
        true
      )
      .aggregate(
        'COUNT',
        'comments.id',
        'comment_count',
        true
      )
      .groupBy(
        'journeys.id',
        'users.name'
      );
  }

  // Liste des carnets avec pagination
  async list(
    filters: JourneyFilters,
    userId: number | undefined
  ): Promise<{
    items: JourneyRow[];
    total: number;
  }> {
    const dataQuery = applyFilters(
      readable(
        this.detailedQuery(),
        userId
      ),
      filters
    )
      .orderBy(
        sortColumns[filters.sort],
        filters.order
      )
      .orderBy('journeys.id', filters.order)
      .limit(filters.limit)
      .offset(filters.offset)
      .build();

    const countQuery = applyFilters(
      readable(
        new QueryBuilder<{ total: string }>(
          schema,
          'journeys'
        ),
        userId
      ),
      filters
    )
      .aggregate('COUNT', '*', 'total')
      .build();

    const [items, count] = await Promise.all([
      dataQuery.execute(this.db),
      countQuery.execute(this.db),
    ]);

    return {
      items,
      total: Number(count[0]?.total ?? 0),
    };
  }

  // Consultation d'un carnet lisible
  async findById(
    id: number,
    userId: number | undefined
  ): Promise<JourneyRow | undefined> {
    const rows = await readable(
      this.detailedQuery(),
      userId
    )
      .where('journeys.id', '=', id)
      .build()
      .execute(this.db);

    return rows[0];
  }

  // Creation
  async create(
    input: JourneyInput,
    authorId: number
  ): Promise<number> {
    const rows = await new QueryBuilder<{
      id: number;
    }>(schema, 'journeys')
      .insert({
        author_id: authorId,
        title: input.title,
        summary: input.summary,
        visibility: input.visibility,
        cover_image: input.coverImage ?? null,
        tags: input.tags,
      })
      .execute(this.db);

    const row = rows[0];

    if (row === undefined) {
      throw new Error('Creation du carnet impossible');
    }

    return row.id;
  }

  // Modification uniquement par le proprietaire
  async update(
    id: number,
    authorId: number,
    input: JourneyPatch
  ): Promise<boolean> {
    const data: Record<string, unknown> = {};

    if (input.title !== undefined) {
      data.title = input.title;
    }

    if (input.summary !== undefined) {
      data.summary = input.summary;
    }

    if (input.visibility !== undefined) {
      data.visibility = input.visibility;
    }

    if (input.coverImage !== undefined) {
      data.cover_image = input.coverImage;
    }

    if (input.tags !== undefined) {
      data.tags = input.tags;
    }

    const rows = await new QueryBuilder(
      schema,
      'journeys'
    )
      .where('id', '=', id)
      .where('author_id', '=', authorId)
      .update(data)
      .execute(this.db);

    return rows.length > 0;
  }

  // Suppression uniquement par le proprietaire
  async remove(
    id: number,
    authorId: number
  ): Promise<boolean> {
    const rows = await new QueryBuilder(
      schema,
      'journeys'
    )
      .where('id', '=', id)
      .where('author_id', '=', authorId)
      .delete()
      .execute(this.db);

    return rows.length > 0;
  }

  // Recuperation des etapes dans le bon ordre
  async steps(
    journeyId: number
  ): Promise<StepRow[]> {
    return new QueryBuilder<StepRow>(
      schema,
      'steps'
    )
      .select(
        'id',
        'journey_id',
        'title',
        'description',
        'photo_url',
        'latitude',
        'longitude',
        'position',
        'created_at'
      )
      .where('journey_id', '=', journeyId)
      .orderBy('position', 'ASC')
      .orderBy('id', 'ASC')
      .build()
      .execute(this.db);
  }

  // Recuperation des commentaires non supprimes
  async comments(
    journeyId: number
  ): Promise<CommentRow[]> {
    return new QueryBuilder<CommentRow>(
      schema,
      'comments'
    )
      .join(
        'users',
        'comments.author_id',
        'users.id'
      )
      .select(
        'comments.id',
        'comments.author_id',
        'comments.content',
        'comments.created_at',
        'users.name'
      )
      .where('journey_id', '=', journeyId)
      .whereNull('deleted_at')
      .orderBy('created_at', 'ASC')
      .orderBy('id', 'ASC')
      .build()
      .execute(this.db);
  }
}