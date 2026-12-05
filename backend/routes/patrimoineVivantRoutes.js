/**
 * Patrimoine vivant (patrimoine culturel immatériel), 2026-12-04 : fiches conformes au Système descriptif du
 * Ministère de la Culture. Règles : services/patrimoineVivant.js.
 * Public :
 * - GET  /api/patrimoine-vivant/referentiel                 thésaurus et listes fermées
 * - GET  /api/patrimoine-vivant?q=&rapport=&domaine=&wilaya=&etat=&langue=&unesco=&page=
 * - GET  /api/patrimoine-vivant/cible/:type/:id             « Patrimoine vivant ici » (lieu, evenement, oeuvre)
 * - GET  /api/patrimoine-vivant/:id                         fiche publique (sans les champs privés)
 * Modération (administrateurs, modérateurs) :
 * - GET    /admin/liste?statut=   GET /admin/noms (doublons à l'import)   GET /admin/cibles?type=&q=   GET /admin/:id   GET /admin/:id/ministere?niveau=1|2
 * - POST   /admin                 PUT /admin/:id               PATCH /admin/:id/statut {statut, institution}
 * - DELETE /admin/:id
 */
const express = require('express');
const { publicHttpCache, invalidateCache } = require('../middlewares/cacheMiddleware');
const pv = require('../services/patrimoineVivant');

const initPatrimoineVivantRoutes = (models, authMiddleware) => {
  const router = express.Router();
  const { authenticate, requireRole } = authMiddleware;
  const moderation = requireRole('Administrateur', 'Moderateur');
  const vider = invalidateCache(['/patrimoine-vivant']);

  // Refus attendu (400, 404, 422) : son message ; autre erreur : traitement commun (journal, message masqué)
  const repondre = (fn) => async (req, res, next) => {
    try {
      res.json({ success: true, data: await fn(req) });
    } catch (e) {
      if (e.statusCode && e.statusCode < 500) return res.status(e.statusCode).json({ success: false, error: e.message, code: e.code });
      return next(e);
    }
  };

  router.get('/referentiel', publicHttpCache(3600), repondre(() => pv.referentiel()));

  // Modération (avant « /:id » pour ne pas être prise pour une fiche)
  router.get('/admin/liste', authenticate, moderation, repondre((req) => pv.liste(models, req.query, { admin: true, statut: req.query.statut })));
  router.get('/admin/noms', authenticate, moderation, repondre(() => pv.noms(models)));
  router.get('/admin/cibles', authenticate, moderation, repondre((req) => pv.chercherCibles(models, req.query.type, req.query.q)));
  router.get('/admin/:id(\\d+)', authenticate, moderation, repondre((req) => pv.fiche(models, req.params.id, { admin: true })));
  router.get('/admin/:id(\\d+)/ministere', authenticate, moderation, repondre((req) => pv.ficheMinistere(models, req.params.id, req.query.niveau)));
  router.post('/admin', authenticate, moderation, vider, repondre((req) => pv.creer(models, req.body, req.user.id_user)));
  router.put('/admin/:id(\\d+)', authenticate, moderation, vider, repondre((req) => pv.modifier(models, req.params.id, req.body, req.user.id_user)));
  router.patch('/admin/:id(\\d+)/statut', authenticate, moderation, vider,
    repondre((req) => pv.changerStatut(models, req.params.id, req.body?.statut, req.user.id_user, { institution: req.body?.institution })));
  router.delete('/admin/:id(\\d+)', authenticate, moderation, vider, repondre((req) => pv.supprimer(models, req.params.id, req.user.id_user)));

  router.get('/', publicHttpCache(120), repondre((req) => pv.liste(models, req.query)));
  router.get('/cible/:type(lieu|evenement|oeuvre)/:id(\\d+)', publicHttpCache(300), repondre((req) => pv.parCible(models, req.params.type, req.params.id)));
  router.get('/:id(\\d+)', publicHttpCache(300), repondre((req) => pv.fiche(models, req.params.id)));

  return router;
};

module.exports = initPatrimoineVivantRoutes;
