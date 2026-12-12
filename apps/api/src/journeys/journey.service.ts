import {
  HttpError,
  escapeHtml,
} from '@carnet/framework';

import { JourneyRepository } from './journey.repository.ts';

import type {
  ApiVersion,
  JourneyRow,
  JourneyInput,
  JourneyPatch,
  JourneyFilters,
} from './journey.types.ts';

function notFound(): HttpError {
  return new HttpError(
    404,
    'NOT_FOUND',
    'Carnet introuvable'
  );
}

// Representation reduite v1
function formatV1(row: JourneyRow) {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    createdAt: row.created_at,
    stepCount: Number(row.step_count),
  };
}

// Representation detaillee v2
function formatV2(row: JourneyRow) {
  return {
    ...formatV1(row),
    author: {
      id: row.author_id,
      name: row.name,
    },
    visibility: row.visibility,
    coverImage:
  row.cover_image !== null && /^[0-9a-f-]{36}\.(png|jpg|webp|gif)$/i
    .test(row.cover_image)
    ? `/v2/journeys/${row.id}/cover`
    : null,
    tags: row.tags,
    updatedAt: row.updated_at,
    commentCount: Number(row.comment_count),
  };
}

export class JourneyService {
  private readonly repository: JourneyRepository;

  constructor(repository: JourneyRepository) {
    this.repository = repository;
  }

  async list(
    filters: JourneyFilters,
    userId: number | undefined,
    version: ApiVersion
  ) {
    const result = await this.repository.list(
      filters,
      userId
    );

    return {
      data: result.items.map(row =>
        version === 'v1'
          ? formatV1(row)
          : formatV2(row)
      ),
      pagination: {
        limit: filters.limit,
        offset: filters.offset,
        total: result.total,
      },
    };
  }

  async get(
    id: number,
    userId: number | undefined,
    version: ApiVersion
  ) {
    const row = await this.repository.findById(
      id,
      userId
    );

    if (row === undefined) {
      throw notFound();
    }

    const steps =
      await this.repository.steps(id);

    if (version === 'v1') {
      return {
        ...formatV1(row),
        author: {
          id: row.author_id,
          name: row.name,
        },
        commentCount: Number(
          row.comment_count
        ),
        steps: steps.map(step => ({
          id: step.id,
          position: step.position,
        })),
      };
    }

    const comments =
      await this.repository.comments(id);

    return {
      ...formatV2(row),

      steps: steps.map(step => ({
        id: step.id,
        title: step.title,
        description: step.description,
        // Route qui vérifie l'accès au carnet avant de servir la photo
        photoUrl: `/v2/journeys/${id}/steps/${step.id}/photo`,
        latitude: step.latitude,
        longitude: step.longitude,
        position: step.position,
        createdAt: step.created_at,
      })),

      comments: comments.map(comment => ({
        id: comment.id,
        author: {
          id: comment.author_id,
          name: comment.name,
        },
        content: escapeHtml(comment.content),
        createdAt: comment.created_at,
      })),
    };
  }

  async create(
    input: JourneyInput,
    userId: number,
    version: ApiVersion
  ) {
    const id = await this.repository.create(
      input,
      userId
    );

    return this.get(id, userId, version);
  }

  async update(
    id: number,
    userId: number,
    input: JourneyPatch,
    version: ApiVersion
  ) {
    const updated =
      await this.repository.update(
        id,
        userId,
        input
      );

    if (!updated) {
      throw notFound();
    }

    return this.get(id, userId, version);
  }

  async remove(
    id: number,
    userId: number
  ): Promise<void> {
    const deleted =
      await this.repository.remove(
        id,
        userId
      );

    if (!deleted) {
      throw notFound();
    }
  }
}