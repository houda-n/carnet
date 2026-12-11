import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveInside } from '../src/files/safe-path.ts';

describe('refus d’un chemin forgé', () => {
  const root = '/srv/public';

  it('accepte un fichier dans un sous-dossier', () => {
    expect(resolveInside(root, 'css/main.css')).toBe(join(resolve(root), 'css', 'main.css'));
  });

  it('accepte un fichier qui commence par deux points sans remonter', () => {
    expect(resolveInside(root, '..fichier')).toBe(join(resolve(root), '..fichier'));
  });

  it.each([
    ['une remontée', '../secret'],
    ['une remontée cachée au milieu', 'a/../../b'],
    ['un chemin absolu', '/etc/passwd'],
    ['une demande vide', ''],
    ['une demande composée de séparateurs', '///'],
    ['la racine elle-même', '.'],
    ['un dossier frère qui commence pareil', '../public-secret'],
  ])('refuse %s', (_label, userPath) => {
    expect(resolveInside(root, userPath)).toBeNull();
  });
});