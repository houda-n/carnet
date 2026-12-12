// je remplace chaque caractère qui a un sens en html par son entité
// un texte comme <script> devient alors du texte affiché et n'est plus exécuté par le navigateur
export const escapeHtml = (text: string): string => {
  return (
    text
      // je commence par & sinon je réchapperais le & des entités que j'ajoute juste après
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;')
  );
};