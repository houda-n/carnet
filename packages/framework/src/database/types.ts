export type DatabaseSchema = Readonly<
  Record<string, readonly string[]>
>;

export interface QueryExecutor {
  query(
    text: string,
    values: unknown[]
  ): Promise<{ rows: unknown[] }>;
}

export interface SqlQuery<T extends object> {
  text: string;
  values: unknown[];
  execute(client: QueryExecutor): Promise<T[]>;
}

export interface TransactionClient extends QueryExecutor {
  release(discard?: boolean): void;
}

export interface TransactionPool {
  connect(): Promise<TransactionClient>;
}

export const OPERATORS: readonly string[] = [
  '=',
  '!=',
  '<>',
  '>',
  '>=',
  '<',
  '<=',
  'LIKE',
  'ILIKE',
];

export const JOIN_TYPES: readonly string[] = [
  'INNER',
  'LEFT',
  'RIGHT',
  'FULL',
];

export const AGGREGATES: readonly string[] = [
  'COUNT',
  'SUM',
  'AVG',
  'MIN',
  'MAX',
];

export const SORT_DIRECTIONS: readonly string[] = [
  'ASC',
  'DESC',
];