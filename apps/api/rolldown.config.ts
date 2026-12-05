import { defineConfig } from 'rolldown';

// Un seul fichier exécutable dans dist/ (séance 6) : le framework et les dépendances y sont intégrés,
// l'image de production n'a donc besoin ni des sources TypeScript ni de node_modules.
export default defineConfig({
  input: 'src/main.ts',
  platform: 'node',
  // Module natif optionnel de `pg`, jamais installé.
  external: ['pg-native'],
  output: {
    file: 'dist/main.js',
    format: 'esm',
    sourcemap: true,
  },
  tsconfig: true,
});
