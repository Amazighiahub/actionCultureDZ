// Attention : la descente ne retire rien (les photos sont retirées par la descente de 20261238).
'use strict';

/**
 * Reprise des photos Wikimedia qui n'ont pas été copiées par la migration 20261238 (21 sur 81) :
 * Cloudinary allait chercher l'image lui-même, et Wikimedia refuse les téléchargements des fichiers
 * d'origine sans identification. Ici, le serveur télécharge la photo en s'identifiant (règle de
 * Wikimedia sur le User-Agent), puis l'envoie à Cloudinary. Même dossier, même marque : un lieu qui a
 * déjà sa photo Wikimedia est passé. Seulement des lignes ajoutées ; une photo en échec est passée.
 */
const DONNEES = require('../data/photos-wikimedia-2026-11-30.json');

const DOSSIER = 'eventculture/lieux/wikimedia';
const MARQUE = '/lieux/wikimedia/lieu-';
const UA = 'TalaDZ/1.0 (https://taladz.com; plateforme culturelle) node-fetch';
const TAILLE_MAX = 15 * 1024 * 1024;
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

async function telecharger(url) {
  for (let essai = 0; essai < 3; essai++) {
    // Pas de redirection : la photo doit venir de l'adresse Wikimedia vérifiée, pas d'ailleurs
    const rep = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'error' });
    if (rep.ok) {
      const type = rep.headers.get('content-type') || 'image/jpeg';
      if (!type.startsWith('image/')) throw new Error(`type ${type}`);
      // Taille annoncée vérifiée avant de télécharger (puis la taille réelle ci-dessous)
      if (Number(rep.headers.get('content-length')) > TAILLE_MAX) throw new Error('fichier trop lourd');
      const octets = Buffer.from(await rep.arrayBuffer());
      if (octets.length > TAILLE_MAX) throw new Error('fichier trop lourd');
      return `data:${type};base64,${octets.toString('base64')}`;
    }
    // Trop de demandes : on patiente (Wikimedia limite le rythme)
    if (rep.status === 429 || rep.status >= 500) { await attendre(5000 * (essai + 1)); continue; }
    throw new Error(`HTTP ${rep.status}`);
  }
  throw new Error('trop de refus');
}

async function colonnes(queryInterface) {
  const [lignes] = await queryInterface.sequelize.query(`SELECT COLUMN_NAME FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lieu_medias'`);
  return new Set(lignes.map((l) => l.COLUMN_NAME));
}

module.exports = {
  async up(queryInterface) {
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      console.warn('[photos-wikimedia reprise] Cloudinary non configuré : rien à faire');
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
    const [lieux] = await queryInterface.sequelize.query('SELECT id_lieu FROM lieu WHERE id_lieu IN (:ids)', { replacements: { ids } });
    const existants = new Set(lieux.map((l) => Number(l.id_lieu)));
    const [deja] = await queryInterface.sequelize.query('SELECT id_lieu FROM lieu_medias WHERE url LIKE :marque', { replacements: { marque: `%${MARQUE}%` } });
    const dejaFaits = new Set(deja.map((l) => Number(l.id_lieu)));

    let ajoutees = 0;
    let passees = 0;
    for (const p of DONNEES.photos) {
      const id = Number(p.id_lieu);
      if (!existants.has(id) || dejaFaits.has(id)) continue;
      if (!/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(p.source)) { passees++; continue; }
      let envoi;
      try {
        const image = await telecharger(p.source.split('?')[0]);
        envoi = await cloudinary.uploader.upload(image, {
          folder: DOSSIER, public_id: `lieu-${id}`, overwrite: true, resource_type: 'image',
          transformation: [{ width: 1600, height: 1600, crop: 'limit', quality: 'auto' }],
        });
      } catch (e) {
        console.warn(`[photos-wikimedia reprise] lieu ${id} : ${e.message || e}`);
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
      // Rythme modéré envers Wikimedia
      await attendre(1500);
    }
    console.log(`[photos-wikimedia reprise] ${ajoutees} photo(s) ajoutée(s), ${passees} passée(s)`);
  },

  async down() {},
};
