import bcrypt from 'bcryptjs';

// je hache le mot de passe avec le coût de la config et jamais avec une valeur en dur
// bcrypt tire un nouveau sel à chaque appel donc chaque utilisateur a son propre sel
export const hashPassword = async (password: string, cost: number): Promise<string> => {
  return bcrypt.hash(password, cost);
};

// je ne retrouve jamais le mot de passe en clair
// je re-hache ce que l'utilisateur a saisi et je compare avec le hash enregistré
export const verifyPassword = async (password: string, hash: string): Promise<boolean> => {
  return bcrypt.compare(password, hash);
};