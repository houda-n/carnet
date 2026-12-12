import pg from 'pg';

import type { Pool } from 'pg';

import type {
  QueryExecutor,
  TransactionClient,
  TransactionPool,
} from './types.ts';

export class Database
  implements QueryExecutor, TransactionPool
{
  private readonly url: string;
  private pool: Pool | undefined;

  constructor(url: string) {
    this.url = url;
  }

  // Ouverture du pool PostgreSQL
  async open(): Promise<void> {
    if (this.pool !== undefined) {
      throw new Error(
        'La base de donnees est deja ouverte'
      );
    }

    const pool = new pg.Pool({
      connectionString: this.url,
      max: 10,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
    });

    pool.on('error', () => {
      console.error(
        'Erreur sur une connexion PostgreSQL inactive'
      );
    });

    this.pool = pool;

    try {
      // Vérification réelle de la connexion
      await pool.query('SELECT 1');
    } catch (error) {
      this.pool = undefined;

      await pool.end();

      throw error;
    }
  }

  // Récupération du pool actif
  private activePool(): Pool {
    if (this.pool === undefined) {
      throw new Error(
        'La base de donnees est fermee'
      );
    }

    return this.pool;
  }

  // Exécution d'une requête paramétrée
  async query(
    text: string,
    values: unknown[]
  ): Promise<{ rows: unknown[] }> {
    return this.activePool().query(text, values);
  }

  // Récupération d'une connexion pour une transaction
  async connect(): Promise<TransactionClient> {
    return this.activePool().connect();
  }

  // Fermeture propre du pool
  async close(): Promise<void> {
    const pool = this.pool;

    if (pool === undefined) {
      return;
    }

    this.pool = undefined;

    await pool.end();
  }
}