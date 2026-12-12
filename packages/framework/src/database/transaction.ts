import type {
  TransactionClient,
  TransactionPool,
} from './types.ts';

export async function transaction<T>(
  pool: TransactionPool,
  work: (client: TransactionClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();

  let discard = true;

  try {
    await client.query('BEGIN', []);

    discard = false;

    try {
      const result = await work(client);

      await client.query('COMMIT', []);

      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK', []);
      } catch (rollbackError) {
        discard = true;

        throw new AggregateError(
          [error, rollbackError],
          'Rollback impossible'
        );
      }

      throw error;
    }
  } finally {
    client.release(discard);
  }
}