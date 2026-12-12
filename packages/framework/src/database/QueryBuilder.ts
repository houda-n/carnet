import {
  OPERATORS,
  JOIN_TYPES,
  AGGREGATES,
  SORT_DIRECTIONS,
} from './types.ts';

import type {
  DatabaseSchema,
  SqlQuery,
} from './types.ts';

type Condition = (values: unknown[]) => string;

// Vérification des identifiants SQL
function quote(name: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new Error('Identifiant SQL invalide');
  }

  return `"${name}"`;
}

// Création des paramètres SQL $1, $2...
function bind(
  values: unknown[],
  value: unknown
): string {
  values.push(value);

  return `$${values.length}`;
}

// Création d'une requête exécutable
function statement<T extends object>(
  text: string,
  values: unknown[]
): SqlQuery<T> {
  return {
    text,
    values,

    async execute(client) {
      const result = await client.query(text, values);

      return result.rows as T[];
    },
  };
}

export class QueryBuilder<
  T extends object = Record<string, unknown>
> {
  private readonly schema: DatabaseSchema;
  private readonly base: string;

  private readonly tables = new Set<string>();
  private readonly fields: string[] = [];
  private readonly aliases = new Set<string>();
  private readonly filters: Condition[] = [];
  private readonly joins: string[] = [];
  private readonly groups: string[] = [];
  private readonly orders: string[] = [];

  private take: number | undefined;
  private skip: number | undefined;

  constructor(schema: DatabaseSchema, table: string) {
    this.schema = schema;
    this.base = table;

    this.tableColumns(table);
    quote(table);

    this.tables.add(table);
  }

  // Vérification des tables autorisées
  private tableColumns(table: string): readonly string[] {
    if (!Object.hasOwn(this.schema, table)) {
      throw new Error(`Table non autorisee : ${table}`);
    }

    return this.schema[table]!;
  }

  // Vérification des colonnes autorisées
  private columnName(
    table: string,
    name: string
  ): string {
    if (!this.tableColumns(table).includes(name)) {
      throw new Error(
        `Colonne non autorisee : ${table}.${name}`
      );
    }

    return quote(name);
  }

  // Construction d'une référence table.colonne
  private column(
    ref: string,
    scope = this.tables
  ): string {
    const parts = ref.split('.');

    const table = parts.length === 1
      ? this.base
      : parts[0]!;

    const name = parts.length === 1
      ? parts[0]!
      : parts[1]!;

    if (parts.length > 2 || !scope.has(table)) {
      throw new Error(
        `Reference SQL non autorisee : ${ref}`
      );
    }

    return `${quote(table)}.${this.columnName(table, name)}`;
  }

  // SELECT
  select(...columns: string[]): this {
    this.fields.push(
      ...columns.map(column => this.column(column))
    );

    return this;
  }

  // WHERE
  where(
    column: string,
    operator: string,
    value: unknown
  ): this {
    const op = operator.toUpperCase();

    if (!OPERATORS.includes(op)) {
      throw new Error('Operateur SQL non autorise');
    }

    const field = this.column(column);

    this.filters.push(
      values => `${field} ${op} ${bind(values, value)}`
    );

    return this;
  }

  whereAny(
  conditions: readonly {
    column: string;
    value: unknown;
  }[]
): this {
  if (conditions.length === 0) {
    throw new Error('Conditions obligatoires');
  }

  const fields = conditions.map(condition => ({
    field: this.column(condition.column),
    value: condition.value,
  }));

  this.filters.push(values =>
    '(' +
    fields.map(({ field, value }) =>
      `${field} = ${bind(values, value)}`
    ).join(' OR ') +
    ')'
  );

  return this;
}

  // IS NULL / IS NOT NULL
  whereNull(column: string, not = false): this {
    const field = this.column(column);

    this.filters.push(
      () => `${field} IS ${not ? 'NOT ' : ''}NULL`
    );

    return this;
  }

  // Recherche plein texte PostgreSQL
  // Recherche plein texte PostgreSQL optimisee
search(columns: string[], term: string): this {
  if (columns.length === 0) {
    throw new Error(
      'Colonnes de recherche obligatoires'
    );
  }

  const fields = columns
    .map(column => `COALESCE(${this.column(column)}::text, '')`)
    .join(" || ' ' || ");

  this.filters.push(
    values =>
      `to_tsvector('simple', ${fields}) ` +
      `@@ plainto_tsquery('simple', ${bind(values, term)})`
  );

  return this;
}

  // Jointures SQL
  join(
  table: string,
  left: string,
  right: string,
  kind = 'INNER',
  onNull?: string
): this {
  this.tableColumns(table);

  const type = kind.toUpperCase();

  if (!JOIN_TYPES.includes(type)) {
    throw new Error('Jointure non autorisee');
  }

  if (this.tables.has(table)) {
    throw new Error('Table deja presente');
  }

  const scope = new Set([...this.tables, table]);

  const clause =
    `${type} JOIN ${quote(table)} ON ` +
    `${this.column(left, scope)} = ` +
    `${this.column(right, scope)}` +
    (
      onNull === undefined
        ? ''
        : ` AND ${this.column(onNull, scope)} IS NULL`
    );

  this.joins.push(clause);
  this.tables.add(table);

  return this;
}

  // COUNT, SUM, AVG, MIN, MAX
  aggregate(
    fn: string,
    column: string,
    alias: string,
    distinct = false
  ): this {
    const operation = fn.toUpperCase();

    if (!AGGREGATES.includes(operation)) {
      throw new Error('Agregation non autorisee');
    }

    if (
      column === '*' &&
      (operation !== 'COUNT' || distinct)
    ) {
      throw new Error('Seul COUNT(*) est autorise');
    }

    const field = column === '*'
      ? '*'
      : this.column(column);

    const name = quote(alias);

    this.fields.push(
      `${operation}(${distinct ? 'DISTINCT ' : ''}${field}) AS ${name}`
    );

    this.aliases.add(alias);

    return this;
  }

  // GROUP BY
  groupBy(...columns: string[]): this {
    this.groups.push(
      ...columns.map(column => this.column(column))
    );

    return this;
  }

  // ORDER BY
  orderBy(column: string, direction = 'ASC'): this {
    const order = direction.toUpperCase();

    if (!SORT_DIRECTIONS.includes(order)) {
      throw new Error('Direction de tri non autorisee');
    }

    const field = this.aliases.has(column)
      ? quote(column)
      : this.column(column);

    this.orders.push(`${field} ${order}`);

    return this;
  }

  // LIMIT
  limit(value: number): this {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error('Limit invalide');
    }

    this.take = value;

    return this;
  }

  // OFFSET
  offset(value: number): this {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error('Offset invalide');
    }

    this.skip = value;

    return this;
  }

  // Construction de la clause WHERE
  private whereSql(values: unknown[]): string {
    return this.filters.length === 0
      ? ''
      : ' WHERE ' +
        this.filters
          .map(filter => filter(values))
          .join(' AND ');
  }

  // Construction de la requête SELECT
  build(): SqlQuery<T> {
    const values: unknown[] = [];

    const fields = this.fields.length === 0
      ? `${quote(this.base)}.*`
      : this.fields.join(', ');

    let sql =
      `SELECT ${fields} FROM ${quote(this.base)}`;

    if (this.joins.length > 0) {
      sql += ' ' + this.joins.join(' ');
    }

    sql += this.whereSql(values);

    if (this.groups.length > 0) {
      sql += ' GROUP BY ' + this.groups.join(', ');
    }

    if (this.orders.length > 0) {
      sql += ' ORDER BY ' + this.orders.join(', ');
    }

    if (this.take !== undefined) {
      sql += ' LIMIT ' + bind(values, this.take);
    }

    if (this.skip !== undefined) {
      sql += ' OFFSET ' + bind(values, this.skip);
    }

    return statement<T>(sql, values);
  }

  // Vérification des opérations d'écriture
  private assertWrite(): void {
    if (
      this.joins.length ||
      this.fields.length ||
      this.groups.length ||
      this.orders.length ||
      this.take !== undefined ||
      this.skip !== undefined
    ) {
      throw new Error(
        'Options SELECT interdites pour une ecriture'
      );
    }
  }

  // Vérification des données à écrire
  private entries(
    data: Record<string, unknown>
  ): [string, unknown][] {
    const entries = Object.entries(data);

    if (entries.length === 0) {
      throw new Error('Donnees obligatoires');
    }

    return entries.map(([name, value]) => [
      this.columnName(this.base, name),
      value,
    ]);
  }

  // INSERT
  insert(data: Record<string, unknown>): SqlQuery<T> {
    this.assertWrite();

    if (this.filters.length !== 0) {
      throw new Error('WHERE interdit pour INSERT');
    }

    const entries = this.entries(data);
    const values: unknown[] = [];

    const columns = entries
      .map(([name]) => name)
      .join(', ');

    const parameters = entries
      .map(([, value]) => bind(values, value))
      .join(', ');

    return statement<T>(
      `INSERT INTO ${quote(this.base)} (${columns}) ` +
      `VALUES (${parameters}) RETURNING *`,
      values
    );
  }

  // UPDATE
  update(data: Record<string, unknown>): SqlQuery<T> {
    this.assertWrite();

    if (this.filters.length === 0) {
      throw new Error('WHERE obligatoire pour UPDATE');
    }

    const values: unknown[] = [];

    const assignments = this.entries(data)
      .map(
        ([name, value]) =>
          `${name} = ${bind(values, value)}`
      )
      .join(', ');

    const sql =
      `UPDATE ${quote(this.base)} SET ${assignments}` +
      this.whereSql(values) +
      ' RETURNING *';

    return statement<T>(sql, values);
  }

  // DELETE
  delete(): SqlQuery<T> {
    this.assertWrite();

    if (this.filters.length === 0) {
      throw new Error('WHERE obligatoire pour DELETE');
    }

    const values: unknown[] = [];

    const sql =
      `DELETE FROM ${quote(this.base)}` +
      this.whereSql(values) +
      ' RETURNING *';

    return statement<T>(sql, values);
  }
}