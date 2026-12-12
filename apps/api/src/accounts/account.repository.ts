import { QueryBuilder, type QueryExecutor } from '@carnet/framework';

// les seules colonnes que le query builder a le droit d'utiliser
const schema = {
  users: ['id', 'name', 'email', 'password_hash', 'role', 'avatar_url', 'created_at', 'updated_at'],
} as const;

// une ligne de la table users
export interface UserRow {
  readonly id: number;
  readonly name: string;
  readonly email: string;
  readonly password_hash: string;
  readonly role: string;
  readonly avatar_url: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export class AccountRepository {
  private readonly db: QueryExecutor;

  constructor(db: QueryExecutor) {
    this.db = db;
  }

  // je crée l'utilisateur et je récupère la ligne enregistrée
  async create(email: string, passwordHash: string, name: string): Promise<UserRow | undefined> {
    const rows = await new QueryBuilder<UserRow>(schema, 'users')
      .insert({ email, password_hash: passwordHash, name })
      .execute(this.db);
    return rows[0];
  }

  async findByEmail(email: string): Promise<UserRow | undefined> {
    const rows = await new QueryBuilder<UserRow>(schema, 'users')
      .where('email', '=', email)
      .limit(1)
      .build()
      .execute(this.db);
    return rows[0];
  }

  async findById(id: number): Promise<UserRow | undefined> {
    const rows = await new QueryBuilder<UserRow>(schema, 'users')
      .where('id', '=', id)
      .limit(1)
      .build()
      .execute(this.db);
    return rows[0];
  }

  async updateName(id: number, name: string): Promise<UserRow | undefined> {
    const rows = await new QueryBuilder<UserRow>(schema, 'users')
      .where('id', '=', id)
      .update({ name, updated_at: new Date() })
      .execute(this.db);
    return rows[0];
  }

  async updateAvatar(id: number, avatarUrl: string): Promise<UserRow | undefined> {
    const rows = await new QueryBuilder<UserRow>(schema, 'users')
      .where('id', '=', id)
      .update({ avatar_url: avatarUrl, updated_at: new Date() })
      .execute(this.db);
    return rows[0];
  }
}