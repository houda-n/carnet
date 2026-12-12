import {
  describe,
  it,
  expect,
  vi,
} from 'vitest';

import pg from 'pg';

import type { Pool } from 'pg';

import {
  Database,
  Kernel,
  QueryBuilder,
  transaction,
} from '../../src/index.ts';

import { validConfig } from '../helpers.ts';

const url =
  'postgres://user:pass@localhost:5432/test';

describe('Database', () => {
  it('ouvre le pool PostgreSQL', async () => {
    const query = vi.spyOn(
      pg.Pool.prototype,
      'query'
    );

    const db = new Database(url);

    try {
      await db.open();

      expect(query).toHaveBeenCalledWith(
        'SELECT 1'
      );
    } finally {
      await db.close();
    }
  });

  it('refuse une seconde ouverture', async () => {
    const db = new Database(url);

    try {
      await db.open();

      await expect(db.open()).rejects.toThrow(
        'La base de donnees est deja ouverte'
      );
    } finally {
      await db.close();
    }
  });

  it('execute une requete parametree', async () => {
    const query = vi.spyOn(
      pg.Pool.prototype,
      'query'
    );

    const db = new Database(url);

    try {
      await db.open();

      const result = await db.query(
        'SELECT $1',
        [42]
      );

      expect(result).toEqual({
        rows: [],
      });

      expect(query).toHaveBeenCalledWith(
        'SELECT $1',
        [42]
      );
    } finally {
      await db.close();
    }
  });

  it('refuse les requetes lorsque la base est fermee', async () => {
    const db = new Database(url);

    await expect(
      db.query('SELECT 1', [])
    ).rejects.toThrow(
      'La base de donnees est fermee'
    );

    await expect(
      db.connect()
    ).rejects.toThrow(
      'La base de donnees est fermee'
    );
  });

  it('ferme le pool proprement', async () => {
    const end = vi.spyOn(
      pg.Pool.prototype,
      'end'
    );

    const db = new Database(url);

    await db.open();
    await db.close();

    expect(end).toHaveBeenCalledTimes(1);

    // Un deuxième arrêt ne fait rien
    await db.close();

    expect(end).toHaveBeenCalledTimes(1);

    await expect(
      db.query('SELECT 1', [])
    ).rejects.toThrow(
      'La base de donnees est fermee'
    );
  });

  it('autorise la reouverture apres fermeture', async () => {
    const db = new Database(url);

    await db.open();
    await db.close();

    try {
      await db.open();

      expect(
        await db.query('SELECT 1', [])
      ).toEqual({
        rows: [],
      });
    } finally {
      await db.close();
    }
  });

  it('nettoie le pool si la connexion echoue', async () => {
    vi.spyOn(
      pg.Pool.prototype,
      'query'
    ).mockImplementationOnce(() => {
      throw new Error(
        'PostgreSQL indisponible'
      );
    });

    const end = vi.spyOn(
      pg.Pool.prototype,
      'end'
    );

    const db = new Database(url);

    await expect(db.open()).rejects.toThrow(
      'PostgreSQL indisponible'
    );

    expect(end).toHaveBeenCalledTimes(1);

    await expect(
      db.query('SELECT 1', [])
    ).rejects.toThrow(
      'La base de donnees est fermee'
    );

    // Possibilité de réessayer après une erreur
    await db.open();
    await db.close();
  });

  it('gere les erreurs des connexions inactives', async () => {
    const query = vi.spyOn(
      pg.Pool.prototype,
      'query'
    );

    const log = vi.spyOn(
      console,
      'error'
    ).mockImplementation(() => undefined);

    const db = new Database(url);

    try {
      await db.open();

      const pool =
        query.mock.contexts[0] as Pool;

      pool.emit(
        'error',
        new Error('Connexion perdue')
      );

      expect(log).toHaveBeenCalledWith(
        'Erreur sur une connexion PostgreSQL inactive'
      );
    } finally {
      await db.close();
    }
  });

  it('recupere une connexion du pool', async () => {
    const db = new Database(url);

    try {
      await db.open();

      const client = await db.connect();

      expect(
        await client.query('SELECT 1', [])
      ).toEqual({
        rows: [],
      });

      client.release();
    } finally {
      await db.close();
    }
  });

  it('fonctionne avec le Query Builder', async () => {
    const db = new Database(url);

    try {
      await db.open();

      const schema = {
        journeys: ['id', 'title'],
      } as const;

      const rows = await new QueryBuilder<{
        id: number;
        title: string;
      }>(schema, 'journeys')
        .select('id', 'title')
        .where('id', '=', 1)
        .build()
        .execute(db);

      expect(rows).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it('fonctionne avec les transactions', async () => {
    const db = new Database(url);

    try {
      await db.open();

      const result = await transaction(
        db,
        async client => {
          await client.query(
            'SELECT $1',
            [42]
          );

          return 42;
        }
      );

      expect(result).toBe(42);
    } finally {
      await db.close();
    }
  });
});

describe('Kernel et PostgreSQL', () => {
  it('ouvre et ferme la base avec le serveur', async () => {
    const kernel = new Kernel(validConfig());

    try {
      await kernel.start();

      expect(
        await kernel.database.query(
          'SELECT 1',
          []
        )
      ).toEqual({
        rows: [],
      });
    } finally {
      await kernel.stop();
    }

    await expect(
      kernel.database.query(
        'SELECT 1',
        []
      )
    ).rejects.toThrow(
      'La base de donnees est fermee'
    );
  });

  it('refuse de demarrer sans PostgreSQL', async () => {
    vi.spyOn(
      pg.Pool.prototype,
      'query'
    ).mockImplementationOnce(() => {
      throw new Error(
        'PostgreSQL indisponible'
      );
    });

    const kernel = new Kernel(validConfig());

    try {
      await expect(
        kernel.start()
      ).rejects.toThrow(
        'PostgreSQL indisponible'
      );
    } finally {
      await kernel.stop();
    }
  });
});