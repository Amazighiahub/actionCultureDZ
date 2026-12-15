/**
 * LivreSubService - Logique spécifique au sous-type Livre
 */

const BaseSubtypeService = require('./baseSubtypeService');
const LivreDTO = require('../../../dto/oeuvre/subtypes/livreDTO');
const AppError = require('../../../utils/appError');
const { Op } = require('sequelize');
const { cleIsbn } = require('../../../utils/isbn');
const { estPublic } = require('../../../constants/statuts');
const { texteLisible } = require('../../../helpers/i18n');

/**
 * ISBN saisi → valeur enregistrée : espaces retirés, « x » final en majuscule, vide → null.
 * ISBN-10 (9 chiffres + chiffre ou X) ou ISBN-13, tirets permis. Avant : la valeur brute partait en
 * base et « 978 2 07 036024 5 », « 2-07-036024-X » ou un champ vidé donnaient une erreur 500.
 * @returns {string|null|undefined} undefined si le champ est absent (ne rien changer)
 */
function normaliserIsbn(valeur) {
  if (valeur === undefined) return undefined;
  const isbn = String(valeur ?? '').replace(/\s+/g, '').toUpperCase();
  if (!isbn) return null;
  const chiffres = isbn.replace(/-/g, '');
  if (!/^(\d{9}[\dX]|\d{13})$/.test(chiffres) || !/^[0-9-]+X?$/.test(isbn)) {
    throw AppError.badRequest('ISBN invalide : 10 ou 13 chiffres (le dernier d’un ISBN-10 peut être X)');
  }
  return isbn;
}

/** Nombre de pages : vide ou illisible → null */
const lirePages = (v) => BaseSubtypeService.nombre(v, true);

const EXTRAIT_MAX = 20000;
/**
 * Extrait saisi → valeur enregistrée : texte seul (affiché tel quel, jamais comme du HTML),
 * espaces de début et de fin retirés, vide → null.
 * @returns {string|null|undefined} undefined si le champ est absent (ne rien changer)
 */
function normaliserExtrait(valeur) {
  if (valeur === undefined) return undefined;
  if (valeur === null) return null;
  if (typeof valeur !== 'string') throw AppError.badRequest('Extrait invalide');
  const texte = valeur.replace(/\r\n?/g, '\n').trim();
  if (!texte) return null;
  if (texte.length > EXTRAIT_MAX) throw AppError.badRequest(`Extrait trop long : ${EXTRAIT_MAX} caractères au plus`);
  return texte;
}

class LivreSubService extends BaseSubtypeService {
  constructor(models) {
    super('Livre', models, LivreDTO);
  }

  _buildCreateData(oeuvreId, ds) {
    return {
      id_oeuvre: oeuvreId,
      isbn: normaliserIsbn(ds.isbn) ?? null,
      nb_pages: ds.nb_pages != null ? lirePages(ds.nb_pages) : null,
      id_genre: ds.id_genre || null,
      extrait: normaliserExtrait(ds.extrait) ?? null
    };
  }

  _buildUpdateData(ds) {
    const data = {};
    if (ds.isbn !== undefined) data.isbn = normaliserIsbn(ds.isbn);
    if (ds.nb_pages !== undefined) data.nb_pages = lirePages(ds.nb_pages);
    if (ds.id_genre !== undefined) data.id_genre = ds.id_genre;
    if (ds.extrait !== undefined) data.extrait = normaliserExtrait(ds.extrait);
    return data;
  }

  /**
   * Lot 5 (2026-12-14) : un ISBN désigne une seule édition ; un livre déjà présent n'est pas saisi une
   * seconde fois. Comparaison sous la forme commune (tirets, ISBN-10 ou 13 : utils/isbn.cleIsbn), pas par un
   * index unique de la base, qui ne verrait pas « 978-2-07-… » = « 207… » et répondrait par une erreur 500.
   * Une modification qui garde le même ISBN n'est jamais bloquée (doublons anciens éventuels).
   */
  async _verifierAvantEcriture(oeuvreId, data, existant, transaction) {
    const cle = cleIsbn(data.isbn);
    if (!cle || (existant && cleIsbn(existant.isbn) === cle)) return;
    const autres = await this.model.findAll({
      where: { isbn: { [Op.ne]: null }, id_oeuvre: { [Op.ne]: oeuvreId } },
      attributes: ['id_oeuvre', 'isbn'], raw: true, transaction
    });
    const doublon = autres.find((l) => cleIsbn(l.isbn) === cle);
    if (!doublon) return;
    // Titre donné seulement si le livre est public (un brouillon d'un autre compte reste privé)
    const oeuvre = await this.models.Oeuvre?.findByPk(doublon.id_oeuvre, { attributes: ['titre', 'statut'], transaction });
    const titre = oeuvre && estPublic('oeuvre', oeuvre.statut) ? texteLisible(oeuvre.titre).trim() : '';
    throw AppError.conflict(
      titre ? `Ce livre est déjà sur Tala DZ : « ${titre} » (même ISBN).` : 'Un livre avec cet ISBN est déjà enregistré sur Tala DZ.',
      'ISBN_EXISTANT'
    );
  }
}

module.exports = LivreSubService;
module.exports.normaliserIsbn = normaliserIsbn;
module.exports.normaliserExtrait = normaliserExtrait;
