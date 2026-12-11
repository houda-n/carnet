import { isAbsolute, relative, resolve, sep } from 'node:path';

// je renvoie le chemin absolu du fichier demandé, ou null s'il sort du répertoire de stockage
export const resolveInside = (root: string, userPath: string): string | null => {
  // un chemin absolu fourni par le client est refusé, même s'il tombe dans la racine : l'intention est suspecte
  if (isAbsolute(userPath)) {
    return null;
  }

  const rootPath = resolve(root);
  const fullPath = resolve(rootPath, userPath);

  // je compare avec relative et pas avec startsWith : /srv/public-secret commence par /srv/public sans être dedans
  const fromRoot = relative(rootPath, fullPath);

  // vide : la demande désigne la racine elle-même ('', '.', 'a/..')
  if (fromRoot === '') {
    return null;
  }
  // '..' au début : la demande remonte au-dessus de la racine
  if (fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) {
    return null;
  }
  return fullPath;
};