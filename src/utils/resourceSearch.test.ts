import assert from 'node:assert/strict';
import { CATEGORIES, COMMUNITY_EVENTS, COMMUNITY_RESOURCES } from '../data/mockData';
import type { CommunityEvent, ResourceItem } from '../types';
import {
  autocorrectQuery,
  getSearchSuggestions,
  scoreEventMatch,
  scoreResourceMatch,
  singularizeWord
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
  }
];

let passed = 0;
for (const t of tests) {
  t.run();
  passed += 1;
  console.log(`PASS: ${t.name}`);
}
console.log(`\nAll ${passed}/${tests.length} search relevance tests passed.`);
