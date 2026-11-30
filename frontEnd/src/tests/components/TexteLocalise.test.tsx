/**
 * Langue d'un texte de repli (WCAG 3.1.2) : un titre affiché dans une autre langue que la page est
 * annoncé dans sa langue (lang, dir, police) ; dans la langue de la page, rien ne change.
 */
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import TexteLocalise from '@/components/shared/TexteLocalise';
import { getLocalizedText, texteLocaliseAvecLangue } from '@/utils/getLocalizedText';

const langue = { valeur: 'fr' };
vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (k: string, d?: string) => d || k, i18n: { language: langue.valeur } }),
}));

describe('texteLocaliseAvecLangue', () => {
  it('donne la langue réellement trouvée ; getLocalizedText inchangé', () => {
    expect(texteLocaliseAvecLangue({ ar: 'ثالا' }, 'fr')).toEqual({ texte: 'ثالا', langue: 'ar' });
    expect(texteLocaliseAvecLangue({ 'tz-tfng': 'ⵜⴰⵍⴰ' }, 'tz-ltn')).toEqual({ texte: 'ⵜⴰⵍⴰ', langue: 'tz-tfng' });
    expect(texteLocaliseAvecLangue('Texte simple', 'ar')).toEqual({ texte: 'Texte simple', langue: null });
    for (const v of [{ fr: 'A', ar: 'ب' }, { ar: 'ب' }, 'x', null, { de: 'Hallo' }, {}]) {
      for (const l of ['fr', 'ar', 'en', 'tz-ltn']) {
        expect(getLocalizedText(v, l, 'repli')).toBe(texteLocaliseAvecLangue(v, l, 'repli').texte);
      }
    }
  });
});

describe('<TexteLocalise>', () => {
  it('titre arabe sur une page française : lang="ar" dir="rtl" et police arabe', () => {
    langue.valeur = 'fr';
    const { container } = render(<TexteLocalise as="h1" valeur={{ ar: 'ثالا' }} className="titre" />);
    const h1 = container.querySelector('h1')!;
    expect(h1.getAttribute('lang')).toBe('ar');
    expect(h1.getAttribute('dir')).toBe('rtl');
    expect(h1.className).toContain('font-arabic');
    expect(h1.className).toContain('titre');
  });

  it('titre dans la langue de la page : aucun attribut ajouté', () => {
    langue.valeur = 'fr';
    const { container } = render(<TexteLocalise as="h2" valeur={{ fr: 'Nedjma', ar: 'نجمة' }} />);
    const h2 = container.querySelector('h2')!;
    expect(h2.hasAttribute('lang')).toBe(false);
    expect(h2.textContent).toBe('Nedjma');
  });

  it('tifinagh sur une page française : code BCP 47 ber-Tfng et police tifinagh', () => {
    langue.valeur = 'fr';
    const { container } = render(<TexteLocalise valeur={{ 'tz-tfng': 'ⵜⴰⵍⴰ' }} />);
    const span = container.querySelector('span')!;
    expect(span.getAttribute('lang')).toBe('ber-Tfng');
    expect(span.className).toContain('tifinagh-font');
  });
});
