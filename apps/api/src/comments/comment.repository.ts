import { QueryBuilder, type QueryExecutor } from '@carnet/framework';

// les seules colonnes que le query builder a le droit d'utiliser
const schema = {
  comments: ['id', 'journey_id', 'author_id', 'content', 'created_at', 'updated_at', 'deleted_at'],
  users: ['id', 'name'],
} as const;

// un commentaire avec le nom de son auteur
export interface CommentRow {
  readonly id: number;
  readonly journey_id: number;
  readonly author_id: number;
  readonly name: string;
  readonly content: string;
  readonly created_at: Date;
}

export class CommentRepository {
  private readonly db: QueryExecutor;

  constructor(db: QueryExecutor) {
    this.db = db;
  }

  // l'auteur vient du jeton et jamais du corps de la requête
  async create(journeyId: number, authorId: number, content: string): Promise<number> {
    const rows = await new QueryBuilder<{ id: number }>(schema, 'comments')
      .insert({ journey_id: journeyId, author_id: authorId, content })
      .execute(this.db);
    const row = rows[0];
    if (row === undefined) {
      throw new Error('Le commentaire n’a pas été créé');
    }
    return row.id;
  }

  // je récupère un commentaire encore visible avec le nom de son auteur
  async findById(journeyId: number, id: number): Promise<CommentRow | undefined> {
    const rows = await this.visible(journeyId).where('comments.id', '=', id).build().execute(this.db);
    return rows[0];
  }

  // une page de commentaires du plus ancien au plus récent avec le total
  async list(journeyId: number, limit: number, offset: number): Promise<{ items: CommentRow[]; total: number }> {
    const dataQuery = this.visible(journeyId)
      .orderBy('comments.created_at', 'ASC')
      // l'id départage deux commentaires créés au même moment
      .orderBy('comments.id', 'ASC')
      .limit(limit)
      .offset(offset)
      .build();

    const countQuery = new QueryBuilder<{ total: string }>(schema, 'comments')
      .where('journey_id', '=', journeyId)
      .whereNull('deleted_at')
      .aggregate('COUNT', '*', 'total')
      .build();

    const [items, count] = await Promise.all([dataQuery.execute(this.db), countQuery.execute(this.db)]);
    return { items, total: Number(count[0]?.total ?? 0) };
  }

  // la suppression est logique : je remplis deleted_at et la ligne reste attachée au carnet
  async softDelete(id: number): Promise<void> {
    await new QueryBuilder(schema, 'comments')
      .where('id', '=', id)
      .update({ deleted_at: new Date(), updated_at: new Date() })
      .execute(this.db);
  }

  // les commentaires non supprimés d'un carnet avec le nom de l'auteur
  private visible(journeyId: number): QueryBuilder<CommentRow> {
    return new QueryBuilder<CommentRow>(schema, 'comments')
      .join('users', 'comments.author_id', 'users.id')
      .select(
        'comments.id',
        'comments.journey_id',
        'comments.author_id',
        'users.name',
        'comments.content',
        'comments.created_at',
      )
      .where('comments.journey_id', '=', journeyId)
      .whereNull('comments.deleted_at');
  }
}