/**
 * Boutons Google / Facebook (2026-12-05). Anti-retour : cachés si le serveur n'est pas réglé ; nouveau compte
 * = accord (conditions + 13 ans) demandé, puis la même preuve est renvoyée avec l'accord ; erreur affichée.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ConnexionSociale from '../ConnexionSociale';

const configSociale = vi.fn();
const connexionSociale = vi.fn();

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, d?: unknown) => (typeof d === 'string' ? d : k), i18n: { language: 'fr' } }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ connexionSociale: (...a: unknown[]) => connexionSociale(...a) }) }));
vi.mock('@/services/auth.service', () => ({ authService: { configSociale: () => configSociale() } }));

// SDK Facebook simulé : chargé dès que le script est ajouté à la page
const login = vi.fn();

describe('connexion avec Google / Facebook', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.FB = { init: vi.fn(), login: (cb, o) => login(cb, o) };
    vi.spyOn(document.head, 'appendChild').mockImplementation(<T extends Node>(n: T): T => {
      setTimeout(() => (n as unknown as HTMLScriptElement).onload?.(new Event('load')), 0);
      return n;
    });
  });

  it('serveur non réglé : rien n’est affiché', async () => {
    configSociale.mockResolvedValue({ success: true, data: { google: null, facebook: null } });
    const { container } = render(<ConnexionSociale />);
    await waitFor(() => expect(configSociale).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('nouveau compte : accord demandé, puis même preuve renvoyée avec l’accord', async () => {
    configSociale.mockResolvedValue({ success: true, data: { google: null, facebook: '111' } });
    login.mockImplementation((cb) => cb({ authResponse: { accessToken: 'jeton-facebook-de-test-1234' } }));
    connexionSociale
      .mockResolvedValueOnce({ success: false, code: 'CONDITIONS_REQUISES', error: 'Acceptez' })
      .mockResolvedValueOnce({ success: true });
    render(<ConnexionSociale />);
    const bouton = await screen.findByRole('button', { name: /Continuer avec Facebook/ });
    await waitFor(() => expect(bouton).not.toBeDisabled());
    fireEvent.click(bouton);
    await waitFor(() => expect(connexionSociale).toHaveBeenCalledWith({ fournisseur: 'facebook', jeton: 'jeton-facebook-de-test-1234' }));
    const creer = await screen.findByRole('button', { name: 'Créer mon compte' });
    expect(creer).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /accept|conditions|terms/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /13 ans/ }));
    fireEvent.click(creer);
    await waitFor(() => expect(connexionSociale).toHaveBeenLastCalledWith({
      fournisseur: 'facebook', jeton: 'jeton-facebook-de-test-1234', accepte_conditions: true, atteste_age_minimum: true,
    }));
  });

  it('refus du serveur : message affiché', async () => {
    configSociale.mockResolvedValue({ success: true, data: { google: null, facebook: '111' } });
    login.mockImplementation((cb) => cb({ authResponse: { accessToken: 'jeton-facebook-de-test-1234' } }));
    connexionSociale.mockResolvedValue({ success: false, code: 'COMPTE_EXISTANT', error: 'Un compte existe déjà avec cette adresse e-mail' });
    render(<ConnexionSociale />);
    const bouton = await screen.findByRole('button', { name: /Continuer avec Facebook/ });
    await waitFor(() => expect(bouton).not.toBeDisabled());
    fireEvent.click(bouton);
    expect(await screen.findByText(/Un compte existe déjà/)).toBeInTheDocument();
  });
});
