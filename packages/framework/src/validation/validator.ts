import { HttpError } from '../http/errors.ts';
import { INVALID } from './types.ts';

import type {
  Rule,
  ValidationIssues,
} from './types.ts';

export function validate<T>(
  rule: Rule<T>,
  input: unknown
): T {
  const issues: ValidationIssues = {};

  const result = rule(input, '$', issues);

  if (result === INVALID) {
    throw new HttpError(
      422,
      'VALIDATION_ERROR',
      'Données invalides',
      issues
    );
  }

  return result;
}