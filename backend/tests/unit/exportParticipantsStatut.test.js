/**
 * Export des participants filtré par statut (2026-12-07, demande de la responsable : « télécharger seulement
 * les confirmés ») : le fichier suit le filtre de l'écran ; sans filtre, tous ; statut inconnu ignoré.
 */
const fs = require('fs');
const path = require('path');
const ProfessionnelService = require('../../services/professionnelService');

const fabriquer = () => {
  const findAll = jest.fn(async () => [{ statut_participation: 'confirme', reponses_inscription: {}, User: { nom: 'B', prenom: 'Amel', email: 'a@example.com' } }]);
  const models = {
    Evenement: { findOne: jest.fn(async () => ({ id_evenement: 2, tarif: 0, tarification: null, TypeEvenement: null })) },
    EvenementUser: { findAll },
    User: {}, TypeEvenement: {},
  };
  return { service: new ProfessionnelService(models), findAll };
};

test('« Confirmé » choisi : seulement les confirmés sont lus', async () => {
  const { service, findAll } = fabriquer();
  const lignes = await service.getExportData(75, 'participants', { evenementId: 2, statut: 'confirme' });
  expect(findAll.mock.calls[0][0].where).toEqual({ id_evenement: 2, statut_participation: 'confirme' });
  expect(lignes[0]['Statut']).toBe('Confirmé');
});

test('sans filtre ou statut inconnu : tous les participants', async () => {
  for (const statut of [undefined, 'all', 'nimporte']) {
    const { service, findAll } = fabriquer();
    await service.getExportData(75, 'participants', { evenementId: 2, statut });
    expect(findAll.mock.calls[0][0].where).toEqual({ id_evenement: 2 });
  }
});

test('route : statut contrôlé ; écran : le filtre est envoyé au téléchargement', () => {
  const route = fs.readFileSync(path.join(__dirname, '../../routes/professionnelRoutes.js'), 'utf8');
  expect(route).toMatch(/query\('statut'\)\.optional\(\)\.isIn\(\['invitation', 'inscrit', 'confirme', 'present', 'absent', 'annule'\]\)/);
  const ecran = fs.readFileSync(path.join(__dirname, '../../../frontEnd/src/components/event/ParticipantsManager.tsx'), 'utf8');
  expect(ecran).toContain("professionnelService.exportParticipants(evenementId, 'excel', filterStatut)");
});
