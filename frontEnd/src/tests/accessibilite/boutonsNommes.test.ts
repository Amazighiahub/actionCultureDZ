/**
 * Anti-retour (analyse V12, accessibilité A3/A4/A14) : tout bouton qui ne contient qu'une icône a un
 * nom pour les lecteurs d'écran (aria-label, aria-labelledby ou texte sr-only). Un title seul ne suffit pas.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const RACINE = path.resolve(__dirname, '../..');

function fichiers(dossier: string): string[] {
  return fs.readdirSync(dossier, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dossier, e.name);
    if (e.isDirectory()) return e.name === 'tests' || e.name === '__tests__' ? [] : fichiers(p);
    return /\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name) ? [p] : [];
  });
}

/** Boutons sans nom : balise ouvrante sans aria-label, contenu fait seulement d'icônes */
function boutonsSansNom(source: string): number[] {
  const lignes: number[] = [];
  const re = /<(Button|button)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    let i = m.index;
    let profondeur = 0;
    for (; i < source.length; i++) {
      const c = source[i];
      if (c === '{') profondeur++;
      else if (c === '}') profondeur--;
      else if (c === '>' && profondeur === 0) break;
    }
    const ouvrante = source.slice(m.index, i + 1);
    if (ouvrante.endsWith('/>') || /aria-label|aria-labelledby/.test(ouvrante)) continue;
    const fin = source.indexOf(`</${m[1]}>`, i);
    if (fin < 0) continue;
    const contenu = source.slice(i + 1, fin);
    if (/sr-only/.test(contenu)) continue;
    const reste = contenu.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/<[A-Z][A-Za-z0-9]*\b[^>]*\/>/g, '').replace(/\s+/g, '');
    if (reste === '' || /^(\{[^{}<>]*\?\s*:\s*\}|\{[^{}<>]*&&\s*\})+$/.test(reste)) {
      lignes.push(source.slice(0, m.index).split('\n').length);
    }
  }
  return lignes;
}

describe('accessibilité : boutons à icône nommés', () => {
  it('aucun bouton fait seulement d’une icône sans nom accessible', () => {
    const fautes = fichiers(RACINE).flatMap((f) =>
      boutonsSansNom(fs.readFileSync(f, 'utf8')).map((l) => `${path.relative(RACINE, f)}:${l}`));
    expect(fautes).toEqual([]);
  });

  it('le repérage voit bien un bouton sans nom (contrôle du test lui-même)', () => {
    expect(boutonsSansNom('<Button size="icon">\n  <X className="h-4 w-4" />\n</Button>')).toEqual([1]);
    expect(boutonsSansNom('<Button aria-label={t("a")}><X /></Button>')).toEqual([]);
    expect(boutonsSansNom('<Button><X /> Fermer</Button>')).toEqual([]);
  });
});
