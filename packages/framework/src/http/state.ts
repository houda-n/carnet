/** Clé typée : `stateKey<User>('user')`. `T` n'existe qu'à la compilation. */
export interface StateKey<T> {
  readonly name: string;
  readonly type?: T;
}

export function stateKey<T>(name: string): StateKey<T> {
  return Object.freeze({ name });
}

/** État d'une requête, partagé entre middlewares et contrôleur. */
export class RequestState {
  readonly #values = new Map<StateKey<unknown>, unknown>();

  set<T>(key: StateKey<T>, value: T): void {
    this.#values.set(key, value);
  }

  has(key: StateKey<unknown>): boolean {
    return this.#values.has(key);
  }

  get<T>(key: StateKey<T>): T | undefined {
    // Sûr : seule `set` remplit la table, avec le type de la clé.
    return this.#values.get(key) as T | undefined;
  }

  /** Lève une erreur si la valeur est absente (middleware oublié). */
  require<T>(key: StateKey<T>): T {
    if (!this.#values.has(key)) {
      throw new Error(`État "${key.name}" absent : le middleware qui le remplit n'a pas été exécuté`);
    }
    return this.#values.get(key) as T;
  }
}
