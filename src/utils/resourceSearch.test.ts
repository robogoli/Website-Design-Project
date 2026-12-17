import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CATEGORIES, COMMUNITY_EVENTS, COMMUNITY_RESOURCES } from '../data/mockData';
import type { CommunityEvent, ResourceItem } from '../types';
import {
  applyVerificationToggleState,
  createInitialResourceVerificationState,
  resolveSubmittedVerificationMetadata
} from '../components/admin/resources/ResourceForm';
import {
  autocorrectQuery,
  buildSearchVocabulary,
  getSearchSuggestions,
  scoreEventMatch,
  scoreResourceMatch,
  singularizeWord,
  suggestSearchCorrections
} from './resourceSearch';

function searchResources(query: string, items: ResourceItem[] = COMMUNITY_RESOURCES) {
  const auto = autocorrectQuery(query);
  const effective = auto.wasCorrected ? auto.correctedQuery : query;
  return items
    .map((item) => ({ item, score: scoreResourceMatch(item, effective) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => {
      const diff = b.score - a.score;
      return diff !== 0 ? diff : a.item.name.localeCompare(b.item.name);
    });
}

function searchEvents(query: string, events: CommunityEvent[] = COMMUNITY_EVENTS) {
  const auto = autocorrectQuery(query);
  const effective = auto.wasCorrected ? auto.correctedQuery : query;
  return events
    .map((event) => ({ event, score: scoreEventMatch(event, effective) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => {
      const diff = b.score - a.score;
      return diff !== 0 ? diff : a.event.title.localeCompare(b.event.title);
    });
}

const tests: Array<{ name: string; run: () => void }> = [
  {
    name: '1. Searching "appliances" returns appliance repair and MUST NOT return auto-repair or unrelated listings',
    run: () => {
      const results = searchResources('appliances');
      const ids = results.map((r) => r.item.id);

      assert.ok(ids.includes('repair-4'), 'Expected Sawnee Appliance & Electronics Repair (repair-4) to match');
      assert.equal(results[0].item.id, 'repair-4', 'Expected repair-4 to rank #1 for "appliances"');

      // Must NOT return auto-repair, plumbing, roofing, electrical, or veteran alliance listings
      const forbiddenIds = ['repair-1', 'repair-5', 'repair-6', 'repair-11', 'repair-2', 'repair-8', 'repair-10', 'vet-11'];
      for (const badId of forbiddenIds) {
        assert.ok(!ids.includes(badId), `Did not expect unrelated resource ${badId} for "appliances", got: ${ids.join(', ')}`);
      }

      // Singular vs plural parity ("appliance" vs "appliances")
      const singularResults = searchResources('appliance');
      assert.deepEqual(
        singularResults.map((r) => r.item.id),
        ids,
        'Expected singular "appliance" and plural "appliances" to return the exact same relevant set'
      );
    }
  },
  {
    name: '2. Searching "auto repair" returns relevant vehicle repair resources and excludes HVAC/plumbing/roofing/appliances',
    run: () => {
      const results = searchResources('auto repair');
      const ids = results.map((r) => r.item.id);
      const top5 = ids.slice(0, 5);

      for (const vehicleShopId of ['repair-1', 'repair-11', 'repair-6', 'repair-14', 'repair-5']) {
        assert.ok(top5.includes(vehicleShopId), `Expected vehicle repair shop ${vehicleShopId} in top 5 for "auto repair", got: ${top5.join(', ')}`);
      }
      assert.equal(results[0].item.id, 'repair-1', 'Expected Cumming Community Auto & Brake Repair (#1, both words in title)');

      // Unrelated trades in the same "repairs" category or "credit repair" must be excluded
      const unrelatedIds = ['repair-2', 'repair-3', 'repair-4', 'repair-7', 'repair-8', 'repair-9', 'repair-10', 'repair-12', 'repair-13', 'repair-15', 'tax-12'];
      for (const badId of unrelatedIds) {
        assert.ok(!ids.includes(badId), `Did not expect unrelated resource ${badId} for "auto repair", got: ${ids.join(', ')}`);
      }
    }
  },
  {
    name: '3. Searching "food assistance" prioritizes food assistance resources and excludes legal/tax-only "assistance" noise',
    run: () => {
      const results = searchResources('food assistance');
      const ids = results.map((r) => r.item.id);

      // Care & Share has exact phrase "food assistance" in food category -> #1
      assert.equal(results[0].item.id, 'food-19', 'Expected Care & Share (exact phrase "food assistance") to rank #1');

      // Multi-word (food + assistance) food resources rank in the top group above single-word pantries
      const firstFoodPantryOnlyIndex = ids.indexOf('food-16');
      assert.ok(firstFoodPantryOnlyIndex > 0, 'Expected single-word food pantries to remain included below multi-word matches');
      for (const strongFoodId of ['food-19', 'food-1', 'food-6', 'food-20', 'food-17', 'tax-6']) {
        const idx = ids.indexOf(strongFoodId);
        assert.ok(idx !== -1 && idx < firstFoodPantryOnlyIndex, `Expected ${strongFoodId} (matched both words) above single-word pantries`);
      }

      // Food pantries must outrank pet-food animal shelters
      const petIndex = ids.indexOf('pet-5');
      if (petIndex !== -1) {
        assert.ok(firstFoodPantryOnlyIndex < petIndex, 'Expected human food pantries to rank above pet food pantries');
      }

      // Unrelated legal/financial/housing resources mentioning only "assistance" must be excluded
      for (const nonFoodId of ['leg-1', 'leg-5', 'leg-10', 'tax-1', 'tax-12', 'house-9']) {
        assert.ok(!ids.includes(nonFoodId), `Did not expect unrelated resource ${nonFoodId} for "food assistance"`);
      }
    }
  },
  {
    name: '4. Event search returns relevant events in descending relevance order and excludes unrelated events',
    run: () => {
      const foodEventResults = searchEvents('food pantry');
      const foodEventIds = foodEventResults.map((e) => e.event.id);
      assert.equal(foodEventIds[0], 'evt-5', 'Expected Mobile Food Pantry & Fresh Produce Box Drive (#1)');
      assert.ok(!foodEventIds.includes('evt-30'), 'Did not expect car care event in "food pantry" search');
      assert.ok(!foodEventIds.includes('evt-18'), 'Did not expect tax clinic event in "food pantry" search');

      const autoEventResults = searchEvents('auto repair');
      const autoEventIds = autoEventResults.map((e) => e.event.id);
      assert.deepEqual(autoEventIds, ['evt-30'], 'Expected only Community Car Care & Winter Tire Safety Check Day for "auto repair"');

      const applianceEventResults = searchEvents('appliances');
      assert.equal(applianceEventResults.length, 0, 'Expected no unrelated events for "appliances"');

      const taxClinicResults = searchEvents('tax clinic');
      const taxIds = taxClinicResults.map((e) => e.event.id);
      assert.ok(taxIds.includes('evt-18') && taxIds.includes('evt-56'), 'Expected tax clinic events to match');
      assert.ok(!taxIds.includes('evt-40'), 'Did not expect unrelated medical screening clinic for "tax clinic"');
    }
  },
  {
    name: '5. Relevance hierarchy: exact title > exact phrase > all words > partial / weak match (never inverted)',
    run: () => {
      const baseTemplate: ResourceItem = {
        id: 'test-template',
        name: 'Sample Organization',
        category: 'housing',
        categoryLabel: 'Housing & Utilities',
        tagline: 'Community support center',
        description: 'General help in Forsyth County.',
        address: '100 Main St, Cumming, GA',
        district: 'Central Cumming',
        phone: '(770) 555-0100',
        hours: 'Mon-Fri 9am-5pm',
        eligibility: 'Open to Forsyth residents.',
        cost: 'Free',
        languages: ['English'],
        wheelchairAccessible: true,
        transitAccessible: true,
        keyServices: ['Information & Referral'],
        intakeRequirements: ['Photo ID'],
        isEmergency: false,
        isVerified: true
      };

      const exactTitle: ResourceItem = {
        ...baseTemplate,
        id: 'r-exact-title',
        name: 'Utility Relief',
        tagline: 'Emergency billing support',
        description: 'Helps neighbors stay connected.'
      };
      const exactPhraseTitle: ResourceItem = {
        ...baseTemplate,
        id: 'r-phrase-title',
        name: 'Forsyth County Utility Relief Program',
        tagline: 'Monthly support',
        description: 'Electric and water billing.'
      };
      const allWordsTitle: ResourceItem = {
        ...baseTemplate,
        id: 'r-all-title',
        name: 'Utility Payment & Emergency Relief Hub',
        tagline: 'Power billing',
        description: 'Supports local households.'
      };
      const exactPhraseServices: ResourceItem = {
        ...baseTemplate,
        id: 'r-phrase-svc',
        name: 'Cumming Neighborhood Center',
        tagline: 'Financial support',
        keyServices: ['Utility Relief Grants', 'Rent Coaching'],
        description: 'Helps families stay housed.'
      };
      const allWordsDescription: ResourceItem = {
        ...baseTemplate,
        id: 'r-all-desc',
        name: 'Community Action Desk',
        tagline: 'Family stability',
        description: 'Provides emergency utility billing relief to qualified families.'
      };
      const unrelated: ResourceItem = {
        ...baseTemplate,
        id: 'r-unrelated',
        name: 'Cumming Park Recreation',
        category: 'sports',
        categoryLabel: 'Sports & Parks',
        tagline: 'Walking trails and fields',
        description: 'Public park amenities.',
        keyServices: ['Youth Sports']
      };

      const ranked = searchResources('utility relief', [
        unrelated,
        allWordsDescription,
        exactPhraseServices,
        allWordsTitle,
        exactPhraseTitle,
        exactTitle
      ]);

      assert.deepEqual(
        ranked.map((r) => r.item.id),
        ['r-exact-title', 'r-phrase-title', 'r-all-title', 'r-phrase-svc', 'r-all-desc'],
        'Expected strict monotonic order: exact title > phrase in title > all words in title > phrase in services > all words in description, excluding unrelated'
      );

      for (let i = 0; i < ranked.length - 1; i++) {
        assert.ok(
          ranked[i].score > ranked[i + 1].score,
          `Expected strictly descending scores: ${ranked[i].item.id} (${ranked[i].score}) > ${ranked[i + 1].item.id} (${ranked[i + 1].score})`
        );
      }
    }
  },
  {
    name: '6. Event hierarchy & plural/spelling tolerance without false positives',
    run: () => {
      const baseEvent: CommunityEvent = {
        id: 'e-base',
        title: 'Base Event',
        date: 'Saturday, Dec 19, 2026',
        time: '10:00 AM – 12:00 PM',
        location: '100 Main St, Cumming, GA',
        district: 'Central Cumming',
        category: 'food',
        description: 'Community gathering.',
        organizer: 'Local Partner',
        contactPhone: '(770) 555-0101',
        freeRefreshments: false,
        childcareAvailable: false,
        languages: ['English'],
        isVerified: true
      };

      const exactEvt: CommunityEvent = { ...baseEvent, id: 'e-exact', title: 'Coat Drive' };
      const phraseEvt: CommunityEvent = { ...baseEvent, id: 'e-phrase', title: 'Annual Winter Coat Drive' };
      const multiEvt: CommunityEvent = { ...baseEvent, id: 'e-multi', title: 'Winter Coat & Blanket Drive' };
      const descEvt: CommunityEvent = {
        ...baseEvent,
        id: 'e-desc',
        title: 'Neighborhood Resource Fair',
        description: 'Includes a free coat drive for local children.'
      };
      const weakUnrelatedEvt: CommunityEvent = {
        ...baseEvent,
        id: 'e-unrelated',
        title: 'Community Blood Drive',
        description: 'Donate blood at the library.'
      };

      const ranked = searchEvents('coat drive', [weakUnrelatedEvt, descEvt, multiEvt, phraseEvt, exactEvt]);
      assert.deepEqual(
        ranked.map((e) => e.event.id),
        ['e-exact', 'e-phrase', 'e-multi', 'e-desc'],
        'Expected exact event title > exact phrase title > all words title > exact phrase description, excluding Blood Drive'
      );

      // Singular/plural + typo checks
      assert.equal(singularizeWord('appliances'), 'appliance');
      assert.equal(singularizeWord('pantries'), 'pantry');
      assert.equal(singularizeWord('crisis'), 'crisis');

      const typoResturant = autocorrectQuery('resturant');
      assert.equal(typoResturant.correctedQuery, 'restaurant');
      const restResults = searchResources('resturant');
      assert.ok(restResults.length > 0 && restResults.every((r) => r.item.category === 'dining'));

      const typoDental = searchResources('dentl clinic');
      assert.ok(typoDental.some((r) => r.item.id === 'health-6'));
      assert.ok(!typoDental.some((r) => r.item.id === 'school-13'), 'Must not return North Forsyth High School for dental clinic');
    }
  },
  {
    name: '7. Progressive typing consistency (re -> res -> rest -> resta -> restaurant) without hyphen/prefix noise',
    run: () => {
      // "re" must NOT falsely split hyphenated "re-employment" / "re-housing"
      const reResults = searchResources('re');
      assert.ok(
        !reResults.some((r) => r.item.id === 'job-1' || r.item.id === 'house-9'),
        'Short query "re" must not match hyphenated words like re-employment or re-housing'
      );

      // "res" includes rescue/restaurant matches but not arbitrary middle-of-word substrings
      const resResults = searchResources('res');
      const totalRestaurants = COMMUNITY_RESOURCES.filter((r) => r.category === 'dining').length;
      const resDiningCount = resResults.filter((r) => r.item.category === 'dining').length;
      assert.equal(resDiningCount, totalRestaurants, 'All Local Restaurants should match "res" prefix consistently');

      // "rest" must return restaurants cleanly and exclude domestic-violence "restraining" or animal shelter "restraint"
      const restResults = searchResources('rest');
      const restIds = restResults.map((r) => r.item.id);
      assert.ok(restIds.includes('dining-3'), 'Expected Giorgio’s Family Restaurant & Pizzeria for "rest"');
      assert.equal(
        restResults.filter((r) => r.item.category === 'dining').length,
        totalRestaurants,
        'Expected all Local Restaurants to stay present on "rest"'
      );
      assert.ok(!restIds.includes('fam-1'), 'Must not match "restraining orders" for "rest"');
      assert.ok(!restIds.includes('pet-3'), 'Must not match "animal restraint" for "rest"');

      // "resta" and "restaurant" preserve consistent ordering of all Local Restaurants
      const restaIds = searchResources('resta').map((r) => r.item.id);
      const restaurantIds = searchResources('restaurant').map((r) => r.item.id);
      assert.deepEqual(restaIds, restaurantIds, 'Expected identical ranked restaurants for "resta" and "restaurant"');
      assert.equal(restaurantIds[0], 'dining-3', 'Expected listing with "Restaurant" in title (#1)');
    }
  },
  {
    name: '8. Ranked autocomplete suggestions prioritize relevant categories & title matches first',
    run: () => {
      const restSuggestions = getSearchSuggestions('rest', COMMUNITY_RESOURCES, CATEGORIES, 8);
      assert.ok(restSuggestions.length > 0, 'Expected autocomplete suggestions for "rest"');
      assert.ok(
        restSuggestions.some((s) => s.kind === 'category' && s.category === 'dining'),
        'Expected Local Restaurants category suggestion for "rest"'
      );
      const resourceSugs = restSuggestions.filter((s) => s.kind === 'resource');
      assert.ok(
        resourceSugs.length > 0 &&
          resourceSugs.every(
            (s) => s.categoryLabel === 'Local Restaurants' && Boolean(s.resourceId?.startsWith('dining-'))
          ),
        'Expected resource suggestions for "rest" to be actual restaurants'
      );

      const autoSuggestions = getSearchSuggestions('auto repair', COMMUNITY_RESOURCES, CATEGORIES, 8);
      assert.ok(
        autoSuggestions.some((s) => s.kind === 'resource' && s.resourceId === 'repair-1'),
        'Expected Cumming Community Auto & Brake Repair in "auto repair" suggestions'
      );
      assert.ok(
        !autoSuggestions.some((s) => s.resourceId === 'repair-4'),
        'Must not suggest Sawnee Appliance Repair for "auto repair"'
      );
    }
  },
  {
    name: '9. Emergency 24/7 prioritizes crisis/911 services and quick-search repair chips have rich matches',
    run: () => {
      const emergencyResults = searchResources('Emergency 24/7');
      assert.ok(emergencyResults.length > 0, 'Expected matches for "Emergency 24/7"');
      assert.equal(
        emergencyResults[0].item.category,
        'emergency',
        `Expected top Emergency 24/7 result to be in emergency category, got ${emergencyResults[0].item.name} (${emergencyResults[0].item.category})`
      );

      const autoRepairResults = searchResources('Auto Repair');
      assert.ok(autoRepairResults.length >= 5, `Expected >= 5 Auto Repair matches, got ${autoRepairResults.length}`);
      assert.ok(!autoRepairResults.some((r) => r.item.id === 'repair-4'), 'Auto Repair must exclude Appliance Repair');

      const homeRepairResults = searchResources('Home Repair');
      assert.ok(homeRepairResults.length >= 5, `Expected >= 5 Home Repair matches, got ${homeRepairResults.length}`);
    }
  },
  {
    name: '10. Baseline verification audit matches the exact 15 verified resources and marks events pending review',
    run: () => {
      assert.equal(COMMUNITY_RESOURCES.length, 274, 'Expected 274 baseline community resources');
      assert.equal(COMMUNITY_EVENTS.length, 57, 'Expected 57 baseline community events');

      const expectedVerifiedIds = [
        'food-1',
        'food-2',
        'food-3',
        'house-1',
        'house-2',
        'house-5',
        'house-8',
        'health-1',
        'health-4',
        'health-5',
        'health-10',
        'work-1',
        'work-2',
        'youth-2',
        'youth-16'
      ].sort();

      const actualVerifiedIds = COMMUNITY_RESOURCES
        .filter((r) => r.isVerified === true)
        .map((r) => r.id)
        .sort();
      assert.deepEqual(actualVerifiedIds, expectedVerifiedIds, 'Only the 15 audited listings may carry isVerified: true');

      const pendingResources = COMMUNITY_RESOURCES.filter((r) => r.isVerified !== true);
      assert.equal(pendingResources.length, 259);
      for (const item of pendingResources) {
        assert.equal(item.isVerified, false, `Expected ${item.id} to have explicit isVerified: false`);
        assert.equal(item.verificationDate, 'Verification pending', `Expected ${item.id} pending date`);
        assert.ok(!item.sourceUrl, `Expected unverified ${item.id} not to retain synthetic sourceUrl`);
      }

      assert.equal(
        COMMUNITY_EVENTS.filter((e) => e.isVerified === true).length,
        0,
        'Baseline events must remain unverified until organizer confirmation'
      );
      for (const evt of COMMUNITY_EVENTS) {
        assert.equal(evt.isVerified, false, `Expected event ${evt.id} to have explicit isVerified: false`);
        assert.equal(evt.verificationDate, 'Verification pending', `Expected event ${evt.id} pending date`);
      }
    }
  },
  {
    name: '11. PO Boxes, out-of-county GA addresses, and valid Forsyth addresses classify into accurate districts',
    run: () => {
      const regionalResources = COMMUNITY_RESOURCES.filter((r) => r.district === 'Countywide / Regional');
      assert.equal(regionalResources.length, 20, 'Expected 20 regional/PO-box listings in Countywide / Regional');

      for (const item of COMMUNITY_RESOURCES) {
        if (
          /\bP\.?\s*O\.?\s*Box\b/i.test(item.address) ||
          /\b(?:Atlanta|Gainesville|Oakwood|Dahlonega|Duluth),\s*GA\b/i.test(item.address)
        ) {
          assert.equal(
            item.district,
            'Countywide / Regional',
            `Expected ${item.id} (${item.address}) to classify as Countywide / Regional`
          );
        }
      }

      const expectedDistricts: Array<[string, string]> = [
        ['food-1', 'Central Cumming'],
        ['food-2', 'East Forsyth'],
        ['food-7', 'South Forsyth'],
        ['food-10', 'North Forsyth'],
        ['food-14', 'West Forsyth'],
        ['house-1', 'Countywide / Regional']
      ];
      for (const [id, expectedDistrict] of expectedDistricts) {
        const match = COMMUNITY_RESOURCES.find((r) => r.id === id);
        assert.ok(match, `Expected baseline resource ${id} to exist`);
        assert.equal(match.district, expectedDistrict, `Expected ${id} (${match.address}) in ${expectedDistrict}`);
      }
    }
  },
  {
    name: '12. Verified tie-breaker & UI verification gating require explicit isVerified === true without fallbacks',
    run: () => {
      const base: ResourceItem = {
        id: 'tie-test',
        name: 'Community Pantry Program',
        category: 'food',
        categoryLabel: 'Food & Meals',
        tagline: 'Local food groceries',
        description: 'Weekly food distribution.',
        address: '100 Main St, Cumming, GA',
        district: 'Central Cumming',
        phone: '(770) 555-0100',
        hours: 'Mon 9am-5pm',
        eligibility: 'Residents',
        cost: 'Free',
        languages: ['English'],
        wheelchairAccessible: false,
        transitAccessible: false,
        keyServices: ['Food Pantry'],
        intakeRequirements: [],
        isEmergency: false,
        isVerified: true
      };

      const scoreTrue = scoreResourceMatch({ ...base, isVerified: true }, 'pantry');
      const scoreFalse = scoreResourceMatch({ ...base, isVerified: false }, 'pantry');
      const scoreUndefined = scoreResourceMatch({ ...base, isVerified: undefined }, 'pantry');

      assert.equal(scoreTrue - scoreFalse, 15, 'Verified true receives exact 15pt tie-breaker');
      assert.equal(scoreFalse, scoreUndefined, 'isVerified: undefined must not receive verified bonus');

      const chatbotSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/CivicChatbot.tsx'), 'utf8');
      const cardSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ResourceCard.tsx'), 'utf8');
      const detailsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ResourceDetails.tsx'), 'utf8');
      const eventsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/EventsSection.tsx'), 'utf8');

      assert.match(chatbotSrc, /res\.isVerified === true[\s\S]*Pending Review/);
      assert.match(cardSrc, /resource\.isVerified === true/);
      assert.match(detailsSrc, /resource\.isVerified === true/);
      assert.match(eventsSrc, /evt\.isVerified === true/);
      assert.match(eventsSrc, /activeEvent\.isVerified === true/);

      for (const [label, src] of [
        ['CivicChatbot', chatbotSrc],
        ['ResourceCard', cardSrc],
        ['ResourceDetails', detailsSrc],
        ['EventsSection', eventsSrc]
      ]) {
        assert.ok(!/isVerified\s*!==\s*false/.test(src), `${label} must not fall back to verified when isVerified is undefined`);
      }
    }
  },
  {
    name: '13. "Countywide / Regional" appears consistently across public filters, events filters, and admin forms',
    run: () => {
      const filesWithRegional = [
        'src/types/index.ts',
        'src/App.tsx',
        'src/components/EventsSection.tsx',
        'src/components/admin/resources/ResourceFilters.tsx',
        'src/components/admin/resources/ResourceForm.tsx',
        'src/components/admin/events/EventForm.tsx'
      ];
      for (const relPath of filesWithRegional) {
        const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
        assert.match(
          src,
          /'Countywide \/ Regional'/,
          `Expected ${relPath} to include 'Countywide / Regional'`
        );
      }
    }
  },
  {
    name: '14. ResourceForm defaults unverified, clears verification metadata when toggled false, and never restores stale metadata',
    run: () => {
      // New resource defaults to unverified with empty verification metadata
      const newDefault = createInitialResourceVerificationState(null);
      assert.deepEqual(newDefault, {
        isVerified: false,
        verificationDate: '',
        verificationSource: '',
        sourceUrl: ''
      });

      // Unverified resource carrying stale metadata strips it on initialization
      const unverifiedStale = createInitialResourceVerificationState({
        isVerified: false,
        verificationDate: 'Verification pending',
        verificationSource: 'Stale Source',
        sourceUrl: 'https://stale.example.org'
      });
      assert.deepEqual(unverifiedStale, {
        isVerified: false,
        verificationDate: '',
        verificationSource: '',
        sourceUrl: ''
      });

      // Toggling verified -> unverified clears verificationDate, verificationSource, and sourceUrl
      const verifiedInitial = createInitialResourceVerificationState({
        isVerified: true,
        verificationDate: 'Verified Dec 8, 2026',
        verificationSource: 'Forsyth County Municipal & 501(c)(3) Audit',
        sourceUrl: 'https://www.theplaceofforsyth.org'
      });
      assert.equal(verifiedInitial.isVerified, true);

      const afterUnverify = applyVerificationToggleState(verifiedInitial, false);
      assert.deepEqual(afterUnverify, {
        isVerified: false,
        verificationDate: '',
        verificationSource: '',
        sourceUrl: ''
      });

      const submittedUnverified = resolveSubmittedVerificationMetadata(afterUnverify);
      assert.deepEqual(submittedUnverified, {
        isVerified: false,
        verificationDate: undefined,
        verificationSource: undefined,
        sourceUrl: undefined
      });

      // Defensive submit guard even if unverified state somehow held stale strings
      const forcedClearOnSubmit = resolveSubmittedVerificationMetadata({
        isVerified: false,
        verificationDate: 'Verified Dec 8, 2026',
        verificationSource: 'Legacy Audit',
        sourceUrl: 'https://legacy.example.org'
      });
      assert.deepEqual(forcedClearOnSubmit, {
        isVerified: false,
        verificationDate: undefined,
        verificationSource: undefined,
        sourceUrl: undefined
      });

      // Re-enabling verification does NOT restore previous verification metadata
      const afterReVerify = applyVerificationToggleState(afterUnverify, true);
      assert.deepEqual(afterReVerify, {
        isVerified: true,
        verificationDate: '',
        verificationSource: '',
        sourceUrl: ''
      });

      const submittedReVerified = resolveSubmittedVerificationMetadata(afterReVerify);
      assert.equal(submittedReVerified.isVerified, true);
      assert.match(submittedReVerified.verificationDate ?? '', /^Verified /);
      assert.equal(submittedReVerified.verificationSource, undefined);
      assert.equal(submittedReVerified.sourceUrl, undefined);
    }
  },
  {
    name: '15. buildSearchVocabulary & suggestSearchCorrections reflect active live resources/events and ignore unpublished/archived entries',
    run: () => {
      const sampleBase: ResourceItem = {
        id: 'dyn-1',
        name: 'Lanier Telemetry Workshop',
        category: 'workforce',
        categoryLabel: 'Jobs, Libraries & Learning',
        tagline: 'Career readiness coaching',
        description: 'Resume labs and aquaponics training.',
        address: '100 Main St, Cumming, GA',
        district: 'Central Cumming',
        phone: '(770) 555-0190',
        hours: 'Mon-Fri 9am-5pm',
        eligibility: 'Open to all',
        cost: 'Free',
        languages: ['English'],
        wheelchairAccessible: true,
        transitAccessible: true,
        keyServices: ['Aquaponics Certification'],
        intakeRequirements: [],
        isEmergency: false,
        isVerified: false
      };

      const activeEvent: CommunityEvent & { published?: boolean } = {
        id: 'evt-dyn-1',
        title: 'Winter Weatherization Expo',
        date: 'Jan 15, 2027',
        time: '10:00 AM - 2:00 PM',
        location: 'Cumming Fairgrounds',
        district: 'Central Cumming',
        category: 'housing',
        description: 'Live solarization clinic for homeowners.',
        organizer: 'Forsyth Energy Alliance',
        contactPhone: '(770) 555-0111',
        freeRefreshments: true,
        childcareAvailable: false,
        languages: ['English'],
        isVerified: false,
        published: true
      };

      const draftResource = {
        ...sampleBase,
        id: 'dyn-draft',
        name: 'Hidden Draft XyloClinic',
        category: 'healthcare' as const,
        categoryLabel: 'Healthcare & Mental Health',
        tagline: 'Unpublished xylophone therapy',
        description: 'Should not pollute live search vocabulary.',
        keyServices: ['Zymology Counseling'],
        published: false
      };

      const archivedResource = {
        ...sampleBase,
        id: 'dyn-archived',
        name: 'Archived Shelter',
        category: 'housing' as const,
        categoryLabel: 'Housing & Utilities',
        tagline: 'Inactive qanat housing',
        description: 'Archived listing.',
        keyServices: ['Quixotic Grants'],
        archived: true
      };

      const draftEvent: CommunityEvent & { published?: boolean } = {
        ...activeEvent,
        id: 'evt-dyn-draft',
        title: 'Unpublished Kintsugi Fair',
        description: 'Draft kintsugi workshop',
        published: false
      };

      const vocab = buildSearchVocabulary(
        [sampleBase, draftResource, archivedResource],
        [activeEvent, draftEvent]
      );

      assert.equal(vocab.dictionarySet.has('aquaponics'), true, 'Active resource terms added to vocabulary');
      assert.equal(vocab.dictionarySet.has('solarization'), true, 'Active event terms added to vocabulary');
      assert.equal(vocab.dictionarySet.has('zymology'), false, 'Unpublished resource terms excluded from vocabulary');
      assert.equal(vocab.dictionarySet.has('quixotic'), false, 'Archived resource terms excluded from vocabulary');
      assert.equal(vocab.dictionarySet.has('kintsugi'), false, 'Unpublished event terms excluded from vocabulary');

      // Suggest corrections only for categories that actually have active live items
      const foodItem: ResourceItem = {
        ...sampleBase,
        id: 'dyn-food',
        name: 'Cumming Fresh Groceries',
        category: 'food',
        categoryLabel: 'Food & Meals',
        tagline: 'Weekly produce pantry',
        keyServices: ['Food Pantry']
      };
      const suggestions = suggestSearchCorrections('pantri', [sampleBase, foodItem, draftResource]);
      assert.ok(suggestions.some((s) => s.id === 'food'), 'Expected active food category suggestion');
      assert.ok(!suggestions.some((s) => s.id === 'healthcare'), 'Unpublished-only category must not be suggested');
    }
  }
];

let passed = 0;
for (const t of tests) {
  t.run();
  passed += 1;
  console.log(`PASS: ${t.name}`);
}
console.log(`\nAll ${passed}/${tests.length} search relevance tests passed.`);
