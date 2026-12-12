import { describe, it, expect } from 'vitest';

import {
  HttpError,
  toErrorResponse,
  string,
  integer,
  decimal,
  boolean,
  oneOf,
  array,
  object,
  optional,
  withDefault,
  validate,
  type Rule,
} from '../../src/index.ts';

function reject<T>(
  rule: Rule<T>,
  input: unknown
): void {
  expect(() => validate(rule, input))
    .toThrow(HttpError);
}

describe('Validateur maison', () => {

  describe('Chaînes de caractères', () => {

    it('accepte une chaîne', () => {
      expect(validate(string(), 'Rome')).toBe('Rome');
    });

    it('refuse un autre type', () => {
      reject(string(), 123);
    });

    it('vérifie la longueur minimale', () => {
      const rule = string({ min: 3 });

      expect(validate(rule, 'Rome')).toBe('Rome');
      reject(rule, 'R');
    });

    it('vérifie la longueur maximale', () => {
      const rule = string({ max: 4 });

      expect(validate(rule, 'Rome')).toBe('Rome');
      reject(rule, 'Paris');
    });

    it('vérifie une expression régulière', () => {
      const rule = string({ pattern: /^[A-Z]+$/ });

      expect(validate(rule, 'PARIS')).toBe('PARIS');
      reject(rule, 'paris');
    });

    it('gère les expressions régulières globales', () => {
      const rule = string({ pattern: /rome/g });

      expect(validate(rule, 'rome')).toBe('rome');
      expect(validate(rule, 'rome')).toBe('rome');
    });

  });

  describe('Nombres', () => {

    it('accepte un entier', () => {
      expect(validate(integer(), 10)).toBe(10);
    });

    it('accepte un décimal', () => {
      expect(validate(decimal(), 10.5)).toBe(10.5);
    });

    it('refuse une chaîne numérique', () => {
      reject(integer(), '10');
    });

    it('refuse un décimal pour un entier', () => {
      reject(integer(), 10.5);
    });

    it('refuse les nombres non finis', () => {
      reject(decimal(), Infinity);
      reject(decimal(), NaN);
    });

    it('vérifie la valeur minimale', () => {
      const rule = integer({ min: 1 });

      expect(validate(rule, 1)).toBe(1);
      reject(rule, 0);
    });

    it('vérifie la valeur maximale', () => {
      const rule = decimal({ max: 100 });

      expect(validate(rule, 100)).toBe(100);
      reject(rule, 101);
    });

    it('vérifie les nombres positifs', () => {
      const rule = integer({ sign: 'positive' });

      expect(validate(rule, 5)).toBe(5);
      reject(rule, 0);
      reject(rule, -5);
    });

    it('vérifie les nombres négatifs', () => {
      const rule = integer({ sign: 'negative' });

      expect(validate(rule, -5)).toBe(-5);
      reject(rule, 0);
      reject(rule, 5);
    });

  });

  describe('Booléens', () => {

    it('accepte true et false', () => {
      expect(validate(boolean(), true)).toBe(true);
      expect(validate(boolean(), false)).toBe(false);
    });

    it('refuse les autres valeurs', () => {
      reject(boolean(), 'true');
      reject(boolean(), 1);
    });

  });

  describe('Valeurs autorisées', () => {

    const rule = oneOf(['public', 'private'] as const);

    it('accepte les valeurs autorisées', () => {
      expect(validate(rule, 'public')).toBe('public');
      expect(validate(rule, 'private')).toBe('private');
    });

    it('refuse les valeurs inconnues', () => {
      reject(rule, 'admin');
    });

  });

  describe('Tableaux', () => {

    it('accepte un tableau valide', () => {
      expect(
        validate(array(string()), ['Rome', 'Paris'])
      ).toEqual(['Rome', 'Paris']);
    });

    it('accepte un tableau vide', () => {
      expect(validate(array(string()), [])).toEqual([]);
    });

    it('refuse un autre type', () => {
      reject(array(string()), 'Rome');
    });

    it('refuse un élément invalide', () => {
      reject(array(integer()), [1, '2', 3]);
    });

  });

  describe('Objets', () => {

    type Journey = {
      title: string;
      summary?: string;
      visibility: 'public' | 'private';
    };

    const schema = object<Journey>({
      title: string({ min: 1 }),
      summary: optional(string()),
      visibility: withDefault(
        oneOf(['public', 'private'] as const),
        'private'
      ),
    });

    it('accepte un objet valide', () => {
      expect(validate(schema, {
        title: 'Voyage à Rome',
        summary: 'Découverte de Rome',
        visibility: 'public',
      })).toEqual({
        title: 'Voyage à Rome',
        summary: 'Découverte de Rome',
        visibility: 'public',
      });
    });

    it('supprime les champs non autorisés', () => {
      expect(validate(schema, {
        title: 'Rome',
        role: 'admin',
        authorId: 99,
      })).toEqual({
        title: 'Rome',
        visibility: 'private',
      });
    });

    it('refuse les objets invalides', () => {
      reject(schema, null);
      reject(schema, 'Rome');
      reject(schema, []);
    });

    it('refuse un champ obligatoire absent', () => {
      reject(schema, {});
    });

    it('ignore les propriétés héritées', () => {
      const input: unknown = Object.create({
        title: 'Rome',
      });

      reject(schema, input);
    });

    it('valide les objets imbriqués', () => {
      const nested = object<{
        author: { name: string };
      }>({
        author: object<{ name: string }>({
          name: string(),
        }),
      });

      expect(validate(nested, {
        author: {
          name: 'Amine',
          role: 'admin',
        },
      })).toEqual({
        author: {
          name: 'Amine',
        },
      });

      reject(nested, {
        author: { name: 123 },
      });
    });

  });

  describe('Champs facultatifs', () => {

    it('accepte undefined', () => {
      expect(
        validate(optional(string()), undefined)
      ).toBeUndefined();
    });

    it('accepte une valeur valide', () => {
      expect(
        validate(optional(string()), 'Rome')
      ).toBe('Rome');
    });

    it('refuse une valeur invalide', () => {
      reject(optional(string()), 123);
      reject(optional(string()), null);
    });

  });

  describe('Valeurs par défaut', () => {

    it('utilise la valeur par défaut', () => {
      expect(
        validate(withDefault(integer(), 10), undefined)
      ).toBe(10);
    });

    it('conserve la valeur fournie', () => {
      expect(
        validate(withDefault(integer(), 10), 20)
      ).toBe(20);
    });

    it('conserve une valeur false', () => {
      expect(
        validate(withDefault(boolean(), true), false)
      ).toBe(false);
    });

    it('valide également la valeur par défaut', () => {
      reject(
        withDefault(integer({ min: 1 }), 0),
        undefined
      );
    });

  });

  describe('Erreurs HTTP 422', () => {

    it('renvoie les erreurs champ par champ', () => {
      const schema = object<{
        title: string;
        count: number;
      }>({
        title: string({ min: 3 }),
        count: integer(),
      });

      try {
        validate(schema, {
          title: '',
          count: 'abc',
        });
      } catch (error) {
        expect(error).toBeInstanceOf(HttpError);

        expect(toErrorResponse(error, false)).toEqual({
          status: 422,
          headers: {},
          body: {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Données invalides',
              details: {
                '$.title': 'Minimum 3 caractères',
                '$.count': 'Un nombre valide est attendu',
              },
            },
          },
        });

        return;
      }

      throw new Error('Une erreur 422 était attendue');
    });

  });

});