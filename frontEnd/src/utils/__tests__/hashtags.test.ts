import { describe, it, expect } from 'vitest';
import { hashtag, ligneHashtags, HASHTAGS_MAX } from '../hashtags';
import { texteLegende } from '@/components/shared/ImagesReseaux';

describe('hashtags du texte de publication (2026-12-15)', () => {
  it('mots collés, chaque mot en majuscule, accents et arabe gardés, ponctuation retirée', () => {
    expect(hashtag('Chantier-école')).toBe('ChantierÉcole');
    expect(hashtag('Aït Smaïl')).toBe('AïtSmaïl');
    expect(hashtag("Festival de l'Ahellil")).toBe('FestivalDeAhellil');
    expect(hashtag('Ghoufi')).toBe('Ghoufi');
    expect(hashtag('باتنة')).toBe('باتنة');
    expect(hashtag('#Batna')).toBe('Batna');
  });

  it('vide, un seul caractère, seulement des chiffres ou trop long : pas de hashtag', () => {
    expect(hashtag('')).toBeNull();
    expect(hashtag(null)).toBeNull();
    expect(hashtag('a')).toBeNull();
    expect(hashtag('2027')).toBeNull();
    expect(hashtag('un titre beaucoup trop long pour devenir un hashtag lisible')).toBeNull();
  });

  it('#TalaDZ d’abord, sans doublon, au plus 10', () => {
    expect(ligneHashtags(['Atelier', 'Ghoufi', 'ghoufi', 'Batna', undefined]))
      .toBe('#TalaDZ #CultureAlgérienne #Atelier #Ghoufi #Batna');
    const beaucoup = Array.from({ length: 20 }, (_, i) => `Mot${String.fromCharCode(65 + i)}`);
    expect(ligneHashtags(beaucoup).split(' ')).toHaveLength(HASHTAGS_MAX);
  });

  it('le texte de la publication se termine par les hashtags du contenu', () => {
    const txt = texteLegende({ titre: 'Chantier-école Ghoufi' }, 'https://taladz.com/evenements/2', '', ['Atelier', 'Ghoufi', 'Batna']);
    expect(txt.split('\n\n').pop()).toBe('#TalaDZ #CultureAlgérienne #Atelier #Ghoufi #Batna');
  });
});
