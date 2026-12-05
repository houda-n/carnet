import bcrypt from 'bcryptjs';

// hachage des mots de passe avec un coût explicite, lu dans le module de configuration (auth.bcryptCost)
// bcrypt tire un sel aléatoire à chaque appel : un sel par utilisateur
export const hashPassword = async (password: string, cost: number): Promise<string> => {
  return bcrypt.hash(password, cost);
};

// je ne retrouve jamais le mot de passe en clair : je re-hache la saisie et je compare au hash stocké
export const verifyPassword = async (password: string, hash: string): Promise<boolean> => {
  return bcrypt.compare(password, hash);
};