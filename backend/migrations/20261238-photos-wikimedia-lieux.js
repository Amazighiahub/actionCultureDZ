// Attention : la descente retire les photos ajoutées par cette migration (et seulement elles).
'use strict';

/**
 * Photos libres de Wikimedia Commons pour des lieux du patrimoine qui n'en avaient pas (2026-11-30).
 * Chaque photo a été choisie une à une par la responsable sur une page de vérification ; la liste
 * (lieu, adresse Commons, auteur, licence) est dans data/photos-wikimedia-2026-11-30.json.
 *
 * - Copie dans Cloudinary (le site n'affiche que ses propres images : CSP img-src), sous
 *   eventculture/lieux/wikimedia/lieu-<id>, puis une ligne lieu_medias (type image) avec l'auteur
 *   (« … / Wikimedia Commons ») et la licence (cc_by, cc_by_sa, domaine_public), affichés sous la photo.
 * - Rejouable : un lieu qui a déjà sa photo Wikimedia est passé ; un lieu supprimé entre-temps aussi.
 * - Une photo qui ne se copie pas (réseau, Cloudinary) est passée sans bloquer la mise en ligne : la
 *   migration suivante (ou un nouveau passage) pourra la reprendre.
 * Aucune donnée existante n'est modifiée : seulement des lignes ajoutées.
 */
const DONNEES = require('../data/photos-wikimedia-2026-11-30.json');

const DOSSIER = 'eventculture/lieux/wikimedia';
const MARQUE = '/lieux/wikimedia/lieu-';

async function colonnes(queryInterface) {
  const [lignes] = await queryInterface.sequelize.query(`SELECT COLUMN_NAME FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lieu_medias'`);
  return new Set(lignes.map((l) => l.COLUMN_NAME));
}

module.exports = {
  async up(queryInterface) {
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      console.warn('[photos-wikimedia] Cloudinary non configuré : aucune photo copiée (base de test ou locale)');
      return;
    }
    const cloudinary = require('cloudinary').v2;
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      secure: true,
    });

    const cols = await colonnes(queryInterface);
    const creeLe = cols.has('createdAt') ? 'createdAt' : cols.has('created_at') ? 'created_at' : null;
    const modifieLe = cols.has('updatedAt') ? 'updatedAt' : cols.has('updated_at') ? 'updated_at' : null;

    const ids = DONNEES.photos.map((p) => Number(p.id_lieu)).filter(Number.isInteger);
    if (!ids.length) return;
    const [lieux] = await queryInterface.sequelize.query('SELECT id_lieu FROM lieu WHERE id_lieu IN (:ids)', { replacements: { ids } });
    const existants = new Set(lieux.map((l) => Number(l.id_lieu)));
    const [deja] = await queryInterface.sequelize.query('SELECT id_lieu FROM lieu_medias WHERE url LIKE :marque', { replacements: { marque: `%${MARQUE}%` } });
    const dejaFaits = new Set(deja.map((l) => Number(l.id_lieu)));

    let ajoutees = 0;
    let passees = 0;
    for (const p of DONNEES.photos) {
      const id = Number(p.id_lieu);
      if (!existants.has(id) || dejaFaits.has(id)) { passees++; continue; }
      if (!/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(p.source)) { passees++; continue; }
      let envoi;
      try {
        envoi = await cloudinary.uploader.upload(p.source, {
          folder: DOSSIER, public_id: `lieu-${id}`, overwrite: false, resource_type: 'image',
          // Taille raisonnable pour le site (les photos Commons font souvent plusieurs Mo)
          transformation: [{ width: 1600, height: 1600, crop: 'limit', quality: 'auto' }],
        });
      } catch (e) {
        console.warn(`[photos-wikimedia] lieu ${id} : copie impossible (${e.message || e})`);
        passees++;
        continue;
      }
      const ligne = {
        id_lieu: id,
        type: 'image',
        url: envoi.secure_url,
        credit: String(p.credit || 'Wikimedia Commons').slice(0, 150),
        licence: ['cc_by', 'cc_by_sa', 'domaine_public'].includes(p.licence) ? p.licence : null,
        description: JSON.stringify({ fr: 'Photo Wikimedia Commons' }),
      };
      if (creeLe) ligne[creeLe] = new Date();
      if (modifieLe) ligne[modifieLe] = new Date();
      await queryInterface.bulkInsert('lieu_medias', [ligne]);
      ajoutees++;
    }
    console.log(`[photos-wikimedia] ${ajoutees} photo(s) ajoutée(s), ${passees} passée(s)`);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('DELETE FROM lieu_medias WHERE url LIKE :marque', { replacements: { marque: `%${MARQUE}%` } });
  },
};
