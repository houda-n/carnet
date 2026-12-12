import { object, string } from '@carnet/framework';

// une adresse simple avec quelque chose avant et après le @ et un point dans le domaine
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ce que j'accepte pour l'inscription
export interface RegisterInput {
  readonly email: string;
  readonly password: string;
  readonly displayName: string;
}

// je ne mets jamais le rôle dans le schéma donc un client ne peut pas se donner le rôle admin
// le validateur supprime toutes les clés que je n'ai pas déclarées
export const registerSchema = object<RegisterInput>({
  email: string({ max: 255, pattern: EMAIL }),
  // bcrypt ne prend en compte que les 72 premiers octets donc je bloque au dessus
  password: string({ min: 8, max: 72 }),
  displayName: string({ min: 1, max: 50 }),
});

// ce que j'accepte pour la connexion
export interface LoginInput {
  readonly email: string;
  readonly password: string;
}

export const loginSchema = object<LoginInput>({
  email: string({ max: 255 }),
  password: string({ min: 1, max: 72 }),
});

// ce que j'accepte pour la mise à jour du profil et l'avatar passe par une autre route en multipart
export interface UpdateProfileInput {
  readonly displayName: string;
}

export const updateProfileSchema = object<UpdateProfileInput>({
  displayName: string({ min: 1, max: 50 }),
});