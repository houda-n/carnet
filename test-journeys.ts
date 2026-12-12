import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { Database } from './packages/framework/src/database/Database.ts';
import { createToken } from './packages/framework/src/auth/token.ts';
import { hashPassword } from './packages/framework/src/auth/password.ts';

console.log('DEMARRAGE DES TESTS CRUD...');

const BASE = 'http://127.0.0.1:3000';

function requiredEnv(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Variable manquante : ${name}`);
  }

  return value;
}

const databaseUrl = requiredEnv('DATABASE_URL');
const secret = requiredEnv('JWT_SECRET');

if (
  !['localhost', '127.0.0.1'].includes(
    new URL(databaseUrl).hostname
  )
) {
  throw new Error('Utiliser uniquement la base locale');
}

const db = new Database(databaseUrl);
const userIds: number[] = [];

interface TestUser {
  id: number;
  token: string;
}

function readObject(
  value: unknown
): Record<string, unknown> {
  assert.ok(
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  );

  return value as Record<string, unknown>;
}

function readNumber(value: unknown): number {
  assert.ok(typeof value === 'number');
  return value;
}

function readArray(value: unknown): unknown[] {
  assert.ok(Array.isArray(value));
  return value;
}

// Creation des utilisateurs de test
async function createUser(
  name: string
): Promise<TestUser> {
  const hash = await hashPassword(
    randomUUID(),
    Number(process.env.BCRYPT_COST ?? 12)
  );

  const result = await db.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [
      name,
      `${randomUUID()}@example.invalid`,
      hash,
      'user',
    ]
  );

  const id = readNumber(
    readObject(result.rows[0]).id
  );

  userIds.push(id);

  return {
    id,
    token: createToken(
      { userId: id, role: 'user' },
      secret,
      3600
    ),
  };
}

// Requete HTTP generique
async function request(
  method: string,
  path: string,
  status: number,
  token?: string,
  body?: unknown
): Promise<unknown> {
  const headers: Record<string, string> = {};

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const options: RequestInit = {
    method,
    headers,
    signal: AbortSignal.timeout(10000),
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';

    const encoded = JSON.stringify(body);

    assert.ok(typeof encoded === 'string');

    options.body = encoded;
  }

  const response = await fetch(
    BASE + path,
    options
  );

  const text = await response.text();

  assert.equal(
    response.status,
    status,
    `${method} ${path}: ${text}`
  );

  console.log(
    `OK ${method} ${path} -> ${response.status}`
  );

  const result: unknown = text
    ? JSON.parse(text)
    : undefined;

  return result;
}

// Lecture typee d'un carnet v2
async function requestJourney(
  ...args: Parameters<typeof request>
) {
  const row = readObject(
    await request(...args)
  );

  const author = readObject(row.author);

  assert.ok(
    row.visibility === 'public' ||
    row.visibility === 'private'
  );

  return {
    id: readNumber(row.id),

    author: {
      id: readNumber(author.id),
    },

    visibility: row.visibility,

    stepCount: readNumber(row.stepCount),

    commentCount: readNumber(row.commentCount),

    steps: readArray(row.steps).map(step => ({
      position: readNumber(
        readObject(step).position
      ),
    })),

    comments: readArray(row.comments),
  };
}

// Lecture typee d'une liste de carnets
async function requestList(
  ...args: Parameters<typeof request>
) {
  const result = readObject(
    await request(...args)
  );

  const pagination = readObject(
    result.pagination
  );

  return {
    data: readArray(result.data).map(item => ({
      id: readNumber(readObject(item).id),
    })),

    pagination: {
      total: readNumber(pagination.total),
    },
  };
}

// Connexion PostgreSQL
await db.open();

console.log('PostgreSQL connecte');

try {
  const user1 = await createUser('Amine Test');
  const user2 = await createUser('Utilisateur Test');

  console.log('Utilisateurs de test crees');

  // 1. Creation sans JWT
  await request(
    'POST',
    '/v1/journeys',
    401,
    undefined,
    {
      title: 'Rome',
    }
  );

  // 2. Validation des donnees
  await request(
    'POST',
    '/v1/journeys',
    422,
    user1.token,
    {
      title: '',
    }
  );

  // 3. Creation d'un carnet public
  const journey = await requestJourney(
    'POST',
    '/v2/journeys',
    201,
    user1.token,
    {
      title: 'Voyage a Rome',
      summary: 'Decouverte de Italie',
      visibility: 'public',
      tags: ['Rome', 'Italie'],
      author_id: user2.id,
      role: 'admin',
    }
  );

  const id = journey.id;

  // Verification du proprietaire
  assert.equal(journey.author.id, user1.id);

  // 4. Consultation v1 et v2
  await request(
    'GET',
    `/v1/journeys/${id}`,
    200
  );

  await request(
    'GET',
    `/v2/journeys/${id}`,
    200
  );

  // 5. Recherche plein texte
  const search = await requestList(
    'GET',
    `/v2/journeys?q=Rome&authorId=${user1.id}`,
    200
  );

  assert.ok(
    search.data.some(item => item.id === id)
  );

  // 6. Creation de deux etapes
  await db.query(
    `INSERT INTO steps
     (journey_id, title, photo_url, position)
     VALUES ($1, $2, $3, $4),
            ($1, $5, $6, $7)`,
    [
      id,
      'Fontaine de Trevi',
      '/files/trevi.jpg',
      2,
      'Colisee',
      '/files/colisee.jpg',
      1,
    ]
  );

  // 7. Creation de deux commentaires actifs
  await db.query(
    `INSERT INTO comments
     (journey_id, author_id, content)
     VALUES ($1, $2, $3),
            ($1, $4, $5)`,
    [
      id,
      user1.id,
      'Super voyage !',
      user2.id,
      'Tres belles photos !',
    ]
  );

  // 8. Creation d'un commentaire supprime
  await db.query(
    `INSERT INTO comments
     (journey_id, author_id, content, deleted_at)
     VALUES ($1, $2, $3, CURRENT_TIMESTAMP)`,
    [
      id,
      user2.id,
      'Commentaire supprime',
    ]
  );

  // 9. Verification des compteurs
  const detailed = await requestJourney(
    'GET',
    `/v2/journeys/${id}`,
    200
  );

  assert.equal(detailed.stepCount, 2);
  assert.equal(detailed.commentCount, 2);
  assert.equal(detailed.steps.length, 2);
  assert.equal(detailed.comments.length, 2);

  // Verification de l'ordre des etapes
  assert.deepEqual(
    detailed.steps.map(step => step.position),
    [1, 2]
  );

  console.log(
    'OK Compteurs et ordre des etapes'
  );

  // 10. Creation d'un deuxieme carnet
  const secondJourney = await requestJourney(
    'POST',
    '/v2/journeys',
    201,
    user1.token,
    {
      title: 'Voyage a Lyon',
      summary: 'Decouverte de Lyon',
      visibility: 'public',
    }
  );

  // 11. Tri par nombre d'etapes
  const bySteps = await requestList(
    'GET',
    `/v2/journeys?authorId=${user1.id}&sort=steps&order=desc`,
    200
  );

  assert.equal(bySteps.data[0]?.id, id);

  console.log('OK Tri par nombre etapes');

  // 12. Tri par nombre de commentaires
  const byComments = await requestList(
    'GET',
    `/v2/journeys?authorId=${user1.id}&sort=comments&order=desc`,
    200
  );

  assert.equal(byComments.data[0]?.id, id);

  console.log('OK Tri par nombre commentaires');

  // 13. Pagination
  const page = await requestList(
    'GET',
    `/v2/journeys?authorId=${user1.id}&sort=steps&order=desc&limit=1&offset=1`,
    200
  );

  assert.equal(page.data.length, 1);
  assert.equal(page.pagination.total, 2);
  assert.equal(
    page.data[0]?.id,
    secondJourney.id
  );

  console.log(
    'OK Pagination sur donnees reelles'
  );

  // 14. Modification interdite
  await request(
    'PATCH',
    `/v1/journeys/${id}`,
    404,
    user2.token,
    {
      title: 'Modification interdite',
    }
  );

  // 15. Suppression interdite
  await request(
    'DELETE',
    `/v1/journeys/${id}`,
    404,
    user2.token
  );

  // 16. Modification par le proprietaire
  const updated = await requestJourney(
    'PATCH',
    `/v2/journeys/${id}`,
    200,
    user1.token,
    {
      title: 'Voyage prive a Rome',
      visibility: 'private',
    }
  );

  assert.equal(updated.visibility, 'private');

  // 17. Carnet prive inaccessible sans JWT
  await request(
    'GET',
    `/v1/journeys/${id}`,
    404
  );

  // 18. Carnet prive inaccessible pour user2
  await request(
    'GET',
    `/v2/journeys/${id}`,
    404,
    user2.token
  );

  // 19. Carnet prive accessible au proprietaire
  await request(
    'GET',
    `/v2/journeys/${id}`,
    200,
    user1.token
  );

  // 20. Verification de la liste publique
  const publicList = await requestList(
    'GET',
    `/v2/journeys?authorId=${user1.id}`,
    200
  );

  assert.ok(
    !publicList.data.some(item => item.id === id)
  );

  assert.equal(publicList.pagination.total, 1);

  // 21. Liste du proprietaire
  const ownerList = await requestList(
    'GET',
    `/v2/journeys?authorId=${user1.id}`,
    200,
    user1.token
  );

  assert.ok(
    ownerList.data.some(item => item.id === id)
  );

  assert.equal(ownerList.pagination.total, 2);

  // 22. Suppression par le proprietaire
  await request(
    'DELETE',
    `/v1/journeys/${id}`,
    204,
    user1.token
  );

  // 23. Verification apres suppression
  await request(
    'GET',
    `/v1/journeys/${id}`,
    404,
    user1.token
  );

  console.log(
    '\nTOUS LES TESTS CRUD SONT REUSSIS'
  );

} finally {
  // Nettoyage des donnees temporaires
  try {
    await db.query(
      'DELETE FROM journeys WHERE author_id = ANY($1::int[])',
      [userIds]
    );

    await db.query(
      'DELETE FROM users WHERE id = ANY($1::int[])',
      [userIds]
    );

    console.log('Donnees de test nettoyees');

  } finally {
    await db.close();
  }
}