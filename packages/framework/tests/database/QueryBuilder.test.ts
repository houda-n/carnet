import { describe, it } from 'vitest';
import assert from 'node:assert/strict';

import {
  QueryBuilder,
  transaction,
  type QueryExecutor,
  type SqlQuery,
  type TransactionPool,
} from '../../src/index.ts';

const schema = {
  journeys: [
    'id',
    'title',
    'summary',
    'visibility',
    'author_id',
    'created_at',
  ],
  users: ['id', 'name'],
  steps: ['id', 'journey_id', 'position'],
  comments: ['id', 'journey_id', 'deleted_at'],
} as const;

type Journey = {
  id: number;
  title: string;
};

const qb = () =>
  new QueryBuilder<Journey>(schema, 'journeys');

function check(
  query: SqlQuery<object>,
  text: string,
  values: unknown[] = []
) {
  assert.equal(query.text, text);
  assert.deepEqual(query.values, values);
}

describe('Query Builder', () => {

  it('selection simple et qualifiee', () => {
    check(
      qb().build(),
      'SELECT "journeys".* FROM "journeys"'
    );

    check(
      qb().select('id', 'journeys.title').build(),
      'SELECT "journeys"."id", "journeys"."title" FROM "journeys"'
    );
  });

  it('filtres, tri et pagination parametree', () => {
    const query = qb()
      .select('id')
      .where('visibility', '=', 'public')
      .where('title', 'ilike', '%Rome%')
      .orderBy('created_at', 'desc')
      .limit(10)
      .offset(0)
      .build();

    check(
      query,
      'SELECT "journeys"."id" FROM "journeys" WHERE ' +
      '"journeys"."visibility" = $1 AND "journeys"."title" ILIKE $2 ' +
      'ORDER BY "journeys"."created_at" DESC LIMIT $3 OFFSET $4',
      ['public', '%Rome%', 10, 0]
    );

    assert.equal(
      qb().orderBy('id').build().text,
      'SELECT "journeys".* FROM "journeys" ORDER BY "journeys"."id" ASC'
    );
  });

  it('jointures, groupement, agregations et tri sur alias', () => {
    const query = qb()
      .join('users', 'journeys.author_id', 'users.id')
      .join('steps', 'journeys.id', 'steps.journey_id', 'left')
      .select('journeys.id', 'users.name')
      .aggregate('COUNT', 'steps.id', 'step_count', true)
      .groupBy('journeys.id', 'users.name')
      .orderBy('step_count', 'DESC')
      .build();

    check(
      query,
      'SELECT "journeys"."id", "users"."name", ' +
      'COUNT(DISTINCT "steps"."id") AS "step_count" FROM "journeys" ' +
      'INNER JOIN "users" ON "journeys"."author_id" = "users"."id" ' +
      'LEFT JOIN "steps" ON "journeys"."id" = "steps"."journey_id" ' +
      'GROUP BY "journeys"."id", "users"."name" ORDER BY "step_count" DESC'
    );

    for (const kind of ['RIGHT', 'FULL']) {
      assert.match(
        qb()
          .join('users', 'author_id', 'users.id', kind)
          .build().text,
        new RegExp(`${kind} JOIN`)
      );
    }
  });

  it('COUNT(*) et autres agregations', () => {
    check(
      qb().aggregate('count', '*', 'total').build(),
      'SELECT COUNT(*) AS "total" FROM "journeys"'
    );

    check(
      qb().aggregate('MAX', 'id', 'last_id').build(),
      'SELECT MAX("journeys"."id") AS "last_id" FROM "journeys"'
    );

    assert.throws(
      () => qb().aggregate('SUM', '*', 'total')
    );

    assert.throws(
      () => qb().aggregate('COUNT', '*', 'total', true)
    );
  });

  it('NULL et recherche plein texte', () => {
    check(
      new QueryBuilder(schema, 'comments')
        .whereNull('deleted_at')
        .build(),
      'SELECT "comments".* FROM "comments" WHERE "comments"."deleted_at" IS NULL'
    );

    check(
      new QueryBuilder(schema, 'comments')
        .whereNull('deleted_at', true)
        .build(),
      'SELECT "comments".* FROM "comments" WHERE "comments"."deleted_at" IS NOT NULL'
    );

    check(
        qb().search(['title', 'summary'], 'Rome').build(),
        'SELECT "journeys".* FROM "journeys" WHERE ' +
        `to_tsvector('simple', COALESCE("journeys"."title"::text, '') || ' ' || COALESCE("journeys"."summary"::text, '')) ` +
        `@@ plainto_tsquery('simple', $1)`,
        ['Rome']
    );

    assert.throws(
      () => qb().search([], 'Rome')
    );
  });

  it('INSERT, UPDATE, DELETE et numerotation des parametres', () => {
    check(
      qb().insert({
        title: 'Rome',
        author_id: 7,
      }),
      'INSERT INTO "journeys" ("title", "author_id") VALUES ($1, $2) RETURNING *',
      ['Rome', 7]
    );

    check(
      qb()
        .where('id', '=', 1)
        .where('author_id', '=', 7)
        .update({
          title: 'Paris',
          summary: 'Voyage',
        }),
      'UPDATE "journeys" SET "title" = $1, "summary" = $2 WHERE ' +
      '"journeys"."id" = $3 AND "journeys"."author_id" = $4 RETURNING *',
      ['Paris', 'Voyage', 1, 7]
    );

    check(
      qb().where('id', '=', 1).delete(),
      'DELETE FROM "journeys" WHERE "journeys"."id" = $1 RETURNING *',
      [1]
    );
  });

  it('refuse les ecritures dangereuses et vides', () => {
    assert.throws(
      () => qb().update({ title: 'Rome' })
    );

    assert.throws(
      () => qb().delete()
    );

    assert.throws(
      () => qb().insert({})
    );

    assert.throws(
      () => qb().where('id', '=', 1).update({})
    );

    assert.throws(
      () => qb()
        .where('id', '=', 1)
        .insert({ title: 'Rome' })
    );

    const builders = [
      qb().join('users', 'author_id', 'users.id'),
      qb().select('id'),
      qb().groupBy('id'),
      qb().orderBy('id'),
      qb().limit(10),
      qb().offset(10),
    ];

    for (const builder of builders) {
      assert.throws(
        () => builder.insert({ title: 'Rome' })
      );
    }
  });

  it('lie les valeurs malveillantes sans les inserer dans SQL', () => {
    const attack = "' OR 1=1; DROP TABLE users; --";

    check(
      qb().where('title', '=', attack).build(),
      'SELECT "journeys".* FROM "journeys" WHERE "journeys"."title" = $1',
      [attack]
    );

    check(
      qb().insert({ title: attack }),
      'INSERT INTO "journeys" ("title") VALUES ($1) RETURNING *',
      [attack]
    );
  });

  it('refuse les identifiants, operations et tris injectes', () => {
    assert.throws(
      () => new QueryBuilder(schema, 'users; DROP TABLE users')
    );

    assert.throws(
      () => new QueryBuilder(schema, 'toString')
    );

    assert.throws(
      () => new QueryBuilder(
        { 'bad;table': ['id'] },
        'bad;table'
      )
    );

    assert.throws(
      () => new QueryBuilder(
        { journeys: ['bad;column'] },
        'journeys'
      ).select('bad;column')
    );

    assert.throws(
      () => qb().select('password_hash')
    );

    assert.throws(
      () => qb().select('users.id')
    );

    assert.throws(
      () => qb().select('journeys.id.x')
    );

    assert.throws(
      () => qb().orderBy('id; DROP TABLE users')
    );

    assert.throws(
      () => qb().orderBy('id', 'DESC; DROP TABLE users')
    );

    assert.throws(
      () => qb().where('id', '= 1 OR', 1)
    );

    assert.throws(
      () => qb().join(
        'users',
        'author_id',
        'users.id',
        'CROSS; --'
      )
    );

    assert.throws(
      () => qb().join('journeys', 'id', 'id')
    );

    assert.throws(
      () => qb().aggregate('COUNT; --', 'id', 'total')
    );

    assert.throws(
      () => qb().aggregate('COUNT', 'id', 'total; --')
    );

    assert.throws(
      () => qb().insert({ role: 'admin' })
    );
  });

  it('refuse les limites et offsets invalides', () => {
    for (const value of [-1, 1.5, NaN, Infinity]) {
      assert.throws(() => qb().limit(value));
      assert.throws(() => qb().offset(value));
    }

    check(
      qb().offset(0).build(),
      'SELECT "journeys".* FROM "journeys" OFFSET $1',
      [0]
    );

    check(
      qb().limit(0).build(),
      'SELECT "journeys".* FROM "journeys" LIMIT $1',
      [0]
    );
  });

  it('execute une requete et retourne des lignes typees', async () => {
    const client: QueryExecutor = {
      async query(text, values) {
        assert.equal(
          text,
          'SELECT "journeys".* FROM "journeys" WHERE "journeys"."id" = $1'
        );

        assert.deepEqual(values, [1]);

        return {
          rows: [
            {
              id: 1,
              title: 'Rome',
            },
          ],
        };
      },
    };

    const rows: Journey[] = await qb()
      .where('id', '=', 1)
      .build()
      .execute(client);

    assert.deepEqual(rows, [
      {
        id: 1,
        title: 'Rome',
      },
    ]);
  });

});

// Simulation d'un pool PostgreSQL
function fakePool(fail: string[] = []) {
  const calls: string[] = [];

  const pool: TransactionPool = {
    async connect() {
      return {
        async query(text) {
          calls.push(text);

          if (fail.includes(text)) {
            throw new Error(text);
          }

          return { rows: [] };
        },

        release(discard) {
          calls.push(`RELEASE:${discard}`);
        },
      };
    },
  };

  return { pool, calls };
}

describe('Transactions', () => {

  it('BEGIN, requete, COMMIT et liberation', async () => {
    const { pool, calls } = fakePool();

    const result = await transaction(
      pool,
      async client => {
        await qb()
          .insert({ title: 'Rome' })
          .execute(client);

        return 42;
      }
    );

    assert.equal(result, 42);

    assert.deepEqual(calls, [
      'BEGIN',
      'INSERT INTO "journeys" ("title") VALUES ($1) RETURNING *',
      'COMMIT',
      'RELEASE:false',
    ]);
  });

  it('ROLLBACK sur erreur du traitement', async () => {
    const { pool, calls } = fakePool();

    await assert.rejects(
      transaction(pool, async () => {
        throw new Error('test');
      }),
      /test/
    );

    assert.deepEqual(calls, [
      'BEGIN',
      'ROLLBACK',
      'RELEASE:false',
    ]);
  });

  it('ROLLBACK si COMMIT echoue', async () => {
    const { pool, calls } = fakePool(['COMMIT']);

    await assert.rejects(
      transaction(pool, async () => 1),
      /COMMIT/
    );

    assert.deepEqual(calls, [
      'BEGIN',
      'COMMIT',
      'ROLLBACK',
      'RELEASE:false',
    ]);
  });

  it('libere une connexion invalide si BEGIN echoue', async () => {
    const { pool, calls } = fakePool(['BEGIN']);

    await assert.rejects(
      transaction(pool, async () => 1),
      /BEGIN/
    );

    assert.deepEqual(calls, [
      'BEGIN',
      'RELEASE:true',
    ]);
  });

  it('ecarte la connexion si ROLLBACK echoue', async () => {
    const { pool, calls } = fakePool(['ROLLBACK']);

    await assert.rejects(
      transaction(pool, async () => {
        throw new Error('test');
      }),
      AggregateError
    );

    assert.deepEqual(calls, [
      'BEGIN',
      'ROLLBACK',
      'RELEASE:true',
    ]);
  });

});

describe('Conditions et jointures supplementaires', () => {
  it('combine plusieurs conditions avec OR', () => {
    check(
      qb()
        .whereAny([
          {
            column: 'visibility',
            value: 'public',
          },
          {
            column: 'author_id',
            value: 7,
          },
        ])
        .build(),
      'SELECT "journeys".* FROM "journeys" WHERE ' +
      '("journeys"."visibility" = $1 OR "journeys"."author_id" = $2)',
      ['public', 7]
    );
  });

  it('refuse une liste vide de conditions', () => {
    assert.throws(() => qb().whereAny([]));
  });

  it('refuse une colonne non autorisee', () => {
    assert.throws(() =>
      qb().whereAny([
        {
          column: 'id; DROP TABLE users',
          value: 1,
        },
      ])
    );
  });

  it('filtre les commentaires supprimes dans la jointure', () => {
    check(
      qb()
        .join(
          'comments',
          'journeys.id',
          'comments.journey_id',
          'LEFT',
          'comments.deleted_at'
        )
        .build(),
      'SELECT "journeys".* FROM "journeys" ' +
      'LEFT JOIN "comments" ON "journeys"."id" = "comments"."journey_id" ' +
      'AND "comments"."deleted_at" IS NULL'
    );
  });

  it('refuse une colonne de jointure invalide', () => {
    assert.throws(() =>
      qb().join(
        'comments',
        'journeys.id',
        'comments.journey_id',
        'LEFT',
        'comments.invalid'
      )
    );
  });
});