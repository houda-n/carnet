import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { Database } from './packages/framework/src/database/Database.ts';
import { createToken } from './packages/framework/src/auth/token.ts';
import { hashPassword } from './packages/framework/src/auth/password.ts';

console.log('DEMARRAGE DES TESTS CRUD...');

const BASE = 'http://127.0.0.1:3000';
const databaseUrl = process.env.DATABASE_URL;
const secret = process.env.JWT_SECRET;

if (!databaseUrl || !secret) {
  throw new Error('Configuration .env manquante');
}

if (!['localhost', '127.0.0.1'].includes(
  new URL(databaseUrl).hostname
)) {
  throw new Error('Utiliser uniquement la base locale');
}

const db = new Database(databaseUrl);
const userIds = [];

async function createUser(name) {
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
      'user'
    ]
  );

  const id = result.rows[0].id;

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

async function request(method, path, status, token, body) {
  const headers = {};

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined
      ? undefined
      : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });

  const text = await response.text();

  assert.equal(
    response.status,
    status,
    `${method} ${path}: ${text}`
  );

  console.log(`OK ${method} ${path} -> ${response.status}`);

  return text ? JSON.parse(text) : undefined;
}

await db.open();

console.log('PostgreSQL connecte');

try {
  const user1 = await createUser('Amine Test');
  const user2 = await createUser('Utilisateur Test');

  console.log('Utilisateurs de test crees');

  // Creation sans JWT
  await request('POST', '/v1/journeys', 401, undefined, {
    title: 'Rome',
  });

  // Validation des donnees
  await request('POST', '/v1/journeys', 422, user1.token, {
    title: '',
  });

  // Creation d'un carnet public
  const journey = await request(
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

  assert.equal(journey.author.id, user1.id);

  // Consultation v1 et v2
  await request('GET', `/v1/journeys/${id}`, 200);
  await request('GET', `/v2/journeys/${id}`, 200);

  // Recherche
  const search = await request(
    'GET',
    `/v2/journeys?q=Rome&authorId=${user1.id}`,
    200
  );

  assert.ok(search.data.some(item => item.id === id));

  // Creation de deux etapes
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
    1
  ]
);

// Creation de deux commentaires actifs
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
    'Tres belles photos !'
  ]
);

// Creation d'un commentaire supprime
await db.query(
  `INSERT INTO comments
   (journey_id, author_id, content, deleted_at)
   VALUES ($1, $2, $3, CURRENT_TIMESTAMP)`,
  [
    id,
    user2.id,
    'Commentaire supprime'
  ]
);

// Verification des compteurs
const detailed = await request(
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

console.log('OK Compteurs et ordre des etapes');

// Creation d'un deuxieme carnet
const secondJourney = await request(
  'POST',
  '/v2/journeys',
  201,
  user1.token,
  {
    title: 'Voyage a Lyon',
    summary: 'Decouverte de Lyon',
    visibility: 'public'
  }
);

// Tri par nombre d'etapes
const bySteps = await request(
  'GET',
  `/v2/journeys?authorId=${user1.id}&sort=steps&order=desc`,
  200
);

assert.equal(bySteps.data[0].id, id);

console.log('OK Tri par nombre etapes');

// Tri par nombre de commentaires
const byComments = await request(
  'GET',
  `/v2/journeys?authorId=${user1.id}&sort=comments&order=desc`,
  200
);

assert.equal(byComments.data[0].id, id);

console.log('OK Tri par nombre commentaires');

// Pagination
const page = await request(
  'GET',
  `/v2/journeys?authorId=${user1.id}&sort=steps&order=desc&limit=1&offset=1`,
  200
);

assert.equal(page.data.length, 1);
assert.equal(page.pagination.total, 2);
assert.equal(page.data[0].id, secondJourney.id);

console.log('OK Pagination sur donnees reelles');

  // Modification interdite
  await request(
    'PATCH',
    `/v1/journeys/${id}`,
    404,
    user2.token,
    { title: 'Modification interdite' }
  );

  // Suppression interdite
  await request(
    'DELETE',
    `/v1/journeys/${id}`,
    404,
    user2.token
  );

  // Modification par le proprietaire
  const updated = await request(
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

  // Protection du carnet prive
  await request('GET', `/v1/journeys/${id}`, 404);

  await request(
    'GET',
    `/v2/journeys/${id}`,
    404,
    user2.token
  );

  await request(
    'GET',
    `/v2/journeys/${id}`,
    200,
    user1.token
  );

  // Verification de la liste publique
  const publicList = await request(
    'GET',
    '/v2/journeys',
    200
  );

  assert.ok(!publicList.data.some(item => item.id === id));

  // Liste du proprietaire
  const ownerList = await request(
    'GET',
    `/v2/journeys?authorId=${user1.id}`,
    200,
    user1.token
  );

  assert.ok(ownerList.data.some(item => item.id === id));

  // Suppression par le proprietaire
  await request(
    'DELETE',
    `/v1/journeys/${id}`,
    204,
    user1.token
  );

  // Verification apres suppression
  await request(
    'GET',
    `/v1/journeys/${id}`,
    404,
    user1.token
  );

  console.log('\nTOUS LES TESTS CRUD SONT REUSSIS');

} finally {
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