// Attention : sans retour possible pour les jetons (une empreinte ne redonne pas le jeton). La descente
// retire seulement la colonne `empreinte` ; avec l'ancien code, les liens envoyés avant cette migration ne
// marcheraient plus (les nouveaux, si).
'use strict';

/**
 * Sécurité 6 (analyse du 2026-11-30, accord de la responsable le 2026-12-01) : les jetons des liens
 * envoyés par e-mail (vérification, mot de passe oublié, invitation, changement d'adresse) étaient
 * enregistrés en clair. Chaque jeton est remplacé par son empreinte sha256, la même que calcule le
 * code (utils/jetonLien) : les liens déjà envoyés continuent donc de marcher.
 *
 * - Colonne `empreinte` (faux par défaut) : vrai pour chaque ligne convertie ici ou écrite par le nouveau
 *   code. L'ancien code, encore en ligne pendant la mise en ligne, écrit des lignes sans la remplir (donc
 *   fausses) : le nouveau serveur les convertit au démarrage (EmailVerification.rattraperJetonsEnClair).
 * - Invitations encore valables : une copie chiffrée du jeton est ajoutée (metadata.jeton_chiffre), pour
 *   qu'une relance renvoie le même lien (le premier e-mail reste bon). Sans JWT_SECRET, pas de copie :
 *   une relance créera alors un nouveau lien.
 * - Tout ou rien (une transaction) ; rejouable : seules les lignes encore marquées « fausses » sont traitées.
 */
const { empreinteJeton, chiffrerJeton } = require('../utils/jetonLien');

const lireJson = (v) => {
  if (v === null || v === undefined) return {};
  if (typeof v === 'object') return v;
  try { return JSON.parse(v) || {}; } catch { return {}; }
};

module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('email_verifications');
    if (!table.empreinte) {
      await queryInterface.addColumn('email_verifications', 'empreinte', {
        type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false,
      });
    }

    const sequelize = queryInterface.sequelize;
    const maintenant = Date.now();
    let faites = 0;
    let copies = 0;
    await sequelize.transaction(async (transaction) => {
      const [lignes] = await sequelize.query(
        'SELECT id, token, metadata, used_at, expires_at FROM email_verifications WHERE empreinte = 0 FOR UPDATE',
        { transaction }
      );
      for (const l of lignes) {
        const meta = lireJson(l.metadata);
        const valable = !l.used_at && new Date(l.expires_at).getTime() > maintenant;
        const copie = valable && meta.invitation ? chiffrerJeton(l.token) : null;
        if (copie) {
          copies++;
          await sequelize.query('UPDATE email_verifications SET token = :token, empreinte = 1, metadata = :metadata WHERE id = :id', {
            replacements: { token: empreinteJeton(l.token), metadata: JSON.stringify({ ...meta, jeton_chiffre: copie }), id: l.id },
            transaction,
          });
        } else {
          await sequelize.query('UPDATE email_verifications SET token = :token, empreinte = 1 WHERE id = :id', {
            replacements: { token: empreinteJeton(l.token), id: l.id },
            transaction,
          });
        }
        faites++;
      }
    });
    console.log(`[empreinte-jetons] ${faites} lien(s) remplacé(s) par leur empreinte, ${copies} invitation(s) gardée(s) chiffrée(s)`);
  },

  async down(queryInterface) {
    const table = await queryInterface.describeTable('email_verifications');
    if (table.empreinte) await queryInterface.removeColumn('email_verifications', 'empreinte');
  },
};
