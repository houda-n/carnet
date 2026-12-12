export const INVALID = Symbol('INVALID');

export type ValidationIssues = Record<string, string>;

export type Rule<T> = (
  value: unknown,
  path: string,
  issues: ValidationIssues
) => T | typeof INVALID;

export type ObjectSchema<T extends object> = {
  [K in keyof T]-?: Rule<T[K]>;
};

export interface StringOptions {
  min?: number;
  max?: number;
  pattern?: RegExp;
}

export interface NumberOptions {
  min?: number;
  max?: number;
  sign?: 'positive' | 'negative';
}