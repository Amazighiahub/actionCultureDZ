/**
 * ISBN : forme de comparaison commune (import de catalogue et formulaire d'un livre, lot 5 du 2026-12-14).
 * Un même livre peut être saisi avec ou sans tirets, ou avec son ancien ISBN à 10 chiffres.
 */

/** ISBN tel que saisi, sans tirets ni espaces (le X final d'un ISBN-10 est gardé) */
const isbnBrut = (t) => String(t || '').toUpperCase().replace(/[^0-9X]/g, '');

/**
 * Clé de comparaison d'un ISBN : un ISBN-10 est converti en ISBN-13 (978 + 9 chiffres + clé),
 * pour reconnaître le même livre saisi sous ses deux formes. null si invalide.
 */
function cleIsbn(t) {
  const b = isbnBrut(t);
  if (/^\d{13}$/.test(b)) return b;
  if (!/^\d{9}[\dX]$/.test(b)) return null;
  const base = `978${b.slice(0, 9)}`;
  const somme = [...base].reduce((acc, c, i) => acc + Number(c) * (i % 2 ? 3 : 1), 0);
  return base + ((10 - (somme % 10)) % 10);
}

module.exports = { isbnBrut, cleIsbn };
