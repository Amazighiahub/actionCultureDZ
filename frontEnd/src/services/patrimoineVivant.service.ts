/**
 * Patrimoine vivant (patrimoine culturel immatériel), 2026-12-04 : fiches conformes au Système descriptif du
 * Ministère de la Culture. Le thésaurus et les listes fermées viennent du serveur (/patrimoine-vivant/referentiel),
 * avec leurs libellés fr / ar / en : rien n'est recopié ici.
 */
import { httpClient } from '@/services/httpClient';
import type { ApiResponse } from '@/config/api';

export type Multi = Partial<Record<'fr' | 'ar' | 'en' | 'tz-ltn' | 'tz-tfng', string>>;
export interface Libelle { code: string; fr: string; ar: string; en?: string }
export interface Categorie extends Libelle { termes: Libelle[] }
export interface Rapport extends Libelle { categories: Categorie[] }
export interface Referentiel {
  rapports: Rapport[]; unites_etude: Libelle[]; domaines: Libelle[]; inscriptions_unesco: Libelle[]; langues: Libelle[];
  variantes_tamazight: string[]; etats: Libelle[]; menaces_pratique: Libelle[]; menaces_transmission: Libelle[];
  importances: Libelle[]; participations: Libelle[]; consentements: Libelle[]; restrictions: Libelle[];
  types_sources: Libelle[]; statuts: string[];
}
export interface Photo { url: string; legende?: string | null; auteur?: string | null; date?: string | null; licence?: string | null }
export interface Audiovisuel { type: 'audio' | 'video' | 'lien'; url: string; titre?: string | null; langue?: string | null; precision?: string | null; auteur?: string | null; annee?: number | null; accord?: boolean }
export interface Source { type: string; texte: string; url?: string | null }
export interface DocumentFigure { url: string; legende?: string | null; source?: string | null }
export interface LienContenu { type: 'lieu' | 'evenement' | 'oeuvre' | 'element'; id: number; nom: unknown; url: string; role?: string | null; statut?: string; etat?: string; date_debut?: string }
export interface Completude { n1: string[]; n2: string[]; n1_complete: boolean; n2_complete: boolean }

export interface CarteElement {
  id_element: number; nom: Multi; typologie: string[]; rapport: string | null; etat: string | null; domaines: string[];
  unesco: string; inscription_nationale: boolean; description: Multi | null; photo: Photo | null; wilayas: number[]; url: string;
  role?: string | null; statut?: string; restriction?: string; updatedAt?: string; completude?: Completude;
}

/** Fiche complète (les champs privés n'arrivent que pour la modération) */
export interface Element {
  id_element: number; numero_gestionnaire?: string | null; nom: Multi; autres_noms: string[] | null; unite_etude: string;
  id_parent: number | null; typologie: string[] | null; parties_immaterielles: string[] | null; parties_materielles: string[] | null;
  domaines: string[] | null; domaine_autre: string | null; wilayas: number[] | null; communes: number[] | null;
  village: string | null; adresse: string | null; latitude: number | string | null; longitude: number | string | null;
  zones: Multi | null; inscription_nationale: boolean; annee_nationale: number | null; unesco: string; annee_unesco: number | null;
  detenteurs?: string | null; description: Multi | null; histoire: Multi | null; recits: Multi | null; periode: Multi | null;
  langues: string[] | null; transmission: Multi | null; acces_coutumier: Multi | null; communautes: Multi | null;
  praticiens: string | null; associations: string | null; etat: string | null; changements: Multi | null;
  menaces_pratique: string[] | null; menaces_transmission: string[] | null; menaces_precisions: Multi | null;
  sauvegarde: Multi | null; importances: string[] | null; importance_precisions: Multi | null; sources: Source[] | null;
  documents_figures: DocumentFigure[] | null; participation: string[] | null; consentement: string | null;
  consentement_de?: string | null; consentement_document_url?: string | null; restriction: string;
  personnes_ressources?: string | null; photos: Photo[] | null; audiovisuels: Audiovisuel[] | null; observations?: string | null;
  statut: string; publie_le: string | null; createdAt: string; updatedAt: string; url: string;
  wilayas_detail: { id: number; code: number; nom: string; nom_latin: string }[];
  communes_detail: { id: number; nom: string; nom_latin: string; daira: { id: number; nom?: string; nom_latin: string } | null; wilaya: { id: number; code: number; nom?: string; nom_latin: string } | null }[];
  parent: { id: number; nom: Multi; url: string } | null; parties: { id: number; nom: Multi; etat: string; url: string }[];
  liens: LienContenu[]; completude?: Completude;
  pre_valide_le?: string | null; pre_validation_institution?: string | null; valide_le?: string | null;
}

export interface Pagination { page: number; limit: number; total: number; pages: number }
export interface FiltresListe { q?: string; rapport?: string; domaine?: string; wilaya?: number; etat?: string; langue?: string; unesco?: string; page?: number; limit?: number; statut?: string }

const BASE = '/patrimoine-vivant';

export const patrimoineVivantService = {
  referentiel: () => httpClient.get<Referentiel>(`${BASE}/referentiel`),
  liste: (f: FiltresListe = {}) => httpClient.get<{ elements: CarteElement[]; pagination: Pagination }>(BASE, f),
  fiche: (id: number) => httpClient.get<Element>(`${BASE}/${id}`),
  parLieu: (idLieu: number) => httpClient.get<CarteElement[]>(`${BASE}/cible/lieu/${idLieu}`),
  // Modération
  listeAdmin: (f: FiltresListe = {}) => httpClient.get<{ elements: CarteElement[]; pagination: Pagination }>(`${BASE}/admin/liste`, f),
  /** Désignations de toutes les fiches (repérer les doublons à l'import) */
  nomsAdmin: () => httpClient.get<{ id_element: number; nom: unknown }[]>(`${BASE}/admin/noms`),
  ficheAdmin: (id: number) => httpClient.get<Element>(`${BASE}/admin/${id}`),
  cibles: (type: string, q: string) => httpClient.get<{ type: LienContenu['type']; id: number; nom: unknown; statut?: string; detail?: string }[]>(`${BASE}/admin/cibles`, { type, q }),
  ministere: (id: number, niveau: 1 | 2) => httpClient.get<{ niveau: number; completude: Completude; champs: { code: string; valeur: string }[] }>(`${BASE}/admin/${id}/ministere`, { niveau }),
  creer: (data: unknown): Promise<ApiResponse<{ id_element: number }>> => httpClient.post(`${BASE}/admin`, data),
  modifier: (id: number, data: unknown): Promise<ApiResponse<{ id_element: number; statut: string }>> => httpClient.put(`${BASE}/admin/${id}`, data),
  statut: (id: number, statut: string, institution?: string): Promise<ApiResponse<{ statut: string }>> => httpClient.patch(`${BASE}/admin/${id}/statut`, { statut, institution }),
  supprimer: (id: number): Promise<ApiResponse<{ id_element: number }>> => httpClient.delete(`${BASE}/admin/${id}`),
};

/**
 * Import d'un fichier de fiches (2026-12-05, demande de la responsable : préparer les fiches dans un fichier).
 * Format : { "fiches": [ {champs de la fiche} ] } ou directement un tableau. Le serveur vérifie chaque champ ;
 * chaque fiche est créée en brouillon (jamais publiée par l'import).
 */
export const IMPORT_MAX_FICHES = 50;
export function lireFichierImport(texte: string): { fiches: Record<string, unknown>[]; erreur?: 'json' | 'vide' | 'trop' | 'nom' } {
  let donnees: unknown;
  try { donnees = JSON.parse(texte.replace(/^﻿/, '')); } catch { return { fiches: [], erreur: 'json' }; }
  const liste = Array.isArray(donnees) ? donnees : (donnees as { fiches?: unknown })?.fiches;
  if (!Array.isArray(liste) || !liste.length) return { fiches: [], erreur: 'vide' };
  if (liste.length > IMPORT_MAX_FICHES) return { fiches: [], erreur: 'trop' };
  const fiches = liste.filter((f): f is Record<string, unknown> => !!f && typeof f === 'object' && !Array.isArray(f));
  if (fiches.length !== liste.length || fiches.some((f) => !nomImport(f))) return { fiches: [], erreur: 'nom' };
  // Le statut et la validation ne s'importent jamais : le serveur les ignore, on les retire aussi ici
  return {
    fiches: fiches.map((f) => {
      const copie = { ...f };
      for (const c of ['statut', 'id_element', 'id_redacteur', 'valide_le', 'pre_valide_le']) delete copie[c];
      return copie;
    }),
  };
}
/** Désignation lisible d'une fiche importée (français, sinon arabe, sinon texte seul) */
export function nomImport(f: Record<string, unknown>): string {
  const n = f.nom;
  if (typeof n === 'string') return n.trim();
  if (n && typeof n === 'object') {
    const o = n as Record<string, unknown>;
    for (const l of ['fr', 'ar', 'en']) if (typeof o[l] === 'string' && (o[l] as string).trim()) return (o[l] as string).trim();
  }
  return '';
}

/** Libellé d'une liste fermée dans la langue du site (français par défaut) */
export function lib(liste: Libelle[] | undefined, code: string | null | undefined, lang: string): string {
  if (!code) return '';
  const e = liste?.find((x) => x.code === code);
  if (!e) return code;
  return (lang.startsWith('ar') ? e.ar : lang === 'en' ? e.en : null) || e.fr;
}

/** Index du thésaurus : code complet (« rythmes.musique.ahellil ») → libellé, rapport */
export function indexThesaurus(rapports: Rapport[] = []) {
  const index = new Map<string, { libelle: Libelle; rapport: string; niveau: 'rapport' | 'categorie' | 'terme' }>();
  for (const r of rapports) {
    index.set(r.code, { libelle: r, rapport: r.code, niveau: 'rapport' });
    for (const c of r.categories) {
      index.set(`${r.code}.${c.code}`, { libelle: c, rapport: r.code, niveau: 'categorie' });
      for (const t of c.termes) index.set(`${r.code}.${c.code}.${t.code}`, { libelle: t, rapport: r.code, niveau: 'terme' });
    }
  }
  return index;
}

/** Libellé d'un code du thésaurus, ou le mot libre tel quel */
export function libTerme(index: ReturnType<typeof indexThesaurus>, code: string, lang: string): string {
  const e = index.get(code);
  return e ? lib([e.libelle], e.libelle.code, lang) : code;
}

/** Couleur de l'état de la pratique (vert : vivante ; orange : fragile ; rouge : en danger) */
export const COULEUR_ETAT: Record<string, string> = {
  expansion: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100',
  reactivation: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100',
  vivant: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100',
  regression: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100',
  denaturation: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100',
  disparition: 'bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-100',
  peril: 'bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-100',
};

/**
 * Noms des champs de la fiche du ministère (code → libellé). Mêmes intitulés que le Système descriptif ;
 * utilisés par le formulaire et la fiche imprimable.
 */
export const CHAMPS: Record<string, Libelle> = {
  NCICA: { code: 'NCICA', fr: 'Numéro d’enregistrement au CICADOC', ar: 'رقم التسجيل في المركز الوطني للجرد', en: 'CICADOC number' },
  NGEST: { code: 'NGEST', fr: 'Numéro d’inventaire de l’institution gestionnaire', ar: 'رقم الجرد لدى المؤسسة المسيّرة', en: 'Managing institution number' },
  NBCI: { code: 'NBCI', fr: 'Biens immobiliers associés', ar: 'الممتلكات العقارية المرتبطة', en: 'Associated immovable property' },
  NBCM: { code: 'NBCM', fr: 'Biens mobiliers associés', ar: 'الممتلكات المنقولة المرتبطة', en: 'Associated movable property' },
  NPCI: { code: 'NPCI', fr: 'Éléments du PCI associés', ar: 'عناصر التراث غير المادي المرتبطة', en: 'Associated ICH elements' },
  NENV: { code: 'NENV', fr: 'Environnement naturel associé', ar: 'البيئة الطبيعية المرتبطة', en: 'Associated natural environment' },
  DESI: { code: 'DESI', fr: 'Désignation', ar: 'التسمية', en: 'Designation' },
  APPL: { code: 'APPL', fr: 'Autres appellations', ar: 'تسميات أخرى', en: 'Other names' },
  ETUD: { code: 'ETUD', fr: 'Unité d’étude', ar: 'وحدة الدراسة', en: 'Unit of study' },
  ECOMP: { code: 'ECOMP', fr: 'Élément composé d’appartenance', ar: 'العنصر المركب الذي ينتمي إليه', en: 'Parent composite element' },
  TYPO: { code: 'TYPO', fr: 'Typologie', ar: 'التصنيف', en: 'Typology' },
  PARTI: { code: 'PARTI', fr: 'Parties constitutives immatérielles', ar: 'المكونات غير المادية', en: 'Intangible components' },
  PARTM: { code: 'PARTM', fr: 'Parties constitutives matérielles', ar: 'المكونات المادية', en: 'Tangible components' },
  DOM: { code: 'DOM', fr: 'Domaine (Convention UNESCO 2003)', ar: 'المجال (اتفاقية اليونسكو 2003)', en: 'Domain (UNESCO 2003 Convention)' },
  WIL: { code: 'WIL', fr: 'Wilaya', ar: 'الولاية', en: 'Wilaya' },
  DAIRA: { code: 'DAIRA', fr: 'Daïra', ar: 'الدائرة', en: 'Daïra' },
  COM: { code: 'COM', fr: 'Commune', ar: 'البلدية', en: 'Commune' },
  VILL: { code: 'VILL', fr: 'Village, quartier ou toponyme', ar: 'القرية أو الحي أو المكان', en: 'Village, district or place name' },
  ADRS: { code: 'ADRS', fr: 'Adresse postale', ar: 'العنوان البريدي', en: 'Postal address' },
  COOR: { code: 'COOR', fr: 'Coordonnées géographiques', ar: 'الإحداثيات الجغرافية', en: 'Coordinates' },
  ZONE: { code: 'ZONE', fr: 'Présence dans d’autres lieux ou zones', ar: 'التواجد في أماكن أو مناطق أخرى', en: 'Presence in other places' },
  BDDN: { code: 'BDDN', fr: 'Inscription dans la banque de données nationale', ar: 'التسجيل في بنك المعطيات الوطني', en: 'National database listing' },
  UNES: { code: 'UNES', fr: 'Inscription sur une liste de l’UNESCO', ar: 'التسجيل في قوائم اليونسكو', en: 'UNESCO listing' },
  DETEN: { code: 'DETEN', fr: 'Détenteurs (arrêté du 13 avril 2005)', ar: 'الحائزون (قرار 13 أفريل 2005)', en: 'Holders (decree of 13 April 2005)' },
  DESC: { code: 'DESC', fr: 'Description', ar: 'الوصف', en: 'Description' },
  HIST: { code: 'HIST', fr: 'Historique documenté', ar: 'التاريخ الموثق', en: 'Documented history' },
  MYTH: { code: 'HIST', fr: 'Récits, mythes et légendes', ar: 'الروايات والأساطير', en: 'Stories, myths and legends' },
  PERI: { code: '', fr: 'Quand la pratique a lieu', ar: 'متى تُمارس', en: 'When it takes place' },
  LANG: { code: 'LANG', fr: 'Langues de la pratique', ar: 'لغات الممارسة', en: 'Languages of the practice' },
  TRANS: { code: 'TRANS', fr: 'Modes d’apprentissage et de transmission', ar: 'طرق التعلم والنقل', en: 'Learning and transmission' },
  RITE: { code: 'RITE', fr: 'Pratiques coutumières régissant l’accès', ar: 'الأعراف المنظمة للوصول', en: 'Customary access rules' },
  GROUP: { code: 'GROUP', fr: 'Communauté, groupe ou individu concerné', ar: 'المجتمع أو المجموعة أو الفرد المعني', en: 'Community, group or individual' },
  PRAT: { code: 'PRAT', fr: 'Interprètes et praticiens', ar: 'المؤدون والممارسون', en: 'Performers and practitioners' },
  ASSO: { code: 'ASSO', fr: 'Associations et organisations', ar: 'الجمعيات والهيئات', en: 'Associations and organisations' },
  ETAT: { code: 'ETAT', fr: 'État de l’élément', ar: 'حالة العنصر', en: 'State of the element' },
  CHANG: { code: 'CHANG', fr: 'Processus de changement', ar: 'مسار التغير', en: 'Process of change' },
  MENP: { code: 'MENP', fr: 'Menaces sur la pratique', ar: 'التهديدات على الممارسة', en: 'Threats to the practice' },
  MENV: { code: 'MENV', fr: 'Menaces sur la transmission', ar: 'التهديدات على النقل', en: 'Threats to transmission' },
  SAUV: { code: 'SAUV', fr: 'Mesures de sauvegarde et de mise en valeur', ar: 'تدابير الصون والتثمين', en: 'Safeguarding measures' },
  JIMP: { code: 'JIMP', fr: 'Importance de l’élément', ar: 'أهمية العنصر', en: 'Significance' },
  BIBLIO: { code: 'BIBLIO', fr: 'Sources et bibliographie', ar: 'المصادر والمراجع', en: 'Sources and bibliography' },
  DOC: { code: 'DOC', fr: 'Documents figurés anciens', ar: 'الوثائق المصورة القديمة', en: 'Historical images' },
  PARCO: { code: 'PARCO', fr: 'Participation à la collecte des données', ar: 'المشاركة في جمع المعطيات', en: 'Participation in data collection' },
  CONCO: { code: 'CONCO', fr: 'Consentement à la collecte', ar: 'الموافقة على الجمع', en: 'Consent to collection' },
  RESTR: { code: 'RESTR', fr: 'Restrictions d’utilisation', ar: 'قيود الاستعمال', en: 'Usage restrictions' },
  PERES: { code: 'PERES', fr: 'Personnes ressources', ar: 'الأشخاص المرجعيون', en: 'Resource persons' },
  PHOT: { code: 'PHOT', fr: 'Photos (les 3 premières : identification)', ar: 'الصور (الثلاث الأولى للتعريف)', en: 'Photos (first 3: identification)' },
  AUDIO: { code: 'AUDIO', fr: 'Documents audio et vidéo', ar: 'الوثائق السمعية والبصرية', en: 'Audio and video' },
  OBS: { code: 'OBS', fr: 'Observations (internes)', ar: 'ملاحظات (داخلية)', en: 'Notes (internal)' },
  RFICH: { code: 'RFICH', fr: 'Rédacteur de la fiche', ar: 'محرر البطاقة', en: 'Author of the record' },
  DFICH: { code: 'DFICH', fr: 'Date de rédaction', ar: 'تاريخ التحرير', en: 'Date written' },
  INST: { code: 'INST', fr: 'Institution responsable', ar: 'المؤسسة المسؤولة', en: 'Responsible institution' },
  PVALI: { code: 'PVALI', fr: 'Pré-validation et date', ar: 'المصادقة الأولية وتاريخها', en: 'Pre-validation and date' },
  VALI: { code: 'VALI', fr: 'Validation finale et date', ar: 'المصادقة النهائية وتاريخها', en: 'Final validation and date' },
  WEB: { code: 'WEB', fr: 'Date de mise en ligne', ar: 'تاريخ النشر على الإنترنت', en: 'Date published online' },
  DMAJ: { code: 'DMAJ', fr: 'Date et rédacteur de mise à jour', ar: 'تاريخ ومحرر التحديث', en: 'Last update and editor' },
  PLAN: { code: 'PLAN', fr: 'Plan de situation', ar: 'مخطط الموقع', en: 'Location map' },
  APHOT: { code: 'APHOT', fr: 'Autres photos', ar: 'صور أخرى', en: 'Other photos' },
};
/** Nom d'un champ par sa clé (MYTH et PERI : ajouts de Tala DZ, sans code du ministère) */
export const nomChamp = (cle: string, lang: string) => {
  const e = CHAMPS[cle];
  if (!e) return cle;
  return (lang.startsWith('ar') ? e.ar : lang === 'en' ? e.en : null) || e.fr;
};
