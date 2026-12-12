import { INVALID } from './types.ts';

import type {
  Rule,
  ValidationIssues,
  ObjectSchema,
  StringOptions,
  NumberOptions,
} from './types.ts';

function fail(
  path: string,
  message: string,
  issues: ValidationIssues
): typeof INVALID {
  issues[path] = message;
  return INVALID;
}

// Validation des chaînes
export function string(
  options: StringOptions = {}
): Rule<string> {
  return (value, path, issues) => {
    if (typeof value !== 'string') {
      return fail(path, 'Une chaîne est attendue', issues);
    }

    if (options.min !== undefined && value.length < options.min) {
      return fail(path, `Minimum ${options.min} caractères`, issues);
    }

    if (options.max !== undefined && value.length > options.max) {
      return fail(path, `Maximum ${options.max} caractères`, issues);
    }

    if (
      options.pattern !== undefined &&
      !new RegExp(options.pattern).test(value)
    ) {
      return fail(path, 'Format invalide', issues);
    }

    return value;
  };
}

// Validation commune des nombres
function numberRule(
  integerOnly: boolean,
  options: NumberOptions
): Rule<number> {
  return (value, path, issues) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return fail(path, 'Un nombre valide est attendu', issues);
    }

    if (integerOnly && !Number.isInteger(value)) {
      return fail(path, 'Un entier est attendu', issues);
    }

    if (options.min !== undefined && value < options.min) {
      return fail(path, `Minimum ${options.min}`, issues);
    }

    if (options.max !== undefined && value > options.max) {
      return fail(path, `Maximum ${options.max}`, issues);
    }

    if (options.sign === 'positive' && value <= 0) {
      return fail(path, 'Un nombre positif est attendu', issues);
    }

    if (options.sign === 'negative' && value >= 0) {
      return fail(path, 'Un nombre négatif est attendu', issues);
    }

    return value;
  };
}

// Validation des entiers
export function integer(
  options: NumberOptions = {}
): Rule<number> {
  return numberRule(true, options);
}

// Validation des décimaux
export function decimal(
  options: NumberOptions = {}
): Rule<number> {
  return numberRule(false, options);
}

// Validation des booléens
export function boolean(): Rule<boolean> {
  return (value, path, issues) => {
    if (typeof value !== 'boolean') {
      return fail(path, 'Un booléen est attendu', issues);
    }

    return value;
  };
}

// Liste de valeurs autorisées
export function oneOf<T extends string | number | boolean>(
  values: readonly T[]
): Rule<T> {
  return (value, path, issues) => {
    for (const allowed of values) {
      if (value === allowed) {
        return allowed;
      }
    }

    return fail(path, 'Valeur non autorisée', issues);
  };
}

// Validation des tableaux
export function array<T>(
  rule: Rule<T>
): Rule<T[]> {
  return (value, path, issues) => {
    if (!Array.isArray(value)) {
      return fail(path, 'Un tableau est attendu', issues);
    }

    const result: T[] = [];
    let valid = true;

    for (const [index, item] of value.entries()) {
      const parsed = rule(
        item,
        `${path}[${index}]`,
        issues
      );

      if (parsed === INVALID) {
        valid = false;
      } else {
        result.push(parsed);
      }
    }

    return valid ? result : INVALID;
  };
}

// Validation des objets et suppression des clés inconnues
export function object<T extends object>(
  schema: ObjectSchema<T>
): Rule<T> {
  return (value, path, issues) => {
    if (
      value === null ||
      typeof value !== 'object' ||
      Array.isArray(value)
    ) {
      return fail(path, 'Un objet est attendu', issues);
    }

    const entries: [string, unknown][] = [];
    let valid = true;

    for (const key of Object.keys(schema) as (keyof T & string)[]) {
      const raw: unknown = Object.hasOwn(value, key)
        ? Reflect.get(value, key)
        : undefined;

      const parsed = schema[key](
        raw,
        `${path}.${key}`,
        issues
      );

      if (parsed === INVALID) {
        valid = false;
      } else if (parsed !== undefined) {
        entries.push([key, parsed]);
      }
    }

    return valid
      ? Object.fromEntries(entries) as T
      : INVALID;
  };
}

// Champs facultatifs
export function optional<T>(
  rule: Rule<T>
): Rule<T | undefined> {
  return (value, path, issues) => {
    if (value === undefined) {
      return undefined;
    }

    return rule(value, path, issues);
  };
}

// Valeurs par défaut
export function withDefault<T>(
  rule: Rule<T>,
  defaultValue: T
): Rule<T> {
  return (value, path, issues) => {
    return rule(
      value === undefined ? defaultValue : value,
      path,
      issues
    );
  };
}