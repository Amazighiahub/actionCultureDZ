/**
 * Messages de l'organisateur à ses participants : vérification du formulaire (liens, longueurs),
 * choix des destinataires, notification sur le site avec les informations pratiques, emails un par
 * un avec bilan gardé, seul l'organisateur (ou l'administration) peut écrire. Personnes fictives.
 */
const { MessagesParticipants, lireMessage, lireLien, texteNotification, lienPublicProgramme } = require('../../services/evenement/messagesParticipants');

const ORGANISATEUR = { id_user: 7, isAdmin: false };
const PERSONNES = [
  { id_user: 101, email: 'lydia.amrani@exemple.dz', prenom: 'Lydia', nom: 'Amrani' },
  { id_user: 102, email: 'karim.bensaid@exemple.dz', prenom: 'Karim', nom: 'Bensaid' }
];
const FORMULAIRE = {
  cible: 'confirme',
  titre: 'Changement de programme',
  message: 'Le chantier commence samedi à 8 h au lieu de dimanche.',
  point_rencontre: 'Devant la mairie de Ghoufi',
  lien_programme: 'https://res.cloudinary.com/demo/raw/upload/programme.pdf',
  lien_whatsapp: 'chat.whatsapp.com/AbCdEf123',
  lien_drive: ''
};

function modeles({ personnes = PERSONNES, organisateur = 7 } = {}) {
  const enregistre = { id_message: 1, update: jest.fn().mockResolvedValue(true) };
  return {
    Evenement: { findByPk: jest.fn().mockResolvedValue({ id_evenement: 2, id_user: organisateur, nom_evenement: { fr: 'Chantier-école' } }) },
    EvenementUser: {
      findAll: jest.fn().mockImplementation(({ raw }) => Promise.resolve(raw
        ? [{ statut_participation: 'inscrit' }, { statut_participation: 'confirme' }, { statut_participation: 'present' }, { statut_participation: 'annule' }]
        : personnes.map(User => ({ id_user: User.id_user, User }))))
    },
    User: {},
    MessageEvenement: { create: jest.fn().mockResolvedValue(enregistre), findAll: jest.fn().mockResolvedValue([]) },
    Notification: { bulkCreate: jest.fn().mockResolvedValue([]) },
    enregistre
  };
}
const emailService = (echec = null) => ({
  sendMessageParticipant: jest.fn().mockImplementation((user) => Promise.resolve({ success: user.email !== echec })),
  etatEnvoi: () => 'actif'
});

describe('lireMessage', () => {
  it('liens complétés en https, champs vides laissés de côté', () => {
    const m = lireMessage(FORMULAIRE);
    expect(m.lien_whatsapp).toBe('https://chat.whatsapp.com/AbCdEf123');
    expect(m.lien_drive).toBeNull();
    expect(m.cible).toBe('confirme');
    expect(lireMessage({ ...FORMULAIRE, cible: 'nimporte' }).cible).toBe('tous');
  });

  it('objet, message ou lien invalides : erreur claire', () => {
    expect(() => lireMessage({ ...FORMULAIRE, titre: ' ' })).toThrow('objet');
    expect(() => lireMessage({ ...FORMULAIRE, message: '' })).toThrow('message');
    expect(() => lireLien('javascript:alert(1)', 'Le lien')).toThrow('pas une adresse valide');
    expect(() => lireLien('pas un lien', 'Le lien')).toThrow('pas une adresse valide');
  });

  it('la notification reprend le point de rencontre et les liens', () => {
    const texte = texteNotification(lireMessage(FORMULAIRE));
    expect(texte).toContain('Devant la mairie de Ghoufi');
    expect(texte).toContain('https://chat.whatsapp.com/AbCdEf123');
    expect(texte).not.toContain('Drive');
  });
});

describe('MessagesParticipants', () => {
  it('nombre de personnes pour chaque choix (les annulés ne comptent pas)', async () => {
    const { nombres } = await new MessagesParticipants(modeles()).lister(2, ORGANISATEUR);
    expect(nombres).toEqual({ tous: 3, confirme: 2, en_attente: 1 });
  });

  it('envoi : message gardé, une notification par personne, emails un par un avec bilan', async () => {
    const m = modeles();
    const mail = emailService('karim.bensaid@exemple.dz');
    const service = new MessagesParticipants(m, { emailService: mail, pauseMs: 0 });
    const res = await service.envoyer(2, ORGANISATEUR, FORMULAIRE);

    expect(res).toMatchObject({ destinataires: 2, emails: 2, email_etat: 'actif' });
    expect(m.EvenementUser.findAll.mock.calls[0][0].where.statut_participation).toBeDefined();
    expect(m.MessageEvenement.create).toHaveBeenCalledWith(expect.objectContaining({ id_evenement: 2, id_user: 7, nb_destinataires: 2, cible: 'confirme' }));
    const notifications = m.Notification.bulkCreate.mock.calls[0][0];
    expect(notifications).toHaveLength(2);
    expect(notifications[0]).toMatchObject({ type_notification: 'message_evenement', id_evenement: 2, url_action: '/evenements/2' });

    await new Promise(r => setImmediate(r));
    expect(mail.sendMessageParticipant).toHaveBeenCalledTimes(2);
    expect(m.enregistre.update).toHaveBeenCalledWith({ nb_emails_envoyes: 1, nb_emails_echoues: 1 });
  });

  it('autre organisateur : refusé ; personne à prévenir : refusé ; rien envoyé', async () => {
    const mail = emailService();
    await expect(new MessagesParticipants(modeles(), { emailService: mail }).envoyer(2, { id_user: 12, isAdmin: false }, FORMULAIRE))
      .rejects.toMatchObject({ statusCode: 403 });
    const vide = modeles({ personnes: [] });
    await expect(new MessagesParticipants(vide, { emailService: mail }).envoyer(2, ORGANISATEUR, FORMULAIRE))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(vide.Notification.bulkCreate).not.toHaveBeenCalled();
    expect(mail.sendMessageParticipant).not.toHaveBeenCalled();
  });

  it('PDF mis en ligne : servi par le site (programme.pdf) ; autre lien laissé tel quel', async () => {
    process.env.CLOUDINARY_CLOUD_NAME = 'demo';
    process.env.FRONTEND_URL = 'https://taladz.com';
    const m = modeles();
    await new MessagesParticipants(m, { emailService: emailService(), pauseMs: 0 }).envoyer(2, ORGANISATEUR, FORMULAIRE);
    expect(m.Notification.bulkCreate.mock.calls[0][0][0].message).toMatch(/https:\/\/taladz\.com\/api\/evenements\/2\/messages\/1\/programme\.pdf\?cle=[a-f0-9]{32}/);
    expect(lienPublicProgramme({ id_evenement: 2, id_message: 1, lien_programme: 'https://drive.google.com/file/d/x' })).toBe('https://drive.google.com/file/d/x');
    m.MessageEvenement.findOne = jest.fn().mockResolvedValue({ lien_programme: 'https://exemple.dz/x.pdf' });
    await expect(new MessagesParticipants(m).programme(2, 1)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('PDF du programme : signature exigée (sauf messages envoyés avant elle)', async () => {
    process.env.CLOUDINARY_CLOUD_NAME = 'demo';
    process.env.FRONTEND_URL = 'https://taladz.com';
    const pdf = 'https://res.cloudinary.com/demo/raw/upload/v1/prog';
    const m = modeles();
    const service = new MessagesParticipants(m);
    const cle = lienPublicProgramme({ id_evenement: 2, id_message: 7, lien_programme: pdf }).split('cle=')[1];
    m.MessageEvenement.findOne = jest.fn().mockResolvedValue({ lien_programme: pdf, date_creation: new Date('2026-12-01') });
    await expect(service.programme(2, 7, cle)).resolves.toBe(pdf);
    await expect(service.programme(2, 7)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.programme(2, 8, cle)).rejects.toMatchObject({ statusCode: 404 });
    m.MessageEvenement.findOne = jest.fn().mockResolvedValue({ lien_programme: pdf, date_creation: new Date('2026-10-20') });
    // Ancien lien sans signature : accepté pour un événement public, refusé pour un brouillon
    m.Evenement = { ...(m.Evenement || {}), findByPk: jest.fn().mockResolvedValue({ statut: 'planifie' }) };
    await expect(service.programme(2, 7)).resolves.toBe(pdf);
    m.Evenement.findByPk = jest.fn().mockResolvedValue({ statut: 'brouillon' });
    await expect(service.programme(2, 7)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('l\'administration peut écrire aux participants de tout événement', async () => {
    const res = await new MessagesParticipants(modeles({ organisateur: 99 }), { emailService: emailService(), pauseMs: 0 })
      .envoyer(2, { id_user: 1, isAdmin: true }, FORMULAIRE);
    expect(res.destinataires).toBe(2);
  });
});

// 2026-12-15 : 12 inscrits du chantier-école Ghoufi n'avaient pas reçu l'e-mail (limite du jour) ;
// le site note maintenant qui l'a reçu, et l'organisateur peut le renvoyer aux autres seulement
describe('renvoi aux personnes qui n’ont pas reçu l’e-mail', () => {
  const MESSAGE = {
    id_message: 8, id_evenement: 2, cible: 'tous', titre: 'Changement de programme', message: 'Samedi 8 h.',
    lien_programme: null, date_creation: new Date('2026-12-14T10:00:00Z'), nb_emails_envoyes: 1, nb_emails_echoues: 1,
  };
  const avecRenvoi = (notifs) => {
    const m = modeles();
    const msg = { ...MESSAGE, update: jest.fn(async () => true), get: () => MESSAGE };
    m.MessageEvenement.findOne = jest.fn().mockResolvedValue(msg);
    m.Notification.findAll = jest.fn().mockResolvedValue(notifs);
    m.Notification.update = jest.fn().mockResolvedValue([1]);
    return { m, msg };
  };
  const attendre = () => new Promise((r) => setTimeout(r, 0));

  it('à l’envoi, chaque e-mail parti est noté sur la notification de la personne (pas les échecs)', async () => {
    const m = modeles();
    m.Notification.update = jest.fn().mockResolvedValue([1]);
    m.enregistre.date_creation = new Date();
    const service = new MessagesParticipants(m, { emailService: emailService('karim.bensaid@exemple.dz'), pauseMs: 0 });
    await service.envoyer(2, ORGANISATEUR, FORMULAIRE);
    await attendre(); await attendre();
    expect(m.Notification.update).toHaveBeenCalledTimes(1);
    expect(m.Notification.update.mock.calls[0][1].where).toMatchObject({ id_user: 101, id_evenement: 2, type_notification: 'message_evenement' });
  });

  it('seules les personnes sans e-mail reçu le reçoivent à nouveau ; le bilan s’ajoute', async () => {
    const { m, msg } = avecRenvoi([{ id_user: 101, email_envoye: true }, { id_user: 102, email_envoye: false }]);
    const mail = emailService();
    const service = new MessagesParticipants(m, { emailService: mail, pauseMs: 0 });
    expect(await service.aRenvoyer(2, 8, ORGANISATEUR)).toEqual({ a_renvoyer: 1, suivi: true });
    const res = await service.renvoyer(2, 8, ORGANISATEUR);
    expect(res).toMatchObject({ a_renvoyer: 1, suivi: true });
    await attendre(); await attendre();
    expect(mail.sendMessageParticipant).toHaveBeenCalledTimes(1);
    expect(mail.sendMessageParticipant.mock.calls[0][0].id_user).toBe(102);
    expect(msg.update).toHaveBeenCalledWith({ nb_emails_envoyes: 2, nb_emails_echoues: 0 });
  });

  it('ancien message (personne notée) : renvoi proposé à toutes les personnes visées, avec suivi: false', async () => {
    const { m } = avecRenvoi([{ id_user: 101, email_envoye: false }, { id_user: 102, email_envoye: false }]);
    const service = new MessagesParticipants(m, { emailService: emailService(), pauseMs: 0 });
    expect(await service.aRenvoyer(2, 8, ORGANISATEUR)).toEqual({ a_renvoyer: 2, suivi: false });
  });

  it('tout le monde l’a reçu, autre organisateur, ou renvoi déjà en cours : refusé, rien n’est envoyé', async () => {
    const { m } = avecRenvoi([{ id_user: 101, email_envoye: true }, { id_user: 102, email_envoye: true }]);
    const mail = emailService();
    const service = new MessagesParticipants(m, { emailService: mail, pauseMs: 0 });
    await expect(service.renvoyer(2, 8, ORGANISATEUR)).rejects.toMatchObject({ statusCode: 409 });
    await expect(service.renvoyer(2, 8, { id_user: 55, isAdmin: false })).rejects.toMatchObject({ statusCode: 403 });

    const deux = avecRenvoi([{ id_user: 102, email_envoye: false }, { id_user: 101, email_envoye: true }]);
    const lent = { sendMessageParticipant: jest.fn(() => new Promise(() => {})), etatEnvoi: () => 'actif' };
    const s2 = new MessagesParticipants(deux.m, { emailService: lent, pauseMs: 0 });
    await s2.renvoyer(2, 8, ORGANISATEUR);
    await expect(s2.renvoyer(2, 8, ORGANISATEUR)).rejects.toMatchObject({ statusCode: 409 });
    expect(mail.sendMessageParticipant).not.toHaveBeenCalled();
  });
});
