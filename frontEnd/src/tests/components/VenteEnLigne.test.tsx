/**
 * Vente d'une œuvre : liens d'achat (Amazon, éditeur…) affichés avec le vrai site, champs envoyés
 * au serveur (lignes vides retirées, prix en € effacé = null).
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import LiensAchat from '@/components/commande/LiensAchat';
import { lireVente, venteAEnvoyer } from '@/components/oeuvre/VenteEnLigneFields';

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (cle: string, defaut?: unknown, options?: Record<string, unknown>) => {
      const brut = typeof defaut === 'string' ? defaut : cle;
      return brut.replace(/\{\{(\w+)\}\}/g, (_, c) => String(options?.[c] ?? ''));
    },
    i18n: { language: 'fr' },
  }),
}));

describe('LiensAchat', () => {
  it('« Acheter sur … » avec le site réel ; lien non https écarté ; nouvel onglet, lien commercial', () => {
    render(<LiensAchat liens={[
      { libelle: 'Amazon', url: 'https://www.amazon.fr/dp/123' },
      { libelle: null, url: 'https://editions-exemple.dz/livre' },
      { libelle: 'Piège', url: 'javascript:alert(1)' },
    ]} />);
    const amazon = screen.getByRole('link', { name: /Acheter sur Amazon/ });
    expect(amazon).toHaveAttribute('href', 'https://www.amazon.fr/dp/123');
    expect(amazon).toHaveAttribute('target', '_blank');
    expect(amazon.getAttribute('rel')).toContain('sponsored');
    expect(screen.getByRole('link', { name: /Acheter sur editions-exemple\.dz/ })).toBeInTheDocument();
    expect(screen.queryByText(/Piège/)).toBeNull();
  });
});

describe('lireVente / venteAEnvoyer', () => {
  it('relit l’œuvre enregistrée et n’envoie pas les lignes vides', () => {
    const v = lireVente({ prix_eur: '25.00', liens_achat: JSON.stringify([{ libelle: 'Amazon', url: 'https://www.amazon.fr/dp/1' }]), vente_sur_site: false });
    expect(v).toEqual({ prix_eur: 25, liens_achat: [{ libelle: 'Amazon', url: 'https://www.amazon.fr/dp/1' }], vente_sur_site: false });
    expect(venteAEnvoyer({ liens_achat: [{ libelle: ' Fnac ', url: ' https://www.fnac.com/x ' }, { libelle: '', url: '' }] }))
      .toEqual({ prix_eur: null, liens_achat: [{ libelle: 'Fnac', url: 'https://www.fnac.com/x' }], vente_sur_site: true });
    expect(lireVente({}).vente_sur_site).toBe(true);
  });
});
