import jwt, { type JwtPayload } from 'jsonwebtoken';

// ce que contient un jeton : au minimum l'identifiant de l'utilisateur et son rôle
export interface TokenPayload {
  readonly userId: number;
  readonly role: string;
}

// je signe le jeton avec le secret et la durée de vie du module de configuration
export const createToken = (payload: TokenPayload, secret: string, ttlSeconds: number): string => {
  return jwt.sign({ userId: payload.userId, role: payload.role }, secret, {
    algorithm: 'HS256',
    expiresIn: ttlSeconds,
  });
};

// je vérifie la signature ET l'expiration : décoder sans vérifier n'est pas une vérification
// je renvoie null si le jeton est invalide, expiré ou mal formé
export const verifyToken = (token: string, secret: string): TokenPayload | null => {
  let decoded: string | JwtPayload;
  try {
    // j'impose l'algorithme : un jeton signé autrement est refusé
    decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
  } catch {
    return null;
  }

  if (typeof decoded === 'string') {
    return null;
  }

  // le contenu vient de l'extérieur : je le traite comme inconnu et je le vérifie avant usage
  const userId: unknown = decoded['userId'];
  const role: unknown = decoded['role'];
  if (typeof userId !== 'number' || typeof role !== 'string') {
    return null;
  }
  return { userId, role };
};