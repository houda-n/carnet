import { afterEach, beforeEach } from 'vitest';
import { Route } from '../src/routing/Route.ts';

// Le registre de routes est global : il est vidé avant et après chaque test,
// pour qu'aucun test ne dépende des routes déclarées par un autre.
beforeEach(() => {
  Route.clear();
});
afterEach(() => {
  Route.clear();
});
