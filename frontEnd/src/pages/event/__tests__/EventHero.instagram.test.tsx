/**
 * Page d'un événement : image prête à publier sur Instagram / Facebook, comme pour les œuvres et
 * les articles (demande de la responsable, 2026-12-15). Instagram ne prend pas de lien : il faut une image.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import EventHero from '../EventHero';
import type { Evenement } from '@/types/models/evenement.types';

const recu: { props?: Record<string, unknown> } = {};
vi.mock('@/components/shared/ImagesReseaux', () => ({
  default: (p: Record<string, unknown>) => { recu.props = p; return p.open ? <div role="dialog">images</div> : null; },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, d?: unknown) => (typeof d === 'string' ? d : k), i18n: { language: 'fr' } }),
}));
vi.mock('@/hooks/useShare', () => ({ useShare: () => vi.fn() }));
vi.mock('@/components/event/BoutonAgenda', () => ({ default: () => null }));
vi.mock('@/components/event/PrixEtranger', () => ({ default: () => null }));
vi.mock('@/components/shared', () => ({ LazyImage: () => null, StatusBadge: () => null }));
vi.mock('@/components/shared/TexteLocalise', () => ({ default: () => <h1>titre</h1> }));

const evenement = (image?: string) => ({
  id_evenement: 12,
  nom_evenement: { fr: 'Festival de l’Ahellil' },
  description: { fr: 'Trois nuits de chant au Gourara.' },
  date_debut: '2027-03-10T18:00:00Z',
  date_fin: null,
  statut: 'publie',
  image_url: image,
  tarif: 0,
  Lieu: { nom: { fr: 'Ksar de Timimoun' } },
} as unknown as Evenement);

describe('événement : image Instagram / Facebook', () => {
  for (const [cas, image] of [['avec affiche', 'https://res.cloudinary.com/demo/image/upload/v1/a.jpg'], ['sans affiche', undefined]] as const) {
    it(`${cas} : bouton, puis fenêtre avec titre, date et lieu, affiche et lien de la page`, () => {
      render(<MemoryRouter><EventHero event={evenement(image)} isFavorite={false} onToggleFavorite={() => {}} /></MemoryRouter>);
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: /Image Instagram \/ Facebook/ }));
      expect(screen.getByRole('dialog')).toBeTruthy();
      const contenu = recu.props?.contenu as { titre: string; sousTitre?: string; image?: string };
      expect(contenu.titre).toBe('Festival de l’Ahellil');
      expect(contenu.sousTitre).toContain('Ksar de Timimoun');
      expect(contenu.image).toBe(image);
      expect(String(recu.props?.lien)).toMatch(/\/evenements\/12/);
      expect(recu.props?.resume).toBe('Trois nuits de chant au Gourara.');
      // Hashtags du contenu : lieu (et type, commune, wilaya quand ils sont connus)
      expect(recu.props?.etiquettes).toContain('Ksar de Timimoun');
    });
  }
});
