import { describe, expect, it } from 'vitest';
import { RequestState, stateKey } from '../src/http/state.ts';

interface User {
  readonly id: number;
  readonly role: string;
}

describe('RequestState', () => {
  const currentUser = stateKey<User>('user');

  it('range et relit une valeur typée', () => {
    const state = new RequestState();
    expect(state.has(currentUser)).toBe(false);
    expect(state.get(currentUser)).toBeUndefined();

    state.set(currentUser, { id: 12, role: 'admin' });
    expect(state.has(currentUser)).toBe(true);
    expect(state.get(currentUser)).toEqual({ id: 12, role: 'admin' });
    expect(state.require(currentUser).id).toBe(12);
  });

  it('distingue deux clés de même nom', () => {
    const other = stateKey<User>('user');
    const state = new RequestState();
    state.set(currentUser, { id: 1, role: 'user' });
    expect(state.has(other)).toBe(false);
  });

  it('require lève une erreur explicite si la valeur est absente', () => {
    expect(() => new RequestState().require(currentUser)).toThrowError(
      'État "user" absent : le middleware qui le remplit n\'a pas été exécuté',
    );
  });

  it('crée des clés figées', () => {
    expect(Object.isFrozen(currentUser)).toBe(true);
    expect(currentUser.name).toBe('user');
  });
});
