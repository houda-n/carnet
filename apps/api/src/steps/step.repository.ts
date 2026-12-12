import { QueryBuilder, transaction, type Database, type QueryExecutor } from '@carnet/framework';
import type { StepRow } from '../journeys/journey.types.ts';
import type { StepInput } from './step.validation.ts';

const schema = {
  steps: ['id', 'journey_id', 'title', 'description', 'photo_url', 'latitude', 'longitude', 'position', 'created_at'],
} as const;

const COLUMNS = schema.steps;

/** Étapes d'un carnet, dans l'ordre. */
function ordered(db: QueryExecutor, journeyId: number): Promise<StepRow[]> {
  return new QueryBuilder<StepRow>(schema, 'steps')
    .select(...COLUMNS)
    .where('journey_id', '=', journeyId)
    .orderBy('position', 'ASC')
    .orderBy('id', 'ASC')
    .build()
    .execute(db);
}

/**
 * Ouvre la modification d'un carnet s'il appartient à l'utilisateur.
 * FOR UPDATE : deux modifications du même carnet passent l'une après l'autre.
 * Requêtes fixes, valeurs liées (le Query Builder n'a pas FOR UPDATE).
 */
async function lockOwned(db: QueryExecutor, journeyId: number, userId: number): Promise<boolean> {
  const result = await db.query('SELECT id FROM journeys WHERE id = $1 AND author_id = $2 FOR UPDATE', [
    journeyId,
    userId,
  ]);
  if (result.rows.length === 0) {
    return false;
  }
  // Positions en double tolérées pendant la transaction, vérifiées au COMMIT.
  await db.query('SET CONSTRAINTS steps_unique_position DEFERRED', []);
  return true;
}

/** Donne aux étapes les positions 1, 2, 3… en sautant `gap` ; n'écrit que celles qui changent. */
async function renumber(db: QueryExecutor, steps: readonly StepRow[], gap?: number): Promise<StepRow[]> {
  const result: StepRow[] = [];
  for (const [index, step] of steps.entries()) {
    const position = gap !== undefined && index + 1 >= gap ? index + 2 : index + 1;
    if (step.position !== position) {
      await new QueryBuilder(schema, 'steps').where('id', '=', step.id).update({ position }).execute(db);
    }
    result.push({ ...step, position });
  }
  return result;
}

/** Ramène entre 1 et `max`. */
const clamp = (position: number, max: number): number => Math.min(Math.max(position, 1), max);

export class StepRepository {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = db;
  }

  async find(journeyId: number, stepId: number): Promise<StepRow | undefined> {
    const rows = await new QueryBuilder<StepRow>(schema, 'steps')
      .select(...COLUMNS)
      .where('id', '=', stepId)
      .where('journey_id', '=', journeyId)
      .build()
      .execute(this.db);
    return rows[0];
  }

  /** Ajoute l'étape et décale les suivantes ; `undefined` si le carnet n'est pas à l'utilisateur. */
  add(journeyId: number, userId: number, input: StepInput, photo: string): Promise<StepRow | undefined> {
    return transaction(this.db, async (client) => {
      if (!(await lockOwned(client, journeyId, userId))) {
        return undefined;
      }
      const steps = await ordered(client, journeyId);
      // Sans position, ou au-delà de la fin : l'étape va à la fin.
      const position = clamp(input.position ?? steps.length + 1, steps.length + 1);
      await renumber(client, steps, position);
      const rows = await new QueryBuilder<StepRow>(schema, 'steps')
        .insert({
          journey_id: journeyId,
          title: input.title,
          description: input.description,
          photo_url: photo,
          latitude: input.latitude ?? null,
          longitude: input.longitude ?? null,
          position,
        })
        .execute(client);
      return rows[0];
    });
  }

  /** Déplace l'étape ; renvoie les étapes dans le nouvel ordre, `undefined` si carnet ou étape introuvable. */
  move(journeyId: number, stepId: number, userId: number, position: number): Promise<StepRow[] | undefined> {
    return transaction(this.db, async (client) => {
      if (!(await lockOwned(client, journeyId, userId))) {
        return undefined;
      }
      const steps = await ordered(client, journeyId);
      const step = steps.find((candidate) => candidate.id === stepId);
      if (step === undefined) {
        return undefined;
      }
      const others = steps.filter((candidate) => candidate !== step);
      const target = clamp(position, steps.length);
      return renumber(client, [...others.slice(0, target - 1), step, ...others.slice(target - 1)]);
    });
  }
}
