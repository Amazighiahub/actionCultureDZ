/**
 * Message aux participants dont des e-mails ne sont pas partis : bouton « Renvoyer à ceux qui ne l'ont
 * pas reçu », nombre de personnes, puis confirmation (2026-12-15, chantier-école Ghoufi).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import MessageParticipantsDialog from '../MessageParticipantsDialog';

const get = vi.fn();
const post = vi.fn();
vi.mock('@/services/httpClient', () => ({ httpClient: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) } }));
vi.mock('@/services/upload.service', () => ({ uploadService: {} }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/useFormatDate', () => ({ useFormatDate: () => ({ formatDate: () => '14 déc. 2026' }) }));
vi.mock('@/hooks/useSaisieConservee', () => ({ useSaisieConservee: () => ({ restauree: false, oublier: vi.fn() }), SaisieConserveeAvis: () => null }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, d?: unknown, o?: Record<string, unknown>) => {
      const s = typeof d === 'string' ? d : k;
      const v = (typeof d === 'object' && d) ? d as Record<string, unknown> : o;
      return v ? s.replace(/\{\{(\w+)\}\}/g, (_, n) => String(v[n])) : s;
    },
  }),
}));

const MESSAGE = {
  id_message: 8, cible: 'tous', titre: 'Changement de programme', message: 'Samedi 8 h.', point_rencontre: null,
  lien_programme: null, lien_whatsapp: null, lien_drive: null,
  nb_destinataires: 36, nb_emails_envoyes: 24, nb_emails_echoues: 12, date_creation: '2026-12-14T10:00:00Z',
};

describe('renvoi d’un message', () => {
  beforeEach(() => {
    get.mockReset(); post.mockReset();
    get.mockImplementation((url: string) => Promise.resolve(url.endsWith('/a-renvoyer')
      ? { success: true, data: { a_renvoyer: 12, suivi: true } }
      : { success: true, data: { nombres: { tous: 36, confirme: 20, en_attente: 16 }, messages: [MESSAGE] } }));
    post.mockResolvedValue({ success: true, data: { a_renvoyer: 12 } });
  });

  it('12 non envoyés : bouton, nombre de personnes, puis renvoi après confirmation', async () => {
    render(<MessageParticipantsDialog evenementId={2} ouvert onFermer={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: /Renvoyer à ceux qui ne l’ont pas reçu/ }));
    expect(await screen.findByText(/aux 12 personne\(s\) qui ne l’ont pas reçu/)).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Renvoyer à 12 personne\(s\)/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/evenements/2/participants/messages/8/renvoyer', {}));
  });

  it('ancien message sans suivi : avertit que des personnes le recevront deux fois', async () => {
    get.mockImplementation((url: string) => Promise.resolve(url.endsWith('/a-renvoyer')
      ? { success: true, data: { a_renvoyer: 36, suivi: false } }
      : { success: true, data: { nombres: { tous: 36, confirme: 20, en_attente: 16 }, messages: [MESSAGE] } }));
    render(<MessageParticipantsDialog evenementId={2} ouvert onFermer={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: /Renvoyer à ceux qui ne l’ont pas reçu/ }));
    expect(await screen.findByText(/y compris celles qui l’ont déjà reçu/)).toBeTruthy();
  });

  it('tous les e-mails partis : pas de bouton', async () => {
    get.mockResolvedValue({ success: true, data: { nombres: { tous: 36, confirme: 20, en_attente: 16 }, messages: [{ ...MESSAGE, nb_emails_envoyes: 36, nb_emails_echoues: 0 }] } });
    render(<MessageParticipantsDialog evenementId={2} ouvert onFermer={() => {}} />);
    await screen.findByText('Changement de programme');
    expect(screen.queryByRole('button', { name: /Renvoyer à ceux/ })).toBeNull();
  });
});
