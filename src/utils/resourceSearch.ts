// Import directory resource, event, and category types for unified search ranking
import { CategoryType, CommunityEvent, ResourceItem } from '../types';
import { CATEGORIES, CATEGORY_LABELS, COMMUNITY_EVENTS, COMMUNITY_RESOURCES } from '../data/mockData';

// Stopwords ignored when tokenizing visitor search queries and conversational phrases
const SEARCH_STOPWORDS = new Set([
  'a', 'an', 'the', 'for', 'and', 'or', 'in', 'on', 'at', 'to', 'of', 'with',
  'from', 'by', 'near', 'me', 'my', 'we', 'i', 'you', 'they', 'them', 'their',
  'find', 'get', 'need', 'looking', 'where', 'when', 'who', 'what', 'which',
  'how', 'is', 'are', 'was', 'were', 'be', 'do', 'does', 'did', 'can', 'could',
  'would', 'should', 'have', 'has', 'had', 'if', 'there', 'here', 'this', 'that',
  'these', 'those', 'any', 'some', 'about', 'around', 'please', 'tell', 'show'
]);

// Generic civic intent and geography modifiers that should not qualify an unrelated match alone
const GENERIC_QUERY_MODIFIERS = new Set([
  'assistance', 'help', 'aid', 'support', 'program', 'programs',
  'service', 'services', 'resource', 'resources', 'center', 'centers',
  'office', 'desk', 'agency', 'organization', 'organizations', 'info',
  'information', 'local', 'community', 'public', 'neighbor', 'neighbors',
  'free', 'low', 'cost', 'affordable', 'cheap', 'inexpensive', 'subsidized',
  'forsyth', 'cumming', 'county', 'georgia', 'ga', 'north', 'south', 'east', 'west'
]);

// Primary category-browse stems that legitimately represent an entire category bucket
const BROAD_CATEGORY_TERMS: Record<CategoryType, Set<string>> = {
  all: new Set(),
  food: new Set(['food']),
  housing: new Set(['housing']),
  healthcare: new Set(['health', 'healthcare', 'medical']),
  schools: new Set(['school', 'education']),
  repairs: new Set(['repair', 'maintenance']),
  childcare: new Set(['childcare', 'daycare']),
  sports: new Set(['sport', 'recreation']),
  dining: new Set(['dining', 'restaurant', 'eatery']),
  workforce: new Set(['workforce', 'employment', 'job']),
  seniors: new Set(['senior', 'elderly']),
  'youth-family': new Set(['youth', 'family']),
  disability: new Set(['disability', 'disabled', 'accessibility']),
  animals: new Set(['animal', 'pet']),
  veterans: new Set(['veteran', 'military']),
  transportation: new Set(['transportation', 'transit']),
  legal: new Set(['legal']),
  'legal-crisis': new Set(['legal', 'crisis']),
  emergency: new Set(['emergency', 'disaster']),
  recovery: new Set(['recovery']),
  'tax-finance': new Set(['tax', 'financial', 'finance'])
};

// Map everyday search words and common misspellings to civic category IDs for suggestions/fallbacks
const CATEGORY_ALIASES: Array<{ category: CategoryType; terms: string[] }> = [
  {
    category: 'dining',
    terms: [
      'restaurant', 'restaurants', 'resturant', 'resturants', 'restuarant', 'restuarants',
      'dining', 'dine', 'diner', 'eat out', 'eatery', 'eateries', 'cafe', 'bistro',
      'lunch', 'dinner', 'breakfast', 'brunch', 'takeout', 'pizza', 'tacos', 'burger', 'bbq', 'steak'
    ]
  },
  {
    category: 'food',
    terms: [
      'food', 'pantry', 'pantries', 'grocery', 'groceries', 'meal', 'meals', 'hunger',
      'hungry', 'snap', 'ebt', 'food stamps', 'produce', 'formula', 'soup kitchen', 'food bank'
    ]
  },
  {
    category: 'housing',
    terms: [
      'housing', 'house', 'home', 'rent', 'rental', 'eviction', 'shelter', 'homeless',
      'utility', 'utilities', 'electric', 'electricity', 'power bill', 'water bill', 'gas bill',
      'sawnee', 'liheap', 'mortgage', 'deposit', 'heating'
    ]
  },
  {
    category: 'healthcare',
    terms: [
      'health', 'healthcare', 'clinic', 'clinics', 'doctor', 'doctors', 'medical',
      'medicine', 'medication', 'prescription', 'rx', 'pharmacy', 'dental', 'dentist',
      'teeth', 'tooth', 'toothache', 'mental health', 'therapy', 'counseling', 'therapist',
      'medicaid', 'peachcare', 'uninsured', 'vision', 'eye', 'glasses', 'checkup', 'vaccine'
    ]
  },
  {
    category: 'schools',
    terms: [
      'school', 'schools', 'education', 'college', 'university', 'elementary', 'middle',
      'high school', 'prek', 'pre-k', 'preschool', 'head start', 'ung', 'lanier tech',
      'diploma', 'tutoring', 'scholarship', 'hope grant', 'dual language'
    ]
  },
  {
    category: 'repairs',
    terms: [
      'repair', 'repairs', 'fix', 'auto', 'car', 'vehicle', 'mechanic', 'brake', 'brakes',
      'oil change', 'tire', 'plumbing', 'plumber', 'pipe', 'leak', 'hvac',
      'air conditioning', 'ac', 'heater', 'furnace', 'roof', 'roofing', 'handyman', 'appliance',
      'electrical', 'electrician'
    ]
  },
  {
    category: 'childcare',
    terms: [
      'childcare', 'daycare', 'day care', 'baby', 'infant', 'toddler', 'babysitter',
      'afterschool', 'after school', 'caps', 'nursery', 'ymca care'
    ]
  },
  {
    category: 'sports',
    terms: [
      'sport', 'sports', 'park', 'parks', 'recreation', 'swim', 'swimming', 'pool',
      'aquatic', 'lake', 'lanier', 'hike', 'hiking', 'trail', 'trails', 'playground',
      'gym', 'fitness', 'basketball', 'soccer', 'baseball', 'tennis', 'pickleball'
    ]
  },
  {
    category: 'workforce',
    terms: [
      'job', 'jobs', 'work', 'career', 'employment', 'unemployment', 'resume', 'interview',
      'library', 'libraries', 'books', 'computer', 'wifi', 'printing', 'ged', 'esl', 'english class'
    ]
  },
  {
    category: 'seniors',
    terms: [
      'senior', 'seniors', 'elderly', 'older adult', 'aging', 'meals on wheels',
      'medicare', 'caregiver', 'retirement', 'nursing home', 'assisted living'
    ]
  },
  {
    category: 'youth-family',
    terms: [
      'youth', 'teen', 'teens', 'family', 'families', 'kids', 'children', 'diaper',
      'diapers', 'mentoring', 'boys and girls', 'parenting', 'foster', 'adoption'
    ]
  },
  {
    category: 'disability',
    terms: [
      'disability', 'disabilities', 'disabled', 'wheelchair', 'accessible', 'accessibility',
      'autism', 'special needs', 'special olympics', 'blind', 'deaf', 'hearing', 'speech therapy',
      'adaptive', 'mobility aid'
    ]
  },
  {
    category: 'animals',
    terms: [
      'animal', 'animals', 'pet', 'pets', 'dog', 'dogs', 'cat', 'cats', 'puppy', 'kitten',
      'vet', 'veterinary', 'humane society', 'parc', 'spay', 'neuter', 'rabies', 'microchip', 'pet food'
    ]
  },
  {
    category: 'veterans',
    terms: [
      'veteran', 'veterans', 'va', 'military', 'army', 'navy', 'marines', 'air force',
      'vfw', 'legion', 'ptsd', 'gi bill', 'service member'
    ]
  },
  {
    category: 'transportation',
    terms: [
      'transport', 'transportation', 'bus', 'ride', 'rides', 'transit', 'dial-a-ride',
      'shuttle', 'van', 'commute', 'mobility', 'carpool', 'wheelchair van'
    ]
  },
  {
    category: 'legal',
    terms: [
      'legal', 'lawyer', 'lawyers', 'attorney', 'court', 'courthouse', 'pro se',
      'divorce', 'custody', 'child support', 'wills', 'notary', 'mediation', 'immigration'
    ]
  },
  {
    category: 'emergency',
    terms: [
      'emergency', 'emergencies', 'disaster', 'storm', 'tornado', 'weather', 'fire',
      'smoke alarm', 'red cross', 'ema', 'gema', 'flood', '911', 'first aid',
      'crisis', '988', '211', 'suicide', 'hotline', 'helpline', 'urgent', '24/7'
    ]
  },
  {
    category: 'youth-family',
    terms: [
      'abuse', 'domestic violence', 'haven', 'safe house', 'family haven', 'assault'
    ]
  },
  {
    category: 'recovery',
    terms: [
      'recovery', 'addiction', 'sober', 'sobriety', 'rehab', 'detox', 'alcohol', 'aa',
      'na', 'narcotics', 'substance', 'opioid', 'narcan', 'naloxone', 'peer support'
    ]
  },
  {
    category: 'tax-finance',
    terms: [
      'tax', 'taxes', 'irs', 'aarp', 'vita', 'refund', 'finance', 'financial',
      'budget', 'credit', 'debt', 'bankruptcy', 'eitc', 'money'
    ]
  }
];

// Tightly scoped synonym expansions ensuring everyday terms do not create unrelated matches
const WORD_SYNONYMS: Record<string, string[]> = {
  cheap: ['affordable', 'free', 'sliding scale', 'subsidized', 'low cost'],
  inexpensive: ['affordable', 'free', 'sliding scale', 'subsidized'],
  affordable: ['free', 'sliding scale', 'subsidized', 'cheap'],
  free: ['no cost', 'complimentary', 'sliding scale'],
  spanish: ['espanol', 'bilingual', 'hispanic'],
  espanol: ['spanish', 'bilingual'],
  kids: ['children', 'youth', 'child', 'childcare', 'pediatric'],
  kid: ['child', 'youth', 'children', 'childcare'],
  children: ['youth', 'kids', 'child', 'pediatric', 'family'],
  car: ['auto', 'automotive', 'vehicle'],
  auto: ['car', 'automotive', 'vehicle'],
  vehicle: ['auto', 'automotive', 'car'],
  mechanic: ['auto', 'automotive', 'brake', 'transmission', 'diagnostic'],
  appliance: ['appliances', 'refrigerator', 'dishwasher'],
  appliances: ['appliance', 'refrigerator', 'dishwasher'],
  tooth: ['dental', 'dentist', 'oral'],
  teeth: ['dental', 'dentist', 'oral'],
  dentist: ['dental', 'teeth', 'oral'],
  doctor: ['clinic', 'medical', 'health', 'physician'],
  medicine: ['prescription', 'pharmacy', 'medication', 'rx'],
  bill: ['utility', 'utilities', 'electric', 'water', 'liheap'],
  bills: ['utility', 'utilities', 'electric', 'water', 'liheap'],
  eat: ['food', 'meal', 'meals', 'dining', 'restaurant', 'pantry'],
  hungry: ['food', 'pantry', 'groceries', 'meal', 'meals'],
  ride: ['transit', 'transportation', 'van', 'bus', 'shuttle'],
  bus: ['transit', 'transportation', 'dial-a-ride', 'access forsyth'],
  house: ['housing', 'rent', 'shelter'],
  apt: ['housing', 'apartment', 'rent'],
  apartment: ['housing', 'rent', 'eviction'],
  fix: ['repair', 'repairs', 'maintenance'],
  broken: ['repair', 'repairs', 'maintenance'],
  vet: ['veterinary', 'veteran', 'animal', 'pet'],
  job: ['workforce', 'career', 'employment', 'resume'],
  work: ['workforce', 'job', 'career', 'employment'],
  old: ['senior', 'seniors', 'elderly', 'aging'],
  elderly: ['senior', 'seniors', 'aging', 'meals on wheels'],
  sick: ['clinic', 'medical', 'health', 'urgent care']
};

// Normalize common English plural forms into singular stems without over-stemming short or irregular nouns
export function singularizeWord(word: string): string {
  const w = word.toLowerCase().trim();
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) {
    return `${w.slice(0, -3)}y`;
  }
  if (/(ches|shes|xes|zes|sses)$/.test(w) && w.length > 4) {
    return w.slice(0, -2);
  }
  if (w.endsWith('s') && !/(ss|us|is|ous)$/.test(w)) {
    return w.slice(0, -1);
  }
  return w;
}

// Compute optimal string alignment (Damerau-Levenshtein) distance between two lowercase strings
export function damerauDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  // Allocate a (m + 1) x (n + 1) dynamic programming matrix
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      // Treat a single adjacent letter transposition as edit cost 1 (e.g. restuarant -> restaurant)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

// Normalize text into lowercase alphanumeric words with spaces (stripping apostrophes cleanly)
function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Extract lowercase alphanumeric word tokens while preventing short hyphenated prefixes (e.g. "re-employment")
// from polluting exact standalone word lookups like "re"
function extractWords(text: string): string[] {
  const cleaned = text.toLowerCase().replace(/['’]/g, '');
  if (!cleaned.trim()) return [];

  const tokens: string[] = [];
  const rawSegments = cleaned.split(/[^a-z0-9-]+/).filter(Boolean);

  for (const segment of rawSegments) {
    if (!segment.includes('-')) {
      tokens.push(segment);
      continue;
    }

    const parts = segment.split('-').filter(Boolean);
    if (parts.length === 0) continue;

    const joined = parts.join('');
    if (joined) {
      tokens.push(joined);
    }

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      // Preserve meaningful multi-char words or numeric tokens, but skip 1-2 char hyphen prefixes like "re-" / "e-"
      if (part.length >= 3 || /^\d+$/.test(part) || (i > 0 && part.length >= 2)) {
        tokens.push(part);
      }
    }
  }

  return tokens;
}

// Check if two individual normalized words match strictly or as singular/plural forms
function wordsMatchExactOrStem(fieldWord: string, tokenWord: string): boolean {
  if (fieldWord === tokenWord) return true;
  if (fieldWord.length >= 3 && tokenWord.length >= 3) {
    return singularizeWord(fieldWord) === singularizeWord(tokenWord);
  }
  return false;
}

// Check if a contiguous sequence of query words appears in a field word array (with plural/singular support)
function findPhraseMatch(fieldWords: string[], phraseWords: string[]): { matched: boolean; atStart: boolean } {
  if (phraseWords.length === 0 || fieldWords.length < phraseWords.length) {
    return { matched: false, atStart: false };
  }

  for (let i = 0; i <= fieldWords.length - phraseWords.length; i++) {
    let allEqual = true;
    for (let j = 0; j < phraseWords.length; j++) {
      if (!wordsMatchExactOrStem(fieldWords[i + j], phraseWords[j])) {
        allEqual = false;
        break;
      }
    }
    if (allEqual) {
      return { matched: true, atStart: i === 0 };
    }
  }

  return { matched: false, atStart: false };
}

interface FuzzyMatchOptions {
  minPrefixLen?: number;
  minPrefixCoverage?: number;
  allowFuzzy?: boolean;
}

// Check if a single query token matches target words directly (including plural/singular), by prefix, or bounded typo
export function fuzzyTokenMatches(
  _textLower: string,
  words: string[],
  token: string,
  options: FuzzyMatchOptions = {}
): 'exact' | 'prefix' | 'fuzzy' | null {
  const cleanToken = normalizeSearchText(token);
  if (!cleanToken || words.length === 0) return null;
  const tokenStem = singularizeWord(cleanToken);
  const minPrefixLen = options.minPrefixLen ?? 4;
  const minPrefixCoverage = options.minPrefixCoverage ?? 0;
  const allowFuzzy = options.allowFuzzy !== false;

  // 1. Word-level exact or singular/plural match (prevents substring false positives like "car" -> "care")
  for (const word of words) {
    if (word === cleanToken || (word.length >= 3 && cleanToken.length >= 3 && singularizeWord(word) === tokenStem)) {
      return 'exact';
    }
  }

  // 2. Word-prefix match with configurable minimum length & word-coverage ratio
  if (cleanToken.length >= minPrefixLen) {
    for (const word of words) {
      if (word.startsWith(cleanToken)) {
        const coverage = word.length > 0 ? cleanToken.length / word.length : 0;
        if (cleanToken.length >= 5 || coverage >= minPrefixCoverage) {
          return 'prefix';
        }
      }
    }
  }

  // 3. Strict bounded typo tolerance: 1 edit for >= 5 chars, 2 edits ONLY for >= 10 chars with matching 2-char start
  if (allowFuzzy && cleanToken.length >= 5) {
    const allowTwoEdits = cleanToken.length >= 10;
    const maxDist = allowTwoEdits ? 2 : 1;

    for (const word of words) {
      if (word.length < 4) continue;
      const wordStem = singularizeWord(word);
      const candidates: Array<[string, string]> = [
        [cleanToken, word],
        [tokenStem, wordStem]
      ];

      for (const [a, b] of candidates) {
        if (a.length < 5 || b.length < 4) continue;
        const lenDiff = Math.abs(a.length - b.length);
        if (lenDiff > (allowTwoEdits ? 1 : maxDist)) continue;
        if (a[0] !== b[0]) continue;
        if (allowTwoEdits && a.length >= 10 && b.length >= 10 && a[1] !== b[1]) continue;

        const dist = damerauDistance(a, b);
        const allowedForPair = a.length >= 10 && b.length >= 10 ? 2 : 1;
        if (dist <= allowedForPair) {
          return 'fuzzy';
        }
      }
    }
  }

  return null;
}

// Resolve civic categories hinted by a query (only using strict word/stem matching plus broad terms)
export function inferMatchingCategories(query: string): CategoryType[] {
  const qLower = normalizeSearchText(query);
  if (!qLower) return [];

  const tokens = extractWords(qLower).filter(t => !SEARCH_STOPWORDS.has(t));
  const matchedCategories = new Set<CategoryType>();

  for (const group of CATEGORY_ALIASES) {
    for (const term of group.terms) {
      if (term.includes(' ')) {
        const termWords = extractWords(term);
        if (findPhraseMatch(extractWords(qLower), termWords).matched) {
          matchedCategories.add(group.category);
          break;
        }
        continue;
      }

      const termStem = singularizeWord(term);
      for (const token of tokens) {
        const tokenStem = singularizeWord(token);
        if (
          token === term ||
          tokenStem === termStem ||
          (token.length >= 5 && term.length >= 5 && token[0] === term[0] && Math.abs(token.length - term.length) <= 1 && damerauDistance(token, term) <= 1)
        ) {
          matchedCategories.add(group.category);
          break;
        }
      }
    }
  }

  return Array.from(matchedCategories);
}

// Determine whether a token genuinely represents or cleanly prefixes the primary civic category itself
function isBroadCategoryMatch(category: CategoryType, token: string): 'exact' | 'prefix' | null {
  const broadSet = BROAD_CATEGORY_TERMS[category];
  if (!broadSet || broadSet.size === 0) return null;
  const stem = singularizeWord(token);
  if (broadSet.has(token) || broadSet.has(stem)) {
    return 'exact';
  }
  if (token.length >= 3) {
    for (const term of broadSet) {
      if (term.startsWith(token)) {
        return 'prefix';
      }
    }
  }
  return null;
}

// Structured field bundle shared by both community resource scoring and community event scoring
interface SearchableFields {
  title: string;
  category: CategoryType;
  categoryLabel: string;
  primaryFields: string[];
  secondaryFields: string[];
  metaFields: string[];
  isEmergency?: boolean;
  isVerified?: boolean;
}

type FieldHitKind = 'exact' | 'prefix' | 'fuzzy';

interface TokenEvaluation {
  token: string;
  matched: boolean;
  matchedInCoreContent: boolean;
  matchedInAnyContent: boolean;
  isDirectContentHit: boolean;
  inTitle: boolean;
  inPrimary: boolean;
  inSecondary: boolean;
  bestWeight: number;
  breadthBonus: number;
}

// Look up curated synonyms matching core descriptive fields without matching boilerplate metadata
function findBestSynonymHit(
  token: string,
  titleWords: string[],
  primaryWords: string[],
  secondaryWords: string[]
): { tier: 'title' | 'primary' | 'secondary' | null; weight: number } {
  const stem = singularizeWord(token);
  const synList = Array.from(new Set([...(WORD_SYNONYMS[token] || []), ...(WORD_SYNONYMS[stem] || [])]));
  if (synList.length === 0) return { tier: null, weight: 0 };

  let bestTier: 'title' | 'primary' | 'secondary' | null = null;
  let bestWeight = 0;

  for (const syn of synList) {
    const synWords = extractWords(syn);
    if (synWords.length === 0) continue;

    if (synWords.length > 1) {
      if (findPhraseMatch(titleWords, synWords).matched && bestWeight < 160) {
        bestTier = 'title';
        bestWeight = 160;
      } else if (findPhraseMatch(primaryWords, synWords).matched && bestWeight < 130) {
        bestTier = 'primary';
        bestWeight = 130;
      } else if (findPhraseMatch(secondaryWords, synWords).matched && bestWeight < 90) {
        bestTier = 'secondary';
        bestWeight = 90;
      }
      continue;
    }

    const synToken = synWords[0];
    const titleHit = titleWords.some(w => wordsMatchExactOrStem(w, synToken));
    if (titleHit && bestWeight < 160) {
      bestTier = 'title';
      bestWeight = 160;
      continue;
    }

    const primaryHit = primaryWords.some(w => wordsMatchExactOrStem(w, synToken));
    if (primaryHit && bestWeight < 130) {
      bestTier = 'primary';
      bestWeight = 130;
      continue;
    }

    const secondaryHit = secondaryWords.some(w => wordsMatchExactOrStem(w, synToken));
    if (secondaryHit && bestWeight < 90) {
      bestTier = 'secondary';
      bestWeight = 90;
    }
  }

  return { tier: bestTier, weight: bestWeight };
}

// Compute a hierarchical, deterministic relevance score for either a ResourceItem or a CommunityEvent
function scoreSearchableItem(fields: SearchableFields, query: string): number {
  const qNorm = normalizeSearchText(query);
  if (!qNorm) return 1;

  const titleNorm = normalizeSearchText(fields.title);
  const titleWords = extractWords(fields.title);
  const categoryLabelWords = extractWords(fields.categoryLabel || '');
  const primaryText = fields.primaryFields.join(' ');
  const secondaryText = fields.secondaryFields.join(' ');
  const metaText = fields.metaFields.join(' ');
  const primaryWords = extractWords(primaryText);
  const secondaryWords = extractWords(secondaryText);
  const metaWords = extractWords(metaText);

  const rawQueryWords = extractWords(qNorm);
  if (rawQueryWords.length === 0) return 0;

  const filteredTokens = rawQueryWords.filter(t => !SEARCH_STOPWORDS.has(t));
  const activeTokens = filteredTokens.length > 0 ? filteredTokens : rawQueryWords;
  const isMultiWord = activeTokens.length > 1;

  // Evaluate every active query token independently against title, primary, secondary, metadata, broad category, and synonyms
  const evaluations: TokenEvaluation[] = activeTokens.map((token) => {
    // Title allows 3+ char prefixes cleanly; primary & secondary require higher coverage on short prefixes
    // so accidental stems like "rest" -> "restraining" / "restrained" never pollute restaurant searches
    const titleHit: FieldHitKind | null = fuzzyTokenMatches(titleNorm, titleWords, token, {
      minPrefixLen: 3,
      minPrefixCoverage: token.length === 3 ? 0.45 : 0.35
    });
    const primaryHit: FieldHitKind | null = fuzzyTokenMatches(primaryText, primaryWords, token, {
      minPrefixLen: 4,
      minPrefixCoverage: 0.48
    });
    const secondaryHit: FieldHitKind | null = fuzzyTokenMatches(secondaryText, secondaryWords, token, {
      minPrefixLen: 5,
      minPrefixCoverage: 0.5
    });
    // Paperwork/eligibility/intake metadata only accepts exact word/stem matches (never weak prefixes/typos)
    const metaHit: FieldHitKind | null = fuzzyTokenMatches(metaText, metaWords, token, {
      minPrefixLen: 99,
      allowFuzzy: false
    });

    let bestWeight = 0;
    let inTitle = false;
    let inPrimary = false;
    let inSecondary = false;
    let isDirectContentHit = false;
    let matchedInCoreContent = false;
    let matchedInAnyContent = false;
    let fieldsHit = 0;

    if (titleHit) {
      matchedInCoreContent = true;
      matchedInAnyContent = true;
      inTitle = true;
      fieldsHit += 1;
      if (titleHit === 'exact') {
        isDirectContentHit = true;
        bestWeight = Math.max(bestWeight, 360);
      } else if (titleHit === 'prefix') {
        isDirectContentHit = true;
        bestWeight = Math.max(bestWeight, 270);
      } else {
        bestWeight = Math.max(bestWeight, 110);
      }
    }

    if (primaryHit) {
      matchedInCoreContent = true;
      matchedInAnyContent = true;
      inPrimary = true;
      fieldsHit += 1;
      if (primaryHit === 'exact') {
        isDirectContentHit = true;
        bestWeight = Math.max(bestWeight, 240);
      } else if (primaryHit === 'prefix') {
        isDirectContentHit = true;
        bestWeight = Math.max(bestWeight, 180);
      } else {
        bestWeight = Math.max(bestWeight, 90);
      }
    }

    if (secondaryHit) {
      matchedInCoreContent = true;
      matchedInAnyContent = true;
      inSecondary = true;
      fieldsHit += 1;
      if (secondaryHit === 'exact') {
        isDirectContentHit = true;
        bestWeight = Math.max(bestWeight, 140);
      } else if (secondaryHit === 'prefix') {
        isDirectContentHit = true;
        bestWeight = Math.max(bestWeight, 110);
      } else {
        bestWeight = Math.max(bestWeight, 55);
      }
    }

    // Only check curated synonyms against core descriptive fields (never paperwork/intake boilerplate)
    if (!isDirectContentHit) {
      const synHit = findBestSynonymHit(token, titleWords, primaryWords, secondaryWords);
      if (synHit.tier) {
        matchedInCoreContent = true;
        matchedInAnyContent = true;
        if (synHit.tier === 'title') inTitle = true;
        else if (synHit.tier === 'primary') inPrimary = true;
        else inSecondary = true;
        bestWeight = Math.max(bestWeight, synHit.weight);
      }
    }

    // Broad category / category label counts when token genuinely names or unambiguously prefixes the category
    const categoryLabelHit = fuzzyTokenMatches(fields.categoryLabel.toLowerCase(), categoryLabelWords, token, {
      minPrefixLen: 3,
      minPrefixCoverage: 0.25,
      allowFuzzy: false
    });
    const broadCatKind = isBroadCategoryMatch(fields.category, token) || categoryLabelHit;
    const broadCatHit = Boolean(broadCatKind);
    if (broadCatHit) {
      bestWeight = Math.max(bestWeight, broadCatKind === 'exact' ? 85 : 65);
    }

    // Paperwork/eligibility metadata counts for exact direct hits in single-word lookups (e.g. "Medicaid")
    // never qualifying weak prefixes or unrelated multi-word subjects
    if (!matchedInCoreContent && metaHit === 'exact') {
      matchedInAnyContent = true;
      bestWeight = Math.max(bestWeight, 50);
    }

    const matched = matchedInCoreContent || broadCatHit || (!isMultiWord && matchedInAnyContent);
    const breadthBonus = fieldsHit > 1 ? Math.min(40, (fieldsHit - 1) * 20) : 0;

    return {
      token,
      matched,
      matchedInCoreContent,
      matchedInAnyContent,
      isDirectContentHit,
      inTitle,
      inPrimary,
      inSecondary,
      bestWeight,
      breadthBonus
    };
  });

  const matchedEvals = evaluations.filter(e => e.matched);
  const matchedCount = matchedEvals.length;
  if (matchedCount === 0) return 0;

  const coreMatchedCount = evaluations.filter(e => e.matchedInCoreContent).length;

  // Enforce strict query meaningfulness rules so weak incidental or boilerplate matches are excluded
  if (!isMultiWord) {
    const single = evaluations[0];
    if (!single.matched) return 0;
  } else {
    const specificEvals = evaluations.filter(e => {
      const stem = singularizeWord(e.token);
      return !GENERIC_QUERY_MODIFIERS.has(e.token) && !GENERIC_QUERY_MODIFIERS.has(stem);
    });
    const missedSpecific = specificEvals.filter(e => !e.matched);

    // Every specific subject token must match in core content or broad category
    if (specificEvals.length === 0) {
      if (matchedCount < activeTokens.length && coreMatchedCount === 0) return 0;
    } else if (specificEvals.length <= 2) {
      if (missedSpecific.length > 0) return 0;
    } else {
      const minRequiredSpecific = Math.ceil(specificEvals.length * 0.67);
      const matchedSpecificCount = specificEvals.length - missedSpecific.length;
      if (matchedSpecificCount < minRequiredSpecific || coreMatchedCount < 2) {
        return 0;
      }
    }

    if (specificEvals.length > 0 && specificEvals.every(e => !e.matchedInCoreContent && !isBroadCategoryMatch(fields.category, e.token))) {
      return 0;
    }
  }

  // Compute strict hierarchical Tier Base so weaker tiers can never outscore stronger tiers
  let tierBase = 0;

  // Tier 1: Exact Full Title Match (normalized exact or single-word stem equality)
  const isExactTitle =
    titleNorm === qNorm ||
    (titleWords.length === rawQueryWords.length &&
      titleWords.every((w, idx) => wordsMatchExactOrStem(w, rawQueryWords[idx])));

  if (isExactTitle) {
    tierBase = 10000;
  } else {
    const rawPhraseTitle = findPhraseMatch(titleWords, rawQueryWords);
    const activePhraseTitle = findPhraseMatch(titleWords, activeTokens);
    const titlePhrase = rawPhraseTitle.matched ? rawPhraseTitle : activePhraseTitle;

    const rawPhrasePrimary = findPhraseMatch(primaryWords, rawQueryWords);
    const activePhrasePrimary = findPhraseMatch(primaryWords, activeTokens);
    const primaryPhrase = rawPhrasePrimary.matched ? rawPhrasePrimary : activePhrasePrimary;

    const rawPhraseSecondary = findPhraseMatch(secondaryWords, rawQueryWords);
    const activePhraseSecondary = findPhraseMatch(secondaryWords, activeTokens);
    const secondaryPhrase = rawPhraseSecondary.matched ? rawPhraseSecondary : activePhraseSecondary;

    const allMatched = matchedCount === activeTokens.length;
    const allDirectInTitle = evaluations.every(e => e.inTitle && e.isDirectContentHit);
    const allInTitle = evaluations.every(e => e.inTitle);
    const allInTitleOrPrimary = evaluations.every(e => e.inTitle || e.inPrimary);
    const allInTitlePrimaryOrCategory = evaluations.every(
      e => e.inTitle || e.inPrimary || Boolean(isBroadCategoryMatch(fields.category, e.token))
    );

    if (isMultiWord) {
      if (titlePhrase.matched) {
        tierBase = titlePhrase.atStart ? 7400 : 7000;
      } else if (allDirectInTitle) {
        tierBase = 6200;
      } else if (allInTitle) {
        tierBase = 5800;
      } else if (primaryPhrase.matched) {
        tierBase = 5000;
      } else if (allMatched && allInTitleOrPrimary) {
        tierBase = 4000;
      } else if (allMatched && allInTitlePrimaryOrCategory) {
        tierBase = 3700;
      } else if (secondaryPhrase.matched) {
        tierBase = 3500;
      } else if (allMatched) {
        tierBase = 2500;
      } else {
        const ratioScore = Math.round((matchedCount / activeTokens.length) * 350);
        const topFieldBoost = evaluations.some(e => e.inTitle && e.isDirectContentHit)
          ? 250
          : evaluations.some(e => e.inPrimary && e.isDirectContentHit)
          ? 120
          : 0;
        tierBase = 800 + ratioScore + topFieldBoost;
      }
    } else {
      const single = evaluations[0];
      const broadMatchKind = isBroadCategoryMatch(fields.category, single.token);
      if (single.inTitle && single.isDirectContentHit) {
        tierBase = findPhraseMatch(titleWords, activeTokens).atStart ? 1650 : 1500;
      } else if (single.inPrimary && single.isDirectContentHit) {
        tierBase = 1100;
      } else if (single.inSecondary && single.isDirectContentHit) {
        tierBase = 750;
      } else if (single.matchedInCoreContent && (single.inTitle || single.inPrimary)) {
        tierBase = 550;
      } else if (broadMatchKind) {
        tierBase = broadMatchKind === 'exact' ? 420 : 380;
      } else if (single.matchedInCoreContent) {
        tierBase = 300;
      } else {
        // Metadata-only exact direct match (e.g. "Medicaid" in eligibility)
        tierBase = 240;
      }
    }
  }

  // Bounded intra-tier tie-breakers (kept within tier margins so weaker content never leaps a tier)
  const rawTokenSum = matchedEvals.reduce((sum, e) => sum + e.bestWeight + e.breadthBonus, 0);
  const tokenQualityTieBreaker = Math.min(200, Math.round(rawTokenSum / (activeTokens.length * 2.2)));

  // Meaningful primary-category alignment bonus when query genuinely targets this listing's primary category
  const hasGenuineCategoryMatch = activeTokens.some(t => Boolean(isBroadCategoryMatch(fields.category, t)));
  const categoryAlignmentBonus = hasGenuineCategoryMatch ? 750 : 0;

  // Avoid ranking pet-food animal shelters above human food pantries when visitor did not search for pets
  const queryMentionsAnimals = activeTokens.some(t =>
    ['pet', 'pets', 'animal', 'animals', 'dog', 'dogs', 'cat', 'cats', 'vet'].includes(t)
  );
  const queryMentionsFood = activeTokens.some(t =>
    ['food', 'pantry', 'pantries', 'grocery', 'groceries', 'meal', 'meals'].includes(t)
  );
  const isAnimalFoodProgram =
    fields.category === 'animals' ||
    /\b(pet food|pet pantry|animal & livestock|pet sheltering)\b/i.test(
      `${fields.title} ${primaryText}`
    );
  const petDisambiguationAdjustment =
    isAnimalFoodProgram && queryMentionsFood && !queryMentionsAnimals ? -600 : 0;

  const allMatchedDirect = matchedEvals.every(e => e.isDirectContentHit);
  const directTieBreaker = allMatchedDirect ? 50 : 0;

  const emergencyQueryMatched =
    /\b(crisis|988|211|911|emergency|urgent|hotline|24\/7|24|suicide|abuse|haven)\b/i.test(query);
  const emergencyTieBreaker = !emergencyQueryMatched
    ? 0
    : fields.category === 'emergency'
    ? 1500
    : fields.isEmergency && fields.category !== 'repairs'
    ? 600
    : 0;

  const verifiedTieBreaker = fields.isVerified === true ? 15 : 0;

  return Math.max(
    1,
    tierBase +
      tokenQualityTieBreaker +
      categoryAlignmentBonus +
      petDisambiguationAdjustment +
      directTieBreaker +
      emergencyTieBreaker +
      verifiedTieBreaker
  );
}

// Compute a numeric relevance score for a single ResourceItem against a visitor's search query
export function scoreResourceMatch(item: ResourceItem, query: string): number {
  return scoreSearchableItem(
    {
      title: item.name,
      category: item.category,
      categoryLabel: item.categoryLabel || CATEGORY_LABELS[item.category] || item.category,
      primaryFields: [item.tagline, ...(item.keyServices || [])],
      secondaryFields: [
        item.description,
        item.address,
        item.district,
        item.cost,
        ...(item.languages || [])
      ],
      metaFields: [
        item.eligibility,
        ...(item.intakeRequirements || []),
        item.phone
      ],
      isEmergency: item.isEmergency,
      isVerified: item.isVerified
    },
    query
  );
}

// Compute a numeric relevance score for a single CommunityEvent using the exact same relevance rules
export function scoreEventMatch(event: CommunityEvent, query: string): number {
  return scoreSearchableItem(
    {
      title: event.title,
      category: event.category,
      categoryLabel: CATEGORY_LABELS[event.category] || event.category,
      primaryFields: [event.organizer],
      secondaryFields: [
        event.description,
        event.location,
        event.district,
        ...(event.languages || []),
        event.freeRefreshments ? 'free snacks refreshments' : '',
        event.childcareAvailable ? 'childcare available' : ''
      ],
      metaFields: [
        event.date,
        event.time,
        event.contactPhone
      ],
      isVerified: event.isVerified
    },
    query
  );
}

// Suggest clickable category labels or corrections when a search yields zero matches
export function suggestSearchCorrections(
  query: string,
  resources?: ReadonlyArray<ResourceItem>,
  categories: ReadonlyArray<{ id: CategoryType; label: string }> = CATEGORIES
): Array<{ id: CategoryType; label: string }> {
  const qLower = normalizeSearchText(query);
  const nonAllCategories = categories.filter((c) => c.id !== 'all');

  const activeCategoryCounts = new Map<CategoryType, number>();
  if (resources && resources.length > 0) {
    for (const item of resources) {
      const meta = item as ResourceItem & { published?: boolean; archived?: boolean };
      if (meta.published === false || meta.archived === true) continue;
      activeCategoryCounts.set(item.category, (activeCategoryCounts.get(item.category) ?? 0) + 1);
    }
  }

  const eligibleCategories =
    resources && resources.length > 0
      ? nonAllCategories.filter((c) => (activeCategoryCounts.get(c.id) ?? 0) > 0)
      : nonAllCategories;

  if (!qLower) {
    return eligibleCategories.slice(0, 4).map((c) => ({ id: c.id as CategoryType, label: c.label }));
  }

  const tokens = extractWords(qLower);
  const scored = eligibleCategories.map((cat) => {
    let bestScore = 0;
    const labelWords = extractWords(cat.label);

    for (const token of tokens) {
      for (const word of labelWords) {
        const dist = damerauDistance(token, word);
        const similarity = Math.max(0, 10 - dist * 2);
        bestScore = Math.max(bestScore, similarity);
      }
    }

    const aliasGroup = CATEGORY_ALIASES.find((a) => a.category === cat.id);
    if (aliasGroup) {
      for (const term of aliasGroup.terms) {
        for (const token of tokens) {
          const dist = damerauDistance(token, term);
          if (dist <= 3) {
            bestScore = Math.max(bestScore, 12 - dist * 2);
          }
        }
      }
    }

    if (resources && resources.length > 0) {
      for (const item of resources) {
        if (item.category !== cat.id) continue;
        const meta = item as ResourceItem & { published?: boolean; archived?: boolean };
        if (meta.published === false || meta.archived === true) continue;
        const itemWords = extractWords(`${item.name} ${item.tagline}`);
        for (const token of tokens) {
          for (const word of itemWords) {
            if (word.length < 4 || token.length < 4) continue;
            const dist = damerauDistance(token, word);
            if (dist <= 2) {
              bestScore = Math.max(bestScore, 11 - dist * 2);
            }
          }
        }
      }
    }

    return { id: cat.id as CategoryType, label: cat.label, score: bestScore };
  });

  return scored
    .filter((s) => s.score >= 4)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map(({ id, label }) => ({ id, label }));
}

export interface SearchSuggestionItem {
  id: string;
  label: string;
  kind: 'category' | 'resource';
  category?: CategoryType;
  categoryLabel?: string;
  resourceId?: string;
  score: number;
}

// Compute relevance-ranked autocomplete suggestions for categories and directory listings
export function getSearchSuggestions(
  query: string,
  resources: ResourceItem[],
  categories: ReadonlyArray<{ id: CategoryType; label: string }> = CATEGORIES,
  limit = 8
): SearchSuggestionItem[] {
  const qNorm = normalizeSearchText(query);
  if (!qNorm) return [];

  const qWords = extractWords(qNorm);
  if (qWords.length === 0) return [];

  const candidates: SearchSuggestionItem[] = [];
  const seenLabels = new Set<string>();

  // 1. Score matching category suggestions (exact/prefix category label or broad category term)
  for (const cat of categories) {
    if (cat.id === 'all') continue;
    const catNorm = normalizeSearchText(cat.label);
    const catWords = extractWords(cat.label);
    const broadTerms = Array.from(BROAD_CATEGORY_TERMS[cat.id] ?? []);

    let catScore = 0;
    if (catNorm === qNorm) {
      catScore = 12000;
    } else if (catNorm.startsWith(qNorm)) {
      catScore = 8800;
    } else if (qWords.length === 1 && catWords.some(w => w.startsWith(qWords[0]))) {
      catScore = 8200;
    } else if (qWords.length === 1 && broadTerms.some(t => t.startsWith(qWords[0]))) {
      catScore = 7600;
    }

    if (catScore > 0) {
      const key = cat.label.toLowerCase();
      seenLabels.add(key);
      candidates.push({
        id: `cat-${cat.id}`,
        label: cat.label,
        kind: 'category',
        category: cat.id,
        categoryLabel: 'Category',
        score: catScore
      });
    }
  }

  // 2. Score matching resource listings using the exact unified search scorer plus strong title-prefix checks
  for (const item of resources) {
    const titleNorm = normalizeSearchText(item.name);
    const titleWords = extractWords(item.name);
    const baseScore = qNorm.length >= 2 ? scoreResourceMatch(item, qNorm) : 0;

    let prefixScore = 0;
    if (titleNorm === qNorm) {
      prefixScore = 15000;
    } else if (titleNorm.startsWith(qNorm)) {
      prefixScore = 7200;
    } else if (qWords.length === 1 && titleWords.some(w => w.startsWith(qWords[0]))) {
      prefixScore = 5200;
    }

    const finalScore = Math.max(baseScore, prefixScore);
    if (finalScore <= 0) continue;

    const labelKey = item.name.toLowerCase();
    if (seenLabels.has(labelKey)) continue;
    seenLabels.add(labelKey);

    candidates.push({
      id: `res-${item.id}`,
      label: item.name,
      kind: 'resource',
      resourceId: item.id,
      categoryLabel: item.categoryLabel,
      score: finalScore
    });
  }

  return candidates
    .sort((a, b) => {
      const diff = b.score - a.score;
      return diff !== 0 ? diff : a.label.localeCompare(b.label);
    })
    .slice(0, limit);
}

// Explicit misspellings intentionally excluded from the valid dictionary so they always autocorrect
const DELIBERATE_MISSPELLINGS = new Set([
  'resturant',
  'resturants',
  'restuarant',
  'restuarants',
  'restraunt',
  'restraunts',
  'restaraunt',
  'restaraunts'
]);

// Direct lookup table for common multi-edit or transposed neighborhood search misspellings
const KNOWN_TYPO_CORRECTIONS: Record<string, string> = {
  resturant: 'restaurant',
  resturants: 'restaurants',
  restuarant: 'restaurant',
  restuarants: 'restaurants',
  restraunt: 'restaurant',
  restraunts: 'restaurants',
  restaraunt: 'restaurant',
  restaraunts: 'restaurants',
  reastaurant: 'restaurant',
  reastaurants: 'restaurants',
  dentst: 'dentist',
  denist: 'dentist',
  dentit: 'dentist',
  dentl: 'dental',
  grocries: 'groceries',
  grocerys: 'groceries',
  grocry: 'grocery',
  panrty: 'pantry',
  pantris: 'pantries',
  childcra: 'childcare',
  childcre: 'childcare',
  daycre: 'daycare',
  pharmcy: 'pharmacy',
  pharamcy: 'pharmacy',
  farmacy: 'pharmacy',
  emergncy: 'emergency',
  emegency: 'emergency',
  emergecy: 'emergency',
  mechanc: 'mechanic',
  mechnic: 'mechanic',
  plumbr: 'plumber',
  pluming: 'plumbing',
  transpotation: 'transportation',
  trasportation: 'transportation',
  disabilty: 'disability',
  disablity: 'disability',
  veterns: 'veterans',
  vetran: 'veteran',
  vetrans: 'veterans',
  hospitl: 'hospital',
  housng: 'housing',
  utilties: 'utilities',
  utilites: 'utilities',
  electrc: 'electric',
  preschol: 'preschool',
  schol: 'school',
  schols: 'schools',
  librry: 'library',
  libary: 'library',
  animls: 'animals',
  medicne: 'medicine',
  medcine: 'medicine',
  medcial: 'medical',
  therpay: 'therapy',
  counselng: 'counseling',
  apratment: 'apartment',
  apartmnt: 'apartment',
  evicton: 'eviction',
  forsyh: 'forsyth',
  forsthy: 'forsyth',
  cummng: 'cumming',
  autsm: 'autism',
  alchohol: 'alcohol',
  diabtes: 'diabetes',
  apliance: 'appliance',
  apliances: 'appliances',
  applince: 'appliance',
  applinces: 'appliances',
  assistnce: 'assistance',
  asistance: 'assistance'
};

// Structured representation of a single autocorrected search token
export interface AutocorrectCorrection {
  original: string;
  corrected: string;
}

// Output returned by autocorrectQuery summarizing query rewriting and readiness
export interface AutocorrectResult {
  originalQuery: string;
  correctedQuery: string;
  wasCorrected: boolean;
  corrections: AutocorrectCorrection[];
  isReadyForInlineCommit: boolean;
}

// Dynamic vocabulary built from currently active, published, non-archived resources & events
export interface SearchVocabulary {
  dictionarySet: Set<string>;
  dictionaryEntries: Array<[string, number]>;
  priorityTerms: Set<string>;
}

export function buildSearchVocabulary(
  resources: ReadonlyArray<ResourceItem> = COMMUNITY_RESOURCES,
  events: ReadonlyArray<CommunityEvent> = COMMUNITY_EVENTS
): SearchVocabulary {
  const freq = new Map<string, number>();
  const priority = new Set<string>();

  const addWord = (word: string, weight = 1, isPriority = false) => {
    const clean = word.toLowerCase().trim();
    if (clean.length < 3 || !/^[a-z0-9]+$/.test(clean) || /^\d+$/.test(clean)) return;
    if (DELIBERATE_MISSPELLINGS.has(clean)) return;
    freq.set(clean, (freq.get(clean) || 0) + weight);
    if (isPriority) priority.add(clean);
  };

  for (const item of resources) {
    const meta = item as ResourceItem & { published?: boolean; archived?: boolean };
    if (meta.published === false || meta.archived === true) continue;

    const textFields = [
      { text: item.name, weight: 4, isPriority: true },
      { text: item.categoryLabel, weight: 8, isPriority: true },
      { text: item.district, weight: 5, isPriority: true },
      { text: item.tagline, weight: 2, isPriority: false },
      { text: item.description, weight: 1, isPriority: false },
      { text: (item.keyServices || []).join(' '), weight: 3, isPriority: true },
      { text: item.eligibility, weight: 1, isPriority: false },
      { text: (item.languages || []).join(' '), weight: 3, isPriority: true },
      { text: item.cost, weight: 2, isPriority: false }
    ];

    for (const field of textFields) {
      for (const word of extractWords(field.text || '')) {
        addWord(word, field.weight, field.isPriority);
      }
    }
  }

  for (const evt of events) {
    const meta = evt as CommunityEvent & { published?: boolean };
    if (meta.published === false) continue;

    const eventFields = [
      { text: evt.title, weight: 4, isPriority: true },
      { text: evt.organizer, weight: 3, isPriority: true },
      { text: evt.location, weight: 2, isPriority: false },
      { text: evt.description, weight: 1, isPriority: false },
      { text: evt.district, weight: 3, isPriority: false }
    ];
    for (const field of eventFields) {
      for (const word of extractWords(field.text || '')) {
        addWord(word, field.weight, field.isPriority);
      }
    }
  }

  for (const cat of CATEGORIES) {
    for (const word of extractWords(cat.label)) {
      addWord(word, 12, true);
    }
  }
  for (const group of CATEGORY_ALIASES) {
    for (const term of group.terms) {
      for (const word of extractWords(term)) {
        addWord(word, 10, true);
      }
    }
  }
  for (const [key, synonyms] of Object.entries(WORD_SYNONYMS)) {
    addWord(key, 8, true);
    for (const syn of synonyms) {
      for (const word of extractWords(syn)) {
        addWord(word, 5, true);
      }
    }
  }
  for (const stopword of SEARCH_STOPWORDS) {
    addWord(stopword, 6, false);
  }

  return {
    dictionarySet: new Set(freq.keys()),
    dictionaryEntries: Array.from(freq.entries()),
    priorityTerms: priority
  };
}

// Baseline default vocabulary retained as fast fallback when callers omit live directory items
const DEFAULT_SEARCH_VOCABULARY: SearchVocabulary = buildSearchVocabulary(
  COMMUNITY_RESOURCES,
  COMMUNITY_EVENTS
);

// Preserve initial capital letter or all-caps styling when substituting a corrected token
function matchWordCasing(original: string, replacement: string): string {
  if (original === original.toUpperCase() && original.length > 1) {
    return replacement.toUpperCase();
  }
  if (original[0] && original[0] === original[0].toUpperCase()) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

// Check whether a typo looks finished enough to commit automatically inside the active text field
function isLikelyCompleteTypo(originalLower: string, correctedLower: string): boolean {
  if (KNOWN_TYPO_CORRECTIONS[originalLower]) return true;
  if (originalLower.length >= correctedLower.length - 1) return true;
  return originalLower[originalLower.length - 1] === correctedLower[correctedLower.length - 1];
}

// Resolve a single lowercase token to its best valid dictionary spelling if it is a clear typo
function autocorrectSingleToken(
  tokenLower: string,
  vocabulary: SearchVocabulary = DEFAULT_SEARCH_VOCABULARY
): string | null {
  if (tokenLower.length < 4 || /^\d+$/.test(tokenLower)) return null;

  if (KNOWN_TYPO_CORRECTIONS[tokenLower]) {
    return KNOWN_TYPO_CORRECTIONS[tokenLower];
  }

  if (tokenLower.length < 5) {
    return null;
  }

  const { dictionarySet, dictionaryEntries, priorityTerms } = vocabulary;

  // Leave valid dictionary words and their plural/singular inflections untouched
  if (dictionarySet.has(tokenLower) || dictionarySet.has(singularizeWord(tokenLower))) {
    return null;
  }

  // Do not interrupt valid partial prefixes while the user is still typing a real word
  for (const [word] of dictionaryEntries) {
    if (word.startsWith(tokenLower)) {
      return null;
    }
  }

  const maxDist = tokenLower.length >= 8 ? 2 : 1;
  let bestCandidate: string | null = null;
  let bestRank = -Infinity;

  for (const [candidate, frequency] of dictionaryEntries) {
    if (candidate.length < 4) continue;
    if (Math.abs(candidate.length - tokenLower.length) > maxDist) continue;

    const sameStart = candidate[0] === tokenLower[0];
    const transposedStart =
      tokenLower.length >= 2 &&
      candidate.length >= 2 &&
      candidate[0] === tokenLower[1] &&
      candidate[1] === tokenLower[0];
    if (!sameStart && !transposedStart) continue;

    const dist = damerauDistance(tokenLower, candidate);
    if (dist === 0 || dist > maxDist) continue;
    if (dist === 2 && tokenLower.length < 8) continue;

    let rank = (maxDist - dist) * 100 + Math.min(frequency, 60);
    if (priorityTerms.has(candidate)) rank += 45;
    if (sameStart) rank += 20;
    if (tokenLower.endsWith('s') === candidate.endsWith('s')) rank += 18;
    rank -= Math.abs(candidate.length - tokenLower.length) * 4;

    if (rank > bestRank) {
      bestRank = rank;
      bestCandidate = candidate;
    }
  }

  return bestCandidate;
}

// Immediately autocorrect misspelled words across a query string while preserving formatting
export function autocorrectQuery(
  query: string,
  vocabulary: SearchVocabulary = DEFAULT_SEARCH_VOCABULARY
): AutocorrectResult {
  if (!query || !query.trim()) {
    return {
      originalQuery: query,
      correctedQuery: query,
      wasCorrected: false,
      corrections: [],
      isReadyForInlineCommit: false
    };
  }

  const corrections: AutocorrectCorrection[] = [];
  let allComplete = true;

  const correctedQuery = query.replace(/[A-Za-z0-9]+/g, (word, offset: number) => {
    const lower = word.toLowerCase();
    const replacement = autocorrectSingleToken(lower, vocabulary);
    if (!replacement || replacement === lower) {
      return word;
    }

    const cased = matchWordCasing(word, replacement);
    corrections.push({ original: word, corrected: cased });

    const followedBySeparator = offset + word.length < query.length;
    if (!followedBySeparator && !isLikelyCompleteTypo(lower, replacement)) {
      allComplete = false;
    }

    return cased;
  });

  return {
    originalQuery: query,
    correctedQuery,
    wasCorrected: corrections.length > 0 && correctedQuery !== query,
    corrections,
    isReadyForInlineCommit: corrections.length > 0 && allComplete
  };
}
