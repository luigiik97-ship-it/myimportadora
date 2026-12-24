import { Product, VariantOption, VariantType } from '../types';
import {
  normalizeVariantTypes,
  isProductCompletelyOutOfStock,
  isOptionOutOfStock,
  getProductCoverImage,
  getVariantPrimaryImage,
} from './variantHelpers';

export interface CrossSellAutoMatch {
  product: Product;
  score: number;
  reason: string;
  displayImage: string;
  matchedSelectedOptions?: Record<string, string>;
  matchedVariantName?: string;
}

export interface CrossSellRecommendationCard {
  product: Product;
  displayImage: string;
  matchedSelectedOptions?: Record<string, string>;
  matchedVariantName?: string;
  isManual: boolean;
  score: number;
  reason: string;
}

export interface CrossSellRecommendationsResult {
  items: Product[];
  cards: CrossSellRecommendationCard[];
  manualItems: Product[];
  autoItems: Product[];
  autoMatches: CrossSellAutoMatch[];
}

const COLOR_SYNONYMS: Record<string, string[]> = {
  dorado: ['dorado', 'dorada', 'dorados', 'doradas', 'oro', 'gold', 'golden'],
  plateado: ['plateado', 'plateada', 'plateados', 'plateadas', 'plata', 'silver', 'cromado', 'inox'],
  rosa: ['rosa', 'rosado', 'rosada', 'rose', 'rosegold', 'fucsia', 'pink', 'salmon'],
  negro: ['negro', 'negra', 'negros', 'negras', 'black', 'onix', 'oscuro'],
  blanco: ['blanco', 'blanca', 'blancos', 'blancas', 'white', 'perla', 'nacar', 'marfil'],
  rojo: ['rojo', 'roja', 'rojos', 'rojas', 'red', 'bordo', 'bordeaux', 'rubi', 'carmesi'],
  azul: ['azul', 'azules', 'blue', 'marino', 'zafiro', 'francia'],
  celeste: ['celeste', 'celestes', 'turquesa', 'aqua', 'cyan', 'cielo'],
  verde: ['verde', 'verdes', 'green', 'esmeralda', 'menta', 'oliva'],
  violeta: ['violeta', 'violetas', 'lila', 'morado', 'morada', 'purpura', 'purple', 'amatista'],
  amarillo: ['amarillo', 'amarilla', 'amarillos', 'amarillas', 'yellow', 'mostaza'],
  naranja: ['naranja', 'naranjas', 'orange', 'coral'],
  marron: ['marron', 'marrones', 'cafe', 'bronce', 'cobre', 'beige', 'camel', 'crudo', 'arena'],
  gris: ['gris', 'grises', 'grey', 'gray', 'grafito', 'plomo'],
  multicolor: ['multicolor', 'arcoiris', 'combinado', 'combinada'],
};

const COLOR_TOKEN_TO_CANONICAL: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  Object.entries(COLOR_SYNONYMS).forEach(([canonical, list]) => {
    list.forEach((word) => {
      map[word] = canonical;
    });
  });
  return map;
})();

const JEWELRY_TYPES: Record<string, string[]> = {
  cadena: [
    'cadena', 'cadenas', 'cubana', 'cubanas', 'collar', 'collares',
    'gargantilla', 'gargantillas', 'choker', 'rosario', 'soga',
    'tourbillon', 'figaro', 'eslabon', 'eslabones', 'singapur', 'veneciana',
  ],
  pulsera: [
    'pulsera', 'pulseras', 'esclava', 'esclavas', 'brazalete', 'brazaletes',
    'tobillera', 'tobilleras',
  ],
  dije: [
    'dije', 'dijes', 'colgante', 'colgantes', 'medalla', 'medallas',
  ],
  anillo: [
    'anillo', 'anillos', 'alianza', 'alianzas', 'sello',
  ],
  aro: [
    'aro', 'aros', 'arito', 'aritos', 'argolla', 'argollas',
    'abridor', 'abridores', 'pendiente', 'pendientes', 'earcuff', 'piercing', 'piercings',
  ],
  conjunto: [
    'conjunto', 'conjuntos',
  ],
};

const DOMAIN_CLUSTERS: Record<string, string[]> = {
  jewelry: [
    'bijou', 'bijuteria', 'bijouterie', 'joyas', 'joyeria', 'accesorios', 'cubanas',
    'cadenas', 'pulseras', 'anillos', 'aros', 'aritos', 'dijes', 'collares',
    'gargantillas', 'acero', 'quirurgico', 'enchapado', 'strass', 'plata', 'oro',
    'relojes', 'esclavas', 'tobilleras',
  ],
  toys: [
    'juguetes', 'jugueteria', 'peluches', 'munecos', 'figuras', 'llaveros',
    'coleccionables', 'regalos', 'regaleria', 'ninos', 'infantil', 'novedades',
    'libreria', 'escolar', 'juegos',
    'bricks', 'brick', 'bloques', 'bloque', 'lego', 'armar', 'armables',
    'construccion', 'didactico', 'didacticos',
  ],
  beauty: [
    'perfumes', 'perfumeria', 'belleza', 'maquillaje', 'cosmetica',
    'skincare', 'cuidado', 'fragancias',
  ],
  tech: [
    'tecnologia', 'electronica', 'celulares', 'audio', 'gaming', 'auriculares',
    'fundas', 'cargadores', 'cables',
  ],
  home_textil: [
    'textil', 'indumentaria', 'ropa', 'hogar', 'bazar', 'deco', 'decoracion',
    'mates', 'termos', 'botellas', 'vasos', 'tazas',
  ],
};

const GENERIC_STOP_WORDS = new Set([
  'de', 'del', 'la', 'las', 'el', 'los', 'un', 'una', 'unos', 'unas',
  'con', 'sin', 'por', 'para', 'en', 'al', 'y', 'o', 'x', 'a', 'e', 'u',
  'cm', 'mm', 'gr', 'ml', 'kg', 'lt', 'unidad', 'unidades', 'unid', 'uds',
  'set', 'pack', 'combo', 'kit', 'promo', 'oferta', 'nuevo', 'nueva', 'nuevos',
  'premium', 'original', 'calidad', 'importado', 'importada', 'mayorista', 'minorista',
  'opcion', 'opciones', 'modelo', 'modelos', 'color', 'colores', 'diseno', 'disenos',
  'talle', 'talles', 'tamano', 'tamanos', 'medida', 'medidas', 'variante', 'variantes',
  'chico', 'chica', 'chicos', 'chicas', 'pequeno', 'pequena', 'mediano', 'mediana',
  'grande', 'grandes', 'gigante', 'mini', 'maxi', 'extra', 'xxl', 'unico', 'unica',
  'estandar', 'clasico', 'clasica', 'basico', 'basica', 'surtido', 'surtidos', 'surtida',
  'varios', 'varias', 'tipo', 'estilo', 'forma', 'caja', 'bolsa', 'blister', 'bolsita',
  'peluche', 'peluches', 'juguete', 'juguetes', 'muneco', 'munecos', 'muneca', 'munecas',
  'figura', 'figuras', 'llavero', 'llaveros', 'regalo', 'regalos', 'nino', 'ninos',
  'nina', 'ninas', 'bebe', 'bebes', 'infantil', 'coleccion', 'coleccionable',
  'bijuteria', 'bijouterie', 'joya', 'joyas', 'joyeria', 'accesorio', 'accesorios',
  'bano', 'banado', 'banada', 'enchapado', 'enchapada', 'quirurgico', 'quirurgica',
  'inoxidable', 'fantasia', 'mujer', 'hombre', 'unisex', 'dama', 'caballero',
  'largo', 'larga', 'corto', 'corta', 'fino', 'fina', 'grueso', 'gruesa', 'ancho', 'ancha',
  'perfume', 'perfumes', 'textil', 'tecnologia', 'hogar', 'bazar', 'producto', 'articulo',
  'default', 'normal', 'simple', 'doble', 'triple', 'full', 'pro', 'plus', 'max', 'super',
]);

const GENERIC_OPTION_NAMES = new Set([
  'opcion 1', 'opcion 2', 'opcion 3', 'opcion 4',
  'unico', 'unica', 'estandar', 'default', 'normal', 'surtido', 'surtidos', 'varios',
  'chico', 'chica', 'mediano', 'mediana', 'grande', 'gigante', 'mini', 'maxi',
  'xl', 'xxl', 'xxxl', 'xs', 's', 'm', 'l',
]);

export function normalizeSearchText(raw?: string | null): string {
  if (!raw) return '';
  return String(raw)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeRelatedIdList(raw: unknown, excludeSelfId?: string): string[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = raw.split(',').map((s) => s.trim());
    }
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of list) {
    const id = String(entry ?? '').trim();
    if (!id) continue;
    if (excludeSelfId && id === excludeSelfId) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

function tokenize(text: string): string[] {
  const norm = normalizeSearchText(text);
  if (!norm) return [];
  return norm.split(' ').filter(Boolean);
}

function extractColorKeys(text: string): Set<string> {
  const colors = new Set<string>();
  const norm = normalizeSearchText(text);
  if (!norm) return colors;
  if (norm.includes('oro rosa') || norm.includes('rose gold')) {
    colors.add('rosa');
  }
  if (norm.includes('acero blanco')) {
    colors.add('plateado');
  }
  const tokens = norm.split(' ');
  for (const token of tokens) {
    const canonical = COLOR_TOKEN_TO_CANONICAL[token];
    if (canonical) colors.add(canonical);
  }
  // Treat plain "acero" / "acero quirurgico" as plateado only when no other finish color is specified
  if (colors.size === 0 && (tokens.includes('acero') || tokens.includes('quirurgico'))) {
    colors.add('plateado');
  }
  return colors;
}

function extractJewelryTypes(product: Product): Set<string> {
  const types = new Set<string>();
  const tokens = tokenize(`${product.category || ''} ${product.subcategory || ''} ${product.title || ''}`);
  for (const token of tokens) {
    for (const [jType, keywords] of Object.entries(JEWELRY_TYPES)) {
      if (keywords.includes(token)) {
        types.add(jType);
      }
    }
  }
  return types;
}

function detectDomainClusters(product: Product): Set<string> {
  const clusters = new Set<string>();
  const tokens = tokenize(`${product.category || ''} ${product.subcategory || ''} ${product.title || ''}`);
  for (const token of tokens) {
    for (const [cluster, keywords] of Object.entries(DOMAIN_CLUSTERS)) {
      if (keywords.includes(token)) {
        clusters.add(cluster);
      }
    }
  }
  return clusters;
}

function extractSubjectTokens(text: string): Set<string> {
  const result = new Set<string>();
  const tokens = tokenize(text);
  for (const token of tokens) {
    if (token.length < 3) continue;
    if (/^\d+$/.test(token)) continue;
    if (/^\d+(cm|mm|gr|kg|ml|lt|mts|u|unid|unids)$/.test(token)) continue;
    if (GENERIC_STOP_WORDS.has(token)) continue;
    if (COLOR_TOKEN_TO_CANONICAL[token]) continue;
    let isJewelryWord = false;
    for (const kwList of Object.values(JEWELRY_TYPES)) {
      if (kwList.includes(token)) {
        isJewelryWord = true;
        break;
      }
    }
    if (isJewelryWord) continue;
    result.add(token);
  }
  return result;
}

function isSizeOrGenericVariantValue(raw: string): boolean {
  const norm = normalizeSearchText(raw);
  if (!norm) return true;
  if (GENERIC_OPTION_NAMES.has(norm)) return true;
  // Pure numeric / dimension values like "50cm", "45 cm", "6mm", "18", "12 unids"
  if (/^\d+(\s+\d+)?\s*(cm|mm|m|mts|gr|g|kg|ml|l|lt|unid|u|unids|pz|pzs|x\s*\d+)?$/.test(norm)) {
    return true;
  }
  // Explicit size labels like "talle m", "talle 18", "largo 50cm", "medida 20"
  if (/^(talle|talla|medida|tamano|largo|ancho|grosor|n|nro|numero)\s+[a-z0-9]+(\s*(cm|mm))?$/.test(norm)) {
    return true;
  }
  // Numbered generic placeholders like "opcion 1", "variante 2", "set 3"
  if (/^(opcion|variante|set|pack|combo)\s*\d+$/.test(norm)) {
    return true;
  }
  return false;
}

function isSizeOnlyVariantTypeName(vtName: string): boolean {
  const norm = normalizeSearchText(vtName);
  if (!norm) return false;
  return (
    (norm.includes('tamano') ||
      norm.includes('medida') ||
      norm.includes('talle') ||
      norm.includes('talla') ||
      norm.includes('largo') ||
      norm.includes('grosor') ||
      norm.includes('ancho')) &&
    !norm.includes('color') &&
    !norm.includes('modelo') &&
    !norm.includes('diseno') &&
    !norm.includes('personaje')
  );
}

interface ActiveVariantSignals {
  hasRelevantVariant: boolean;
  values: string[];
  phrases: string[];
  colors: Set<string>;
  subjects: Set<string>;
}

function extractActiveVariantSignals(
  product: Product,
  selectedOptions?: Record<string, string>
): ActiveVariantSignals {
  const empty: ActiveVariantSignals = {
    hasRelevantVariant: false,
    values: [],
    phrases: [],
    colors: new Set<string>(),
    subjects: new Set<string>(),
  };
  if (!selectedOptions) return empty;
  const vTypes = normalizeVariantTypes(product);
  if (vTypes.length === 0) return empty;

  const values: string[] = [];
  const phrases: string[] = [];
  const colors = new Set<string>();
  const subjects = new Set<string>();
  const seenNorm = new Set<string>();

  for (const vt of vTypes) {
    const val = selectedOptions[vt.id] || selectedOptions[vt.name];
    if (!val) continue;
    const trimmed = String(val).trim();
    const norm = normalizeSearchText(trimmed);
    if (!norm || seenNorm.has(norm)) continue;

    const valColors = extractColorKeys(trimmed);
    const valSubjects = extractSubjectTokens(trimmed);

    // Ignore pure size / dimension / generic placeholders unless they explicitly carry a color or character/model token
    if (isSizeOrGenericVariantValue(trimmed) && valColors.size === 0 && valSubjects.size === 0) {
      continue;
    }
    if (isSizeOnlyVariantTypeName(vt.name) && valColors.size === 0 && valSubjects.size === 0) {
      continue;
    }

    seenNorm.add(norm);
    values.push(trimmed);
    if (norm.length >= 2) {
      phrases.push(norm);
    }
    valColors.forEach((c) => colors.add(c));
    valSubjects.forEach((s) => subjects.add(s));
  }

  return {
    hasRelevantVariant: colors.size > 0 || subjects.size > 0 || phrases.length > 0,
    values,
    phrases,
    colors,
    subjects,
  };
}

interface CandidateVariantMatch {
  compatible: boolean;
  matchScore: number;
  displayImage: string;
  matchedSelectedOptions?: Record<string, string>;
  matchedVariantName?: string;
  matchReason: string;
}

function getOptionFirstImage(opt: VariantOption): string | undefined {
  if (!Array.isArray(opt.images)) return undefined;
  return opt.images.find((img) => typeof img === 'string' && img.trim().length > 0)?.trim();
}

function setsIntersect(a: Set<string>, b: Set<string>): string[] {
  const shared: string[] = [];
  a.forEach((item) => {
    if (b.has(item)) shared.push(item);
  });
  return shared;
}

/**
 * Resolves whether a candidate product shares the active variant of the open product
 * and picks the exact compatible in-stock variant option + its image (falling back to cover only if the variant has no image).
 */
function matchCandidateToActiveVariant(
  cand: Product,
  signals: ActiveVariantSignals
): CandidateVariantMatch {
  const coverImage = getProductCoverImage(cand) || (cand.images && cand.images[0]) || '';

  if (!signals.hasRelevantVariant) {
    return {
      compatible: true,
      matchScore: 0,
      displayImage: coverImage,
      matchReason: '',
    };
  }

  const candVariantTypes: VariantType[] = normalizeVariantTypes(cand);

  // Track whether the candidate defines color or subject/model axes across ALL its options (including out-of-stock)
  // so we never falsely fall back to title if the candidate DOES have that variant axis but the matching option is missing or out of stock.
  let candHasAnyColorVariants = false;
  let candHasAnySubjectVariants = false;

  interface BestOptMatch {
    vt: VariantType;
    opt: VariantOption;
    score: number;
    reason: string;
    firstImage?: string;
  }

  let bestOptMatch: BestOptMatch | null = null;

  for (const vt of candVariantTypes) {
    for (const opt of vt.options || []) {
      if (!opt?.name) continue;
      const optColors = extractColorKeys(opt.name);
      const optSubjects = extractSubjectTokens(opt.name);
      if (optColors.size > 0) candHasAnyColorVariants = true;
      if (optSubjects.size > 0) candHasAnySubjectVariants = true;

      // Never match an out-of-stock option on the candidate!
      if (isOptionOutOfStock(cand, opt, vt.id)) continue;

      const optNorm = normalizeSearchText(opt.name);
      if (!optNorm) continue;

      const sharedSubjects = setsIntersect(signals.subjects, optSubjects);
      const sharedColors = setsIntersect(signals.colors, optColors);
      const exactPhraseMatch = signals.phrases.includes(optNorm);

      // If active signals require a color AND this option specifies a different color only, reject option match
      if (signals.colors.size > 0 && optColors.size > 0 && sharedColors.length === 0) {
        continue;
      }

      let optScore = 0;
      let optReason = '';

      if (exactPhraseMatch) {
        optScore += 120;
        optReason = `Variante ${opt.name}`;
      }

      if (sharedSubjects.length > 0) {
        optScore += 105 + Math.min(25, (sharedSubjects.length - 1) * 15);
        if (!optReason) optReason = `Coincide con "${sharedSubjects[0]}"`;
      } else {
        // Substring phrase match for non-color model/character names (e.g. "pikachu" inside "pikachu dormido")
        const phraseMatch = signals.phrases.find(
          (p) =>
            p.length >= 4 &&
            !COLOR_TOKEN_TO_CANONICAL[p] &&
            (optNorm.includes(p) || (optNorm.length >= 4 && p.includes(optNorm)))
        );
        if (phraseMatch) {
          optScore += 92;
          if (!optReason) optReason = `Coincide con "${phraseMatch}"`;
        }
      }

      if (sharedColors.length > 0) {
        // Pure single-color match ranks slightly above multi-color options
        const isPureColor = optColors.size === sharedColors.length;
        optScore += isPureColor ? 98 : 84;
        if (!optReason) optReason = `Tono ${sharedColors[0]}`;
      }

      if (optScore > 0) {
        const firstImage = getOptionFirstImage(opt);
        // Prefer matching option that actually has a dedicated variant photo
        const tieBreakScore = optScore + (firstImage ? 4 : 0);
        if (
          !bestOptMatch ||
          tieBreakScore > bestOptMatch.score + (bestOptMatch.firstImage ? 4 : 0)
        ) {
          bestOptMatch = {
            vt,
            opt,
            score: optScore,
            reason: optReason,
            firstImage,
          };
        }
      }
    }
  }

  if (bestOptMatch) {
    const matchedSelectedOptions: Record<string, string> = {
      [bestOptMatch.vt.id]: bestOptMatch.opt.name,
      [bestOptMatch.vt.name]: bestOptMatch.opt.name,
    };
    const resolvedVariantImage =
      bestOptMatch.firstImage ||
      getVariantPrimaryImage(cand, matchedSelectedOptions, bestOptMatch.vt.id) ||
      coverImage;

    return {
      compatible: true,
      matchScore: bestOptMatch.score,
      displayImage: resolvedVariantImage,
      matchedSelectedOptions,
      matchedVariantName: bestOptMatch.opt.name,
      matchReason: bestOptMatch.reason,
    };
  }

  // Step 2: Candidate had NO matching in-stock variant option.
  // Check if candidate is a single-color / single-character publication whose title/subcategory directly matches
  // (ONLY when candidate doesn't contradict via its own variant axis!).
  const candTitleSub = `${cand.title || ''} ${cand.subcategory || ''}`;
  const candTitleNorm = normalizeSearchText(candTitleSub);
  const candTitleColors = extractColorKeys(candTitleSub);
  const candTitleSubjects = extractSubjectTokens(candTitleSub);

  let titleMatchScore = 0;
  let titleReason = '';

  // Subject/character/model match in title (e.g. "Peluche Pikachu Gigante 60cm" with no character variants)
  if (!candHasAnySubjectVariants && signals.subjects.size > 0) {
    const sharedTitleSubjects = setsIntersect(signals.subjects, candTitleSubjects);
    if (sharedTitleSubjects.length > 0) {
      titleMatchScore += 95 + Math.min(25, (sharedTitleSubjects.length - 1) * 15);
      titleReason = `Coincide con "${sharedTitleSubjects[0]}"`;
    }
  }

  // Non-color phrase match in title
  if (titleMatchScore === 0 && !candHasAnySubjectVariants) {
    const matchedPhrase = signals.phrases.find(
      (p) => p.length >= 4 && !COLOR_TOKEN_TO_CANONICAL[p] && candTitleNorm.includes(p)
    );
    if (matchedPhrase) {
      titleMatchScore += 84;
      titleReason = `Coincide con "${matchedPhrase}"`;
    }
  }

  // Color match in title (ONLY if candidate does NOT have a color variant axis whose matching option was missing/out-of-stock)
  if (!candHasAnyColorVariants && signals.colors.size > 0) {
    const sharedTitleColors = setsIntersect(signals.colors, candTitleColors);
    if (sharedTitleColors.length > 0) {
      titleMatchScore += 82;
      if (!titleReason) titleReason = `Tono ${sharedTitleColors[0]}`;
    }
  }

  // Guard: If active signal explicitly specifies a color and candidate's title specifies a conflicting color only, reject
  if (
    titleMatchScore > 0 &&
    signals.colors.size > 0 &&
    candTitleColors.size > 0 &&
    setsIntersect(signals.colors, candTitleColors).length === 0
  ) {
    titleMatchScore = 0;
  }

  if (titleMatchScore > 0) {
    return {
      compatible: true,
      matchScore: titleMatchScore,
      displayImage: coverImage,
      matchReason: titleReason,
    };
  }

  return {
    compatible: false,
    matchScore: 0,
    displayImage: coverImage,
    matchReason: '',
  };
}

/**
 * When no active variant is selected on the open product, if the open product's title itself
 * strongly indicates a color or character (e.g. "Cadena Dorada" without variants), still prefer
 * the matching variant photo on a multi-variant candidate when available.
 */
function resolveBestDisplayForNoActiveVariant(
  cand: Product,
  sourceTitleColors: Set<string>,
  sourceTitleSubjects: Set<string>,
  sourceIsJewelry: boolean,
  candIsJewelry: boolean
): { displayImage: string; matchedSelectedOptions?: Record<string, string>; matchedVariantName?: string } {
  const coverImage = getProductCoverImage(cand) || (cand.images && cand.images[0]) || '';
  if (sourceTitleColors.size === 0 && sourceTitleSubjects.size === 0) {
    return { displayImage: coverImage };
  }

  const signals: ActiveVariantSignals = {
    hasRelevantVariant: true,
    values: [],
    phrases: [],
    colors: sourceIsJewelry && candIsJewelry ? sourceTitleColors : new Set<string>(),
    subjects: sourceTitleSubjects,
  };
  if (signals.colors.size === 0 && signals.subjects.size === 0) {
    return { displayImage: coverImage };
  }

  const match = matchCandidateToActiveVariant(cand, signals);
  if (match.compatible && match.matchedSelectedOptions) {
    return {
      displayImage: match.displayImage,
      matchedSelectedOptions: match.matchedSelectedOptions,
      matchedVariantName: match.matchedVariantName,
    };
  }
  return { displayImage: coverImage };
}

function getInStockVariantOptionNames(product: Product): string[] {
  const vTypes = normalizeVariantTypes(product);
  if (vTypes.length === 0) return [];
  const names: string[] = [];
  const seen = new Set<string>();
  for (const vt of vTypes) {
    for (const opt of vt.options || []) {
      if (!opt?.name) continue;
      if (isOptionOutOfStock(product, opt, vt.id)) continue;
      const trimmed = opt.name.trim();
      const key = trimmed.toLowerCase();
      if (trimmed && !seen.has(key)) {
        seen.add(key);
        names.push(trimmed);
      }
    }
  }
  return names;
}

const BRICKS_KEYWORDS = new Set(['brick', 'bricks', 'lego', 'bloques', 'bloque']);

function isBricksProduct(product: Partial<Product>): boolean {
  const tokens = tokenize(`${product.category || ''} ${product.subcategory || ''} ${product.title || ''}`);
  return tokens.some((t) => BRICKS_KEYWORDS.has(t));
}

function isSameCategoryFamily(source: Partial<Product>, cand: Product): boolean {
  const sourceCat = normalizeSearchText(source.category);
  const sourceSub = normalizeSearchText(source.subcategory);
  const candCat = normalizeSearchText(cand.category);
  const candSub = normalizeSearchText(cand.subcategory);

  if (sourceCat && candCat && sourceCat === candCat) return true;
  if (sourceCat && candSub && sourceCat === candSub) return true;
  if (sourceSub && candCat && sourceSub === candCat) return true;
  if (sourceSub && candSub && sourceSub === candSub) return true;
  if (isBricksProduct(source) && isBricksProduct(cand)) return true;
  return false;
}

export function getAddToPurchaseRecommendations(params: {
  product: Partial<Product> & { id?: string; title?: string; category?: string };
  allProducts: Product[];
  selectedOptions?: Record<string, string>;
  maxItems?: number;
  maxAutoPreview?: number;
}): CrossSellRecommendationsResult {
  const { product, allProducts, selectedOptions, maxItems = 12, maxAutoPreview = 12 } = params;

  const selfId = product?.id ? String(product.id).trim() : '';
  const safeAll = Array.isArray(allProducts) ? allProducts : [];

  // Index available, non-deleted, in-stock products (deduped by id)
  const productById = new Map<string, Product>();
  const eligibleCatalog: Product[] = [];
  for (const p of safeAll) {
    if (!p || !p.id) continue;
    if (p.id === selfId) continue;
    if (p.id.startsWith('__system_') || p.category === '__system__') continue;
    if (productById.has(p.id)) continue;
    if (isProductCompletelyOutOfStock(p)) continue;
    productById.set(p.id, p);
    eligibleCatalog.push(p);
  }

  // Build source signals
  const sourceProduct = product as Product;
  const sourceCatNorm = normalizeSearchText(sourceProduct.category);
  const sourceSubNorm = normalizeSearchText(sourceProduct.subcategory);
  const sourceClusters = detectDomainClusters(sourceProduct);
  const sourceJewelryTypes = extractJewelryTypes(sourceProduct);
  const sourceIsJewelry = sourceClusters.has('jewelry') || sourceJewelryTypes.size > 0;
  const sourceIsToys = sourceClusters.has('toys');

  const activeSignals = extractActiveVariantSignals(sourceProduct, selectedOptions);

  const sourceTitleSubjects = extractSubjectTokens(
    `${sourceProduct.title || ''} ${sourceProduct.subcategory || ''}`
  );
  const sourceTitleColors = extractColorKeys(
    `${sourceProduct.title || ''} ${sourceProduct.subcategory || ''}`
  );

  // 1. Manual related items ALWAYS go first.
  // When an active relevant variant is selected on the open product, manuals MUST share that variant
  // (using the compatible variant's image) and are omitted if they have no compatible in-stock option.
  const manualIds = sanitizeRelatedIdList(product?.manualRelatedIds, selfId);
  const manualIdSet = new Set<string>();
  const manualCards: CrossSellRecommendationCard[] = [];

  for (const mId of manualIds) {
    const found = productById.get(mId);
    if (!found) continue;
    if (manualIdSet.has(found.id)) continue;

    if (activeSignals.hasRelevantVariant) {
      const variantMatch = matchCandidateToActiveVariant(found, activeSignals);
      if (!variantMatch.compatible) {
        // Omit manual item when it has no compatible in-stock option for the active variant
        continue;
      }
      manualIdSet.add(found.id);
      manualCards.push({
        product: found,
        displayImage: variantMatch.displayImage,
        matchedSelectedOptions: variantMatch.matchedSelectedOptions,
        matchedVariantName: variantMatch.matchedVariantName,
        isManual: true,
        score: 10000 + variantMatch.matchScore,
        reason: variantMatch.matchReason || 'Manual compatible',
      });
    } else {
      const candClusters = detectDomainClusters(found);
      const candIsJewelry = candClusters.has('jewelry') || extractJewelryTypes(found).size > 0;
      const visual = resolveBestDisplayForNoActiveVariant(
        found,
        sourceTitleColors,
        sourceTitleSubjects,
        sourceIsJewelry,
        candIsJewelry
      );
      manualIdSet.add(found.id);
      manualCards.push({
        product: found,
        displayImage: visual.displayImage,
        matchedSelectedOptions: visual.matchedSelectedOptions,
        matchedVariantName: visual.matchedVariantName,
        isManual: true,
        score: 10000,
        reason: 'Manual',
      });
    }
  }

  // 2. Excluded IDs apply to automatic recommendations
  const excludedSet = new Set(sanitizeRelatedIdList(product?.excludedRelatedIds, selfId));

  // Score every eligible automatic candidate
  const scored: CrossSellAutoMatch[] = [];

  for (const cand of eligibleCatalog) {
    if (manualIdSet.has(cand.id)) continue;
    if (excludedSet.has(cand.id)) continue;

    const candCatNorm = normalizeSearchText(cand.category);
    const candSubNorm = normalizeSearchText(cand.subcategory);
    const candClusters = detectDomainClusters(cand);
    const candJewelryTypes = extractJewelryTypes(cand);
    const candIsJewelry = candClusters.has('jewelry') || candJewelryTypes.size > 0;

    // When an active relevant variant is selected, automatic candidates MUST share that variant!
    let variantMatch: CandidateVariantMatch | null = null;
    if (activeSignals.hasRelevantVariant) {
      variantMatch = matchCandidateToActiveVariant(cand, activeSignals);
      if (!variantMatch.compatible) {
        continue;
      }
    }

    const candInStockVariantsJoined = getInStockVariantOptionNames(cand).join(' ');
    const candColors = new Set<string>([
      ...extractColorKeys(`${cand.title || ''} ${cand.subcategory || ''}`),
      ...extractColorKeys(candInStockVariantsJoined),
    ]);
    const candSubjects = new Set<string>([
      ...extractSubjectTokens(`${cand.title || ''} ${cand.subcategory || ''}`),
      ...extractSubjectTokens(candInStockVariantsJoined),
    ]);

    let relationScore = 0;
    let primaryReason = '';

    // --- A. Active Variant Compatibility Score ---
    if (variantMatch && activeSignals.hasRelevantVariant) {
      relationScore += variantMatch.matchScore;
      primaryReason = variantMatch.matchReason;

      // Extra synergy for complementary jewelry pieces in the matching finish (e.g., Cadena Plateada -> Pulsera / Dije / Anillo Plateado)
      if (sourceIsJewelry && candIsJewelry && activeSignals.colors.size > 0) {
        const sameJewelryType = setsIntersect(sourceJewelryTypes, candJewelryTypes).length > 0;
        const complementaryJewelry =
          sourceJewelryTypes.size > 0 && candJewelryTypes.size > 0 && !sameJewelryType;
        relationScore += complementaryJewelry ? 58 : 30;
        const matchedColorLabel = Array.from(activeSignals.colors)[0];
        if (complementaryJewelry && matchedColorLabel) {
          primaryReason = `Combina en ${matchedColorLabel}`;
        }
      }
    }

    // --- B. Title / Character / Theme relationship (works with AND without selected variant!) ---
    const sharedTitleSubjects = setsIntersect(sourceTitleSubjects, candSubjects);
    if (sharedTitleSubjects.length > 0) {
      const baseTitleSubjectScore = sourceIsToys ? 86 : 64;
      relationScore += baseTitleSubjectScore + Math.min(30, (sharedTitleSubjects.length - 1) * 18);
      if (!primaryReason) {
        primaryReason = `Misma temática (${sharedTitleSubjects[0]})`;
      }
    }

    // Title color match when no variant color is active (e.g. product without variants like "Cadena Dorada")
    if (!activeSignals.hasRelevantVariant && sourceTitleColors.size > 0 && sourceIsJewelry && candIsJewelry) {
      const sharedTitleColors = setsIntersect(sourceTitleColors, candColors);
      if (sharedTitleColors.length > 0) {
        const sameJewelryType = setsIntersect(sourceJewelryTypes, candJewelryTypes).length > 0;
        const complementaryJewelry =
          sourceJewelryTypes.size > 0 && candJewelryTypes.size > 0 && !sameJewelryType;
        relationScore += complementaryJewelry ? 46 : 28;
        if (!primaryReason) {
          primaryReason = complementaryJewelry
            ? `Combina en ${sharedTitleColors[0]}`
            : `Tono ${sharedTitleColors[0]}`;
        }
      }
    }

    // --- C. Category & Complementary Category Affinity ---
    const sameCategory = isSameCategoryFamily(sourceProduct, cand);
    const sameSubcategory = Boolean(sourceSubNorm && candSubNorm && sourceSubNorm === candSubNorm);
    const sharedClusters = setsIntersect(sourceClusters, candClusters);

    if (sourceIsJewelry && candIsJewelry) {
      const sameJewelryType = setsIntersect(sourceJewelryTypes, candJewelryTypes).length > 0;
      const complementaryJewelry =
        sourceJewelryTypes.size > 0 && candJewelryTypes.size > 0 && !sameJewelryType;
      if (complementaryJewelry) {
        relationScore += 42;
        if (!primaryReason) primaryReason = 'Complemento de joyería';
      } else if (sameCategory) {
        relationScore += 36;
        if (!primaryReason) primaryReason = 'Misma categoría';
      } else {
        relationScore += 28;
        if (!primaryReason) primaryReason = 'Categoría complementaria';
      }
    } else if (sameCategory) {
      relationScore += 48;
      if (!primaryReason) primaryReason = 'Misma categoría';
    } else if (sharedClusters.length > 0) {
      relationScore += 28;
      if (!primaryReason) primaryReason = 'Categoría complementaria';
    }

    if (sameSubcategory) {
      relationScore += 20;
      if (!primaryReason) primaryReason = 'Misma subcategoría';
    }

    // --- D. Popularity / Best Sellers ---
    let popularityScore = 0;
    if (cand.isBestSeller) {
      popularityScore += 18;
    }
    const sold = Number(cand.soldCount || 0);
    if (sold > 0) {
      popularityScore += Math.min(16, Math.log10(sold + 1) * 6);
    }
    if ((cand.rating || 0) >= 4.7) {
      popularityScore += 2;
    }

    if (!primaryReason) {
      primaryReason = cand.isBestSeller ? 'Más vendido' : 'Destacado del catálogo';
    }

    const visual =
      variantMatch && activeSignals.hasRelevantVariant
        ? {
            displayImage: variantMatch.displayImage,
            matchedSelectedOptions: variantMatch.matchedSelectedOptions,
            matchedVariantName: variantMatch.matchedVariantName,
          }
        : resolveBestDisplayForNoActiveVariant(
            cand,
            sourceTitleColors,
            sourceTitleSubjects,
            sourceIsJewelry,
            candIsJewelry
          );

    scored.push({
      product: cand,
      score: relationScore + popularityScore,
      reason: primaryReason,
      displayImage: visual.displayImage,
      matchedSelectedOptions: visual.matchedSelectedOptions,
      matchedVariantName: visual.matchedVariantName,
    });
  }

  const sortScoredMatches = (list: CrossSellAutoMatch[]) => {
    list.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const aBest = a.product.isBestSeller ? 1 : 0;
      const bBest = b.product.isBestSeller ? 1 : 0;
      if (bBest !== aBest) return bBest - aBest;
      const aSold = Number(a.product.soldCount || 0);
      const bSold = Number(b.product.soldCount || 0);
      if (bSold !== aSold) return bSold - aSold;
      const aRating = Number(a.product.rating || 0);
      const bRating = Number(b.product.rating || 0);
      if (bRating !== aRating) return bRating - aRating;
      return a.product.id.localeCompare(b.product.id);
    });
  };

  // Deterministic base relevance sort so the automatic pool keeps the most relevant compatible candidates
  sortScoredMatches(scored);

  const seedKey = selfId || sourceProduct.title || 'default-seed';

  // Stable pseudo-random shuffle seeded strictly by the open product ID, applied ONLY to automatic items
  const compatibleAutoMatches = stableSeededShuffle(
    scored.slice(0, maxAutoPreview),
    seedKey
  );

  const compatibleAutoCards: CrossSellRecommendationCard[] = compatibleAutoMatches.map((m) => ({
    product: m.product,
    displayImage: m.displayImage,
    matchedSelectedOptions: m.matchedSelectedOptions,
    matchedVariantName: m.matchedVariantName,
    isManual: false,
    score: m.score,
    reason: m.reason,
  }));

  // Track already selected compatible items (manuals + compatible autos) to guarantee zero duplicates
  const primaryCards: CrossSellRecommendationCard[] = [...manualCards, ...compatibleAutoCards];
  const usedIds = new Set<string>(primaryCards.map((c) => c.product.id));

  const fallbackCards: CrossSellRecommendationCard[] = [];
  const fallbackAutoMatches: CrossSellAutoMatch[] = [];

  // Fill remaining slots (up to maxItems / maxAutoPreview) with same-category products (including Bricks) using normal cover image
  const targetPoolSize = Math.max(maxItems, maxAutoPreview);
  if (primaryCards.length < targetPoolSize) {
    // 1. Any remaining same-category manual items first (normal cover image, no duplicates)
    for (const mId of manualIds) {
      if (primaryCards.length + fallbackCards.length >= targetPoolSize) break;
      const found = productById.get(mId);
      if (!found || usedIds.has(found.id)) continue;
      if (!isSameCategoryFamily(sourceProduct, found)) continue;
      const normalCover = getProductCoverImage(found) || (found.images && found.images[0]) || '';
      usedIds.add(found.id);
      fallbackCards.push({
        product: found,
        displayImage: normalCover,
        matchedSelectedOptions: undefined,
        matchedVariantName: undefined,
        isManual: true,
        score: 10000,
        reason: 'Manual (respaldo categoría)',
      });
    }

    // 2. Remaining same-category automatic items (including Bricks across category/subcategory/title)
    const remainingAutoSlots = Math.max(
      0,
      targetPoolSize - (primaryCards.length + fallbackCards.length)
    );
    if (remainingAutoSlots > 0) {
      const sameCategoryCandidates: CrossSellAutoMatch[] = [];
      for (const cand of eligibleCatalog) {
        if (usedIds.has(cand.id)) continue;
        if (excludedSet.has(cand.id)) continue;
        if (!isSameCategoryFamily(sourceProduct, cand)) continue;

        const candSubNorm = normalizeSearchText(cand.subcategory);
        const sameSubcategory = Boolean(sourceSubNorm && candSubNorm && sourceSubNorm === candSubNorm);
        const candJewelryTypes = extractJewelryTypes(cand);
        const sameJewelryType = setsIntersect(sourceJewelryTypes, candJewelryTypes).length > 0;
        const complementaryJewelry =
          sourceIsJewelry && sourceJewelryTypes.size > 0 && candJewelryTypes.size > 0 && !sameJewelryType;

        let fallbackScore = 48;
        if (complementaryJewelry) fallbackScore += 12;
        if (sameSubcategory) fallbackScore += 20;
        if (cand.isBestSeller) fallbackScore += 18;
        const sold = Number(cand.soldCount || 0);
        if (sold > 0) fallbackScore += Math.min(16, Math.log10(sold + 1) * 6);
        if ((cand.rating || 0) >= 4.7) fallbackScore += 2;

        const normalCover = getProductCoverImage(cand) || (cand.images && cand.images[0]) || '';
        sameCategoryCandidates.push({
          product: cand,
          score: fallbackScore,
          reason: sameSubcategory ? 'Misma subcategoría' : 'Misma categoría',
          displayImage: normalCover,
          matchedSelectedOptions: undefined,
          matchedVariantName: undefined,
        });
      }

      sortScoredMatches(sameCategoryCandidates);
      const shuffledFallback = stableSeededShuffle(
        sameCategoryCandidates.slice(0, Math.max(remainingAutoSlots, maxAutoPreview)),
        `${seedKey}::category-fallback`
      );

      for (const m of shuffledFallback) {
        if (usedIds.has(m.product.id)) continue;
        usedIds.add(m.product.id);
        fallbackAutoMatches.push(m);
        fallbackCards.push({
          product: m.product,
          displayImage: m.displayImage,
          matchedSelectedOptions: undefined,
          matchedVariantName: undefined,
          isManual: false,
          score: m.score,
          reason: m.reason,
        });
        if (primaryCards.length + fallbackCards.length >= targetPoolSize) break;
      }
    }

    // 3. Guaranteed non-empty safety net: if still empty after variant + same-category (e.g. single-product category),
    // fill with complementary cluster or general in-stock catalog products (normal cover image, no duplicates).
    if (primaryCards.length + fallbackCards.length === 0 && eligibleCatalog.length > 0) {
      const safetyCandidates: CrossSellAutoMatch[] = [];
      for (const cand of eligibleCatalog) {
        if (usedIds.has(cand.id)) continue;
        if (excludedSet.has(cand.id)) continue;

        const candClusters = detectDomainClusters(cand);
        const sharedClusters = setsIntersect(sourceClusters, candClusters);
        let safetyScore = sharedClusters.length > 0 ? 32 : 10;
        if (cand.isBestSeller) safetyScore += 18;
        const sold = Number(cand.soldCount || 0);
        if (sold > 0) safetyScore += Math.min(16, Math.log10(sold + 1) * 6);
        if ((cand.rating || 0) >= 4.7) safetyScore += 2;

        const normalCover = getProductCoverImage(cand) || (cand.images && cand.images[0]) || '';
        safetyCandidates.push({
          product: cand,
          score: safetyScore,
          reason: sharedClusters.length > 0 ? 'Categoría complementaria' : 'Destacado del catálogo',
          displayImage: normalCover,
          matchedSelectedOptions: undefined,
          matchedVariantName: undefined,
        });
      }

      // If literally all other in-stock products were in excludedSet, still ensure non-empty
      if (safetyCandidates.length === 0) {
        for (const cand of eligibleCatalog) {
          if (usedIds.has(cand.id)) continue;
          const normalCover = getProductCoverImage(cand) || (cand.images && cand.images[0]) || '';
          safetyCandidates.push({
            product: cand,
            score: (cand.isBestSeller ? 18 : 0) + Number(cand.soldCount || 0),
            reason: 'Destacado del catálogo',
            displayImage: normalCover,
            matchedSelectedOptions: undefined,
            matchedVariantName: undefined,
          });
        }
      }

      sortScoredMatches(safetyCandidates);
      const shuffledSafety = stableSeededShuffle(
        safetyCandidates.slice(0, targetPoolSize),
        `${seedKey}::catalog-safety`
      );

      for (const m of shuffledSafety) {
        if (usedIds.has(m.product.id)) continue;
        usedIds.add(m.product.id);
        fallbackAutoMatches.push(m);
        fallbackCards.push({
          product: m.product,
          displayImage: m.displayImage,
          matchedSelectedOptions: undefined,
          matchedVariantName: undefined,
          isManual: false,
          score: m.score,
          reason: m.reason,
        });
        if (primaryCards.length + fallbackCards.length >= targetPoolSize) break;
      }
    }
  }

  const autoMatches = [...compatibleAutoMatches, ...fallbackAutoMatches].slice(0, maxAutoPreview);
  const combinedCards = [...primaryCards, ...fallbackCards].slice(0, maxItems);
  const manualItems = combinedCards.filter((c) => c.isManual).map((c) => c.product);
  const autoItems = autoMatches.map((m) => m.product);
  const items = combinedCards.map((c) => c.product);

  return {
    items,
    cards: combinedCards,
    manualItems,
    autoItems,
    autoMatches,
  };
}

function hashSeedString(seedStr: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function stableSeededShuffle<T>(items: T[], seedStr: string): T[] {
  if (items.length <= 1) return [...items];
  const copy = [...items];
  let state = hashSeedString(seedStr || 'default-seed');
  const nextRand = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}
