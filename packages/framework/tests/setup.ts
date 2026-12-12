import { afterEach, beforeEach, vi } from 'vitest';
import { Route } from '../src/routing/Route.ts';

// Le registre de routes est global : il est vidé avant et après chaque test,
// pour qu'aucun test ne dépende des routes déclarées par un autre.
beforeEach(() => {
  Route.clear();
});
afterEach(() => {
  Route.clear();
});

vi.mock('pg', async () => {
  const { EventEmitter } = await import(
    'node:events'
  );

  class Pool extends EventEmitter {
    async query() {
      return {
        rows: [],
      };
    }

    async connect() {
      return {
        query: this.query.bind(this),
        release: vi.fn(),
      };
    }

    async end(): Promise<void> {}
  }

  return {
    default: { Pool },
    Pool,
  };
});
