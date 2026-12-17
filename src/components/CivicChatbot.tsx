
// Import React hooks for state management, DOM references, and lifecycle effects
import React, { useState, useRef, useEffect } from 'react';
// Import Lucide vector icons for chat widget triggers, messaging, phone links, and verified badges
import {
  MessageCircle,
  X,
  Send,
  Sparkles,
  ArrowUpRight,
  ArrowDown,
  Phone,
  Info,
  ShieldCheck,
  ShieldAlert,
  Star,
  Maximize2,
  Minimize2,
  Expand
} from 'lucide-react';
// Import domain type for Forsyth County community resource records
import { CategoryType, ResourceItem } from '../types';
// Import master verified directory listings array
import { COMMUNITY_RESOURCES } from '../data/mockData';
// Import shared typo-tolerant, synonym-aware relevance scorer and immediate autocorrect helper
import { scoreResourceMatch, inferMatchingCategories, autocorrectQuery } from '../utils/resourceSearch';

// Structure representing an individual message bubble in the guide conversation
interface ChatMessage {
  // Unique message identifier
  id: string;
  // Identifies whether the message originated from the visitor or the directory guide
  sender: 'user' | 'guide';
  // Text body displayed inside the message bubble
  text: string;
  // Formatted local time string shown beneath the bubble
  timestamp: string;
  // Directory listings matching the visitor's inquiry
  matchedResources?: ResourceItem[];
  // Follow-up prompt suggestions rendered beneath guide replies
  examplePrompts?: string[];
}

// Props interface passing parent handlers, live published resources, and optional neighbor greeting name into CivicChatbot
interface CivicChatbotProps {
  // Optional live published resources array synced from Supabase
  resources?: ResourceItem[];
  // Callback opening the ResourceDetails modal for a matched listing
  onSelectResource: (resource: ResourceItem) => void;
  // Optional callback launching the safe phone dialing modal
  onInitiateCall?: (phone: string, resourceName: string) => void;
  // Optional visitor nickname displayed inside the initial welcome message
  userName?: string;
  // Optional lookup map of resource IDs starred by the visitor
  starredResources?: Record<string, boolean>;
  // Optional callback toggling the starred status of a resource
  onToggleStar?: (id: string) => void;
}

// Quick-tap category chips shown across the top of the guide drawer
const SUGGESTED_TOPICS = [
  '🥫 Free food pantries',
  '🩺 Free clinic & dental',
  '🤝 Addiction & peer recovery',
  '🌪️ Severe storm & disaster prep',
  '💰 Free AARP tax filing',
  '🎓 Schools & colleges',
  '🔧 Car & home repairs',
  '👶 Childcare & daycare',
  '🌳 Parks & swimming',
  '🆘 Crisis & urgent help'
];

// Configuration describing a single keyword-matched community support topic
interface TopicRoute {
  // Keyword triggers matched against visitor questions
  keywords: string[];
  // Directory category slug passed to the general ranking function
  category: CategoryType;
  // Reply text explaining the category and next steps
  responseText: string;
  // Follow-up question buttons rendered beneath the reply
  examplePrompts: string[];
  // Routes food queries through rankFoodResources so pet food pantries are excluded
  useFoodRanker?: boolean;
  // Falls back to emergency-flagged directory listings if keyword ranking returns empty
  fallbackEmergency?: boolean;
}

// Ordered list of 13 civic topic matchers replacing repetitive conditional branches
const TOPIC_ROUTES: TopicRoute[] = [
  {
    // 1. Urgent crisis, safety, and emergency hotline triggers
    keywords: ['crisis', 'hotline', 'suicide', 'emergency', '988', '211', 'abuse', 'violence', 'haven', 'overdose'],
    category: 'legal-crisis',
    fallbackEmergency: true,
    responseText:
      "If you or someone you know needs urgent help, these services may be useful:\n\n• Suicide & Crisis Lifeline: Dial or text 988 (24/7)\n• Immediate Danger / Medical Emergency: Dial 911\n• Georgia Crisis & Access Line (GCAL): (800) 715-4225\n• Forsyth County Family Haven: (770) 887-1121\n• United Way Helpline: Dial 211\n\nSuggested resources matching your search:",
    examplePrompts: [
      'How do I get emergency rent or utility help?',
      'Where can I find a safe youth support service?',
      'Free crisis counseling and 24/7 support'
    ]
  },
  {
    // 2. Housing stability, emergency shelter, rent, and utility bill assistance triggers
    keywords: ['housing', 'shelter', 'rent', 'eviction', 'utility', 'utilities', 'electric', 'power bill', 'sawnee', 'gas', 'water bill', 'homeless', 'liheap'],
    category: 'housing',
    responseText:
      "Looking for housing or help with utility bills? Here are community resources that may be able to help. Contact each organization to confirm current funding, availability, and eligibility.\n\nWhat kind of assistance do you need most?",
    examplePrompts: [
      'Emergency help with an eviction notice in Forsyth',
      'Past-due Sawnee EMC or Georgia Power bill assistance',
      'Transitional family shelter and housing support'
    ]
  },
  {
    // 3. Human food pantries, groceries, meals, and SNAP/EBT triggers
    keywords: ['food', 'pantry', 'pantries', 'groceries', 'grocery', 'hunger', 'meal', 'meals', 'eat', 'snap', 'ebt', 'food stamps'],
    category: 'food',
    useFoodRanker: true,
    responseText:
      "Looking for groceries or food assistance in Forsyth County? Here are local food-assistance organizations listed in the directory. Availability, hours, inventory, and eligibility can change, so contact the organization before visiting.\n\nWhat kind of food assistance do you need?",
    examplePrompts: [
      'Which food pantries have evening hours?',
      'Can I get food boxes delivered to my family?',
      'Where can I find free baby formula and diapers in Forsyth?'
    ]
  },
  {
    // 4. Healthcare, dental clinics, prescriptions, and mental health counseling triggers
    keywords: ['health', 'clinic', 'doctor', 'dental', 'teeth', 'dentist', 'prescription', 'mental', 'therapy', 'counseling', 'medicaid', 'peachcare', 'uninsured'],
    category: 'healthcare',
    responseText:
      "Looking for medical, dental, or mental health support? Here are community resources that may help. Contact providers to confirm services, costs, and availability.\n\nWhat kind of care are you looking for?",
    examplePrompts: [
      'Where can I find affordable dental care?',
      'Free doctor visits and prescription assistance',
      'Affordable sliding-scale family doctors near Cumming'
    ]
  },
  {
    // 5. Senior services, Meals on Wheels, and caregiver resource triggers
    keywords: ['senior', 'seniors', 'elderly', 'meals on wheels', 'aging', 'medicare', 'caregiver'],
    category: 'seniors',
    responseText:
      "Looking for senior services, meal delivery, or caregiver support? Here are resources serving the community. Contact providers to confirm eligibility and availability.",
    examplePrompts: [
      'How do I ask about Meals on Wheels in Forsyth?',
      'Senior center activities and exercise classes',
      'Support services for family caregivers'
    ]
  },
  {
    // 6. Licensed childcare, infant/toddler daycare, and CAPS subsidy triggers
    keywords: ['childcare', 'daycare', 'baby', 'infant', 'toddler', 'afterschool', 'ymca', 'caps'],
    category: 'childcare',
    responseText:
      "Looking for childcare or daycare? Here are local resources to explore. Contact providers to confirm openings, costs, and eligibility.\n\nWhat age is your child, and what schedule do you need?",
    examplePrompts: [
      'Which daycares accept Georgia CAPS subsidies?',
      'Are there part-time morning preschools available?',
      'After-school programs with financial assistance'
    ]
  },
  {
    // 7. Public K-12 schools, preschools, Lanier Tech, and university triggers
    keywords: ['school', 'schools', 'college', 'university', 'ung', 'lanier tech', 'elementary', 'middle', 'high school', 'preschool', 'pre-k', 'education', 'degree', 'hope grant'],
    category: 'schools',
    responseText:
      "Looking for schools, college programs, or education support? Here are local resources to explore.\n\nWhat program or grade level are you looking into?",
    examplePrompts: [
      'Which elementary schools have dual language immersion?',
      'What programs are available at Lanier Tech?',
      'Where can I find Head Start preschool information?'
    ]
  },
  {
    // 8. Automotive mechanics, plumbing, HVAC, and home maintenance triggers
    keywords: ['repair', 'repairs', 'auto', 'car', 'brake', 'brakes', 'plumb', 'plumbing', 'pipe', 'hvac', 'ac', 'heat', 'handyman', 'roof', 'appliance'],
    category: 'repairs',
    responseText:
      "Looking for help with a vehicle or home repair? Here are local businesses and services listed in the directory. Contact providers to confirm pricing and availability.\n\nWhat needs fixing?",
    examplePrompts: [
      'Who offers emergency plumbing services in Cumming?',
      'Where can I find affordable brake or engine repairs?',
      'Handyman services for home repairs'
    ]
  },
  {
    // 9. Parks, hiking trails, swimming facilities, and local recreation triggers
    keywords: ['park', 'parks', 'sport', 'sports', 'swim', 'pool', 'lake', 'hike', 'trail', 'nature', 'recreation'],
    category: 'sports',
    responseText:
      "Looking for parks, swimming, trails, or recreation? Here are local places to explore. Check official websites for current hours, fees, and closures.\n\nWhat kind of outing are you planning?",
    examplePrompts: [
      'Are there beginner-friendly hiking trails?',
      'Where can we swim at Lake Lanier?',
      'Indoor pools and splash parks near Cumming'
    ]
  },
  {
    // 10. Employment readiness, career grants, GED prep, and public library triggers
    keywords: ['job', 'jobs', 'career', 'work', 'resume', 'library', 'ged', 'esl'],
    category: 'workforce',
    responseText:
      "Looking for job-search help, career training, or library services? Here are local resources to explore.\n\nWhat kind of career or learning support do you need?",
    examplePrompts: [
      'How can I find career training assistance?',
      'Free computer access and resume help in Cumming',
      'Adult GED preparation and English classes'
    ]
  },
  {
    // 11. Storm safety, fire alarms, and disaster recovery triggers
    keywords: ['disaster', 'storm', 'tornado', 'fire', 'smoke', 'alarm', 'red cross', 'ema', 'gema'],
    category: 'emergency',
    responseText:
      "Looking for storm preparation, fire prevention, or disaster recovery information? Here are local emergency and preparedness resources. For immediate danger, call 911.",
    examplePrompts: [
      'Where can I find official storm safety information?',
      'How can I request smoke alarm installation?',
      'How does the Red Cross help after a house fire?'
    ]
  },
  {
    // 12. Substance-use recovery programs, peer coaching, and Naloxone triggers
    keywords: ['recovery', 'addiction', 'sober', 'rehab', 'detox', 'peer', 'narcan', 'naloxone', 'substance', 'alcohol'],
    category: 'recovery',
    responseText:
      "Looking for substance-use recovery information, peer support, or family resources? Here are local organizations to explore. Contact providers to confirm current services.",
    examplePrompts: [
      'Where can I find peer recovery support in Cumming?',
      'What recovery support services are available?',
      'Where can I find information about Naloxone?'
    ]
  },
  {
    // 13. Free tax preparation, Medicare SHIP counseling, and financial coaching triggers
    keywords: ['tax', 'taxes', 'aarp', 'vita', 'credit', 'debt', 'ship', 'financial'],
    category: 'tax-finance',
    responseText:
      "Looking for free tax preparation, financial counseling, or Medicare assistance? Here are community resources to explore. Contact providers to confirm appointments and eligibility.",
    examplePrompts: [
      'How do I find free tax preparation?',
      'Medicare counseling resources in Forsyth County',
      'Nonprofit credit counseling and debt support'
    ]
  },
  {
    // 14. Local restaurants, cafes, family dining, and eateries triggers
    keywords: ['restaurant', 'restaurants', 'resturant', 'resturants', 'dining', 'diner', 'cafe', 'bistro', 'eat out', 'takeout', 'lunch', 'dinner'],
    category: 'dining',
    responseText:
      "Looking for local restaurants or family dining spots around Cumming and Forsyth County? Here are community restaurants listed in the directory:",
    examplePrompts: [
      'Family-friendly restaurants near downtown Cumming',
      'Casual lunch and dinner spots in Forsyth',
      'Where can I get free groceries or food boxes?'
    ]
  },
  {
    // 15. Public transit, Access Forsyth Dial-A-Ride, and medical ride triggers
    keywords: ['transit', 'bus', 'ride', 'rides', 'transportation', 'dial-a-ride', 'van', 'shuttle'],
    category: 'transportation',
    responseText:
      "Looking for local rides, wheelchair-accessible transit, or Access Forsyth Dial-A-Ride information? Here are transportation resources in Forsyth County:",
    examplePrompts: [
      'How do I book Access Forsyth Dial-A-Ride?',
      'Rides to medical appointments in Cumming',
      'Wheelchair accessible transportation options'
    ]
  },
  {
    // 16. Military veterans, VA benefits, and PTSD peer counseling triggers
    keywords: ['veteran', 'veterans', 'military', 'va', 'vfw', 'army', 'ptsd'],
    category: 'veterans',
    responseText:
      "Looking for veteran empowerment services, VA benefits assistance, or military family support? Here are local veteran resources:",
    examplePrompts: [
      'Where can veterans get help with VA benefits?',
      'PTSD peer counseling and service dog programs',
      'VFW post contact details in Cumming'
    ]
  },
  {
    // 17. Animal services, pet adoption, rabies vaccines, and pet pantries triggers
    keywords: ['animal', 'animals', 'pet', 'pets', 'dog', 'cat', 'vet', 'rabies', 'microchip', 'spay', 'neuter', 'parc', 'humane'],
    category: 'animals',
    responseText:
      "Looking for pet adoptions, low-cost vaccines, microchipping, or pet food support in Forsyth County? Here are local animal services:",
    examplePrompts: [
      'Where can I find low-cost rabies vaccines or microchips?',
      'Forsyth County pet adoption center hours',
      'Lost and found pet assistance'
    ]
  },
  {
    // 18. Disability advocacy, assistive equipment, and adaptive programs triggers
    keywords: ['disability', 'disabilities', 'disabled', 'wheelchair', 'autism', 'special needs', 'adaptive'],
    category: 'disability',
    responseText:
      "Looking for disability advocacy, independent living support, or assistive equipment loans? Here are local accessibility and disability resources:",
    examplePrompts: [
      'Where can I borrow durable medical equipment?',
      'Independent living skills and accessibility help',
      'Special Olympics programs in Forsyth'
    ]
  },
  {
    // 19. Free civil legal aid, eviction defense, and courthouse self-help triggers
    keywords: ['legal', 'lawyer', 'attorney', 'court', 'courthouse', 'divorce', 'custody', 'pro se', 'eviction defense'],
    category: 'legal',
    responseText:
      "Looking for free civil legal aid, courthouse self-help packets, or housing tenant rights help? Here are legal assistance resources:",
    examplePrompts: [
      'Free legal help for eviction or tenant disputes',
      'Where is the Forsyth County Law Library?',
      'Protective orders and family law packets'
    ]
  },
  {
    // 20. Youth programs, teen mentoring, and family support triggers
    keywords: ['youth', 'teen', 'teens', 'boys and girls', 'mentoring', 'diapers', 'parenting'],
    category: 'youth-family',
    responseText:
      "Looking for youth mentoring, afterschool clubs, or family support services? Here are local youth and family organizations:",
    examplePrompts: [
      'Afterschool tutoring and STEM programs for kids',
      'Support groups and parenting classes for families',
      'Youth sports and leadership programs'
    ]
  }
];

// Word-boundary and typo-tolerant matching helper for route keywords
function matchesWordBoundary(text: string, keyword: string): boolean {
  // Apply strict boundary regex for short search terms 4 characters or fewer
  if (keyword.length <= 4) {
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(text);
  }

  // Match directly or via inferred category aliases (handles misspellings like "resturants")
  if (text.toLowerCase().includes(keyword.toLowerCase())) {
    return true;
  }

  return false;
}

// General resource relevance scoring algorithm powered by shared typo-tolerant search utility
function rankResources(
  query: string,
  directory: ResourceItem[],
  categoryFilter?: string
): ResourceItem[] {
  const inferred = inferMatchingCategories(query);

  // Score every directory listing; only apply category tie-breakers to listings that genuinely matched the query
  const scored = directory
    .map(res => {
      const baseScore = scoreResourceMatch(res, query);
      if (baseScore <= 0) {
        return { res, score: 0 };
      }
      let score = baseScore;
      if (categoryFilter && res.category === categoryFilter) {
        score += 250;
      }
      if (inferred.includes(res.category)) {
        score += 100;
      }
      return { res, score };
    })
    .filter(item => item.score > 0);

  // Sort strictly descending by relevance score and de-duplicate
  return scored
    .sort((a, b) => {
      const scoreDiff = b.score - a.score;
      return scoreDiff !== 0 ? scoreDiff : a.res.name.localeCompare(b.res.name);
    })
    .map(item => item.res)
    .filter(
      (resource, index, resources) =>
        resources.findIndex(item => item.id === resource.id) === index
    );
}

// Specialized ranking algorithm prioritizing human food assistance and filtering out pet pantries
function rankFoodResources(query: string, directory: ResourceItem[]): ResourceItem[] {
  // Array of animal, shelter, and pet-related keywords used to identify pet services
  const petTerms = [
    'pet food',
    'animal services',
    'animal shelter',
    'dog food',
    'cat food',
    'companion pets',
    'pet pantry',
    'pets',
    'humane society'
  ];

  // Array of grocery, pantry, and food-assistance terms used for relevance scoring
  const groceryTerms = [
    'food',
    'grocery',
    'groceries',
    'pantry',
    'pantries',
    'hunger',
    'meal',
    'meals',
    'food bank',
    'food assistance',
    'emergency food',
    'fresh produce',
    'food boxes',
    'snap',
    'ebt',
    'nutrition'
  ];

  // Convert incoming user question to lowercase for case-insensitive matching
  const queryLower = query.toLowerCase();

  // Filter active directory ensuring only human food resources are included
  return directory
    .filter(res => {
      // Extract category string
      const category = (res.category || '').toLowerCase();

      // Aggregate all searchable text fields for this organization
      const searchableText = [
        res.name,
        res.categoryLabel,
        res.tagline,
        res.description,
        ...(res.keyServices || [])
      ].join(' ').toLowerCase();

      // Check if resource belongs to the food domain
      const isFoodCategory =
        category === 'food' ||
        (res.categoryLabel || '').toLowerCase().includes('food');

      // Check if resource contains pet or animal shelter terms
      const isPetResource = petTerms.some(term =>
        searchableText.includes(term)
      );

      // Return true only if it is a food resource and NOT an animal service
      return isFoodCategory && !isPetResource;
    })
    .map(res => {
      // Combine text properties for keyword scoring
      const searchableText = [
        res.name,
        res.tagline,
        res.description,
        ...(res.keyServices || [])
      ].join(' ').toLowerCase();

      // Initialize base food score
      let score = 0;

      // Add 5 points for each grocery term present in the listing
      for (const term of groceryTerms) {
        if (searchableText.includes(term)) {
          score += 5;
        }
      }

      // Add 20 points if title explicitly mentions food pantry or emergency food
      if (/food pantry|food bank|emergency food/i.test(res.name)) {
        score += 20;
      }

      // Add 15 points if key services include fresh groceries or food boxes
      if (/groceries|food boxes|fresh produce/i.test(
        (res.keyServices || []).join(' ')
      )) {
        score += 15;
      }

      // Add 10 points if user requested emergency aid and resource handles urgent needs
      if (
        queryLower.includes('emergency') &&
        /emergency|immediate/i.test(searchableText)
      ) {
        score += 10;
      }

      // Add 15 points if user searched for government food benefits (SNAP/EBT) and provider offers help
      if (
        queryLower.includes('snap') ||
        queryLower.includes('ebt') ||
        queryLower.includes('food stamps')
      ) {
        if (/snap|ebt|food stamps/i.test(searchableText)) {
          score += 15;
        }
      }

      // Return resource paired with computed relevance score
      return { res, score };
    })
    // Exclude resources with zero keyword hits
    .filter(item => item.score > 0)
    // Sort descending by highest relevance score
    .sort((a, b) => b.score - a.score)
    // Return sorted array of ResourceItem objects
    .map(item => item.res);
}

// Supported sizing presets for the chatbot dialog plus custom drag dimensions
type ChatSizeMode = 'compact' | 'large' | 'maximized' | 'custom';

// Interactive local directory guide widget helping neighbors search Forsyth County resources
export const CivicChatbot: React.FC<CivicChatbotProps> = ({
  resources = COMMUNITY_RESOURCES,
  onSelectResource,
  onInitiateCall,
  userName = '',
  starredResources = {},
  onToggleStar
}) => {
  // Controls whether the guide drawer is open or minimized as a floating pill
  const [isOpen, setIsOpen] = useState(false);
  // Controlled text value typed into the bottom message composer
  const [inputMessage, setInputMessage] = useState('');
  // Displays animated typing dots briefly while computing directory matches
  const [isTyping, setIsTyping] = useState(false);

  // Controls dialog dimensions via preset modes or custom drag-to-resize dimensions
  const [sizeMode, setSizeMode] = useState<ChatSizeMode>('compact');
  // Stores exact pixel width and height when the user drags the resize handle
  const [customSize, setCustomSize] = useState<{ width: number; height: number } | null>(null);
  // Displays a dismissible prompt asking the user if they want to maximize the chat
  const [showMaximizePrompt, setShowMaximizePrompt] = useState(true);
  // Tracks whether a newly posted guide reply is waiting for the user without auto-scrolling
  const [hasNewAnswer, setHasNewAnswer] = useState(false);
  // Stores the DOM key of the latest guide answer so the user can jump straight to it
  const [latestAnswerId, setLatestAnswerId] = useState<string | null>(null);
  // Controls visibility of the collapsible search tips box above the input bar
  const [showSearchTips, setShowSearchTips] = useState(false);

  // Stores the active reply delay timer ID for safe cleanup and cancellation
  const timerRef = useRef<number | null>(null);
  // Ref pointing to the dialog container for measuring bounds during drag-resize
  const dialogRef = useRef<HTMLDivElement>(null);
  // Ref pointing to the scrollable message thread container
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  // Map of message IDs to their rendered DOM nodes for targeted jump-to-answer scrolling
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Tracks resource IDs whose full details panel is expanded inside a chat card
  const [expandedResources, setExpandedResources] = useState<Set<string>>(new Set());
  // Tracks resource IDs whose plain-language summary box is expanded
  const [explainedResources, setExplainedResources] = useState<Set<string>>(new Set());
  // Tracks message IDs where the visitor clicked to reveal more than the first 3 matches
  const [showAllResults, setShowAllResults] = useState<Set<string>>(new Set());

  // Remembers the previous primary topic so follow-up questions keep context
  const [lastTopic, setLastTopic] = useState('');
  // Stores the full ranked list from the last query to support "show more" pagination
  const [lastMatchedResources, setLastMatchedResources] = useState<ResourceItem[]>([]);
  // Tracks the pagination offset when stepping through extra matched resources
  const [nextResourceIndex, setNextResourceIndex] = useState(3);

  // Conversation history initialized with a helpful Forsyth County welcome prompt
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      sender: 'guide',
      text:
        "Hey there! Need directions or a phone number? I help folks find what they need around Cumming and Forsyth County. That covers hot meals, clinics, local mechanics, schools, or emergency housing.\n\nTo get started, tell me what you need, or try one of these examples:",
      timestamp: 'Just now',
      examplePrompts: [
        'Where can I get emergency groceries today?',
        'Free dental clinic for a toothache',
        'Emergency 24/7 plumbing repair in Cumming'
      ]
    }
  ]);

  // Toggle a string ID inside any Set-backed React state hook
  const toggleSetId = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    id: string
  ) => {
    setter(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Clear any pending simulated typing timeout if the component unmounts
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  // Scroll smoothly to the top of the latest guide answer only when the user asks to view it
  const handleJumpToAnswer = () => {
    if (latestAnswerId && messageRefs.current[latestAnswerId]) {
      messageRefs.current[latestAnswerId]?.scrollIntoView({
        behavior: 'smooth',
        block: 'start'
      });
    } else if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({
        top: scrollContainerRef.current.scrollHeight,
        behavior: 'smooth'
      });
    }
    setHasNewAnswer(false);
  };

  // Dismiss the new-answer notice automatically once the user scrolls to view the latest reply
  const handleThreadScroll = () => {
    if (!hasNewAnswer || !latestAnswerId || !scrollContainerRef.current) return;
    const container = scrollContainerRef.current;
    const target = messageRefs.current[latestAnswerId];
    if (!target) return;
    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    if (targetRect.top <= containerRect.bottom - 40) {
      setHasNewAnswer(false);
    }
  };

  // Apply one of the quick size presets (compact, large, or full-screen maximized)
  const handleSelectSizePreset = (mode: Exclude<ChatSizeMode, 'custom'>) => {
    setSizeMode(mode);
    setCustomSize(null);
    if (mode !== 'compact') {
      setShowMaximizePrompt(false);
    }
  };

  // Handle dragging the top-left arrow to resize freely, or clicking/tapping it to toggle larger view
  const handleResizePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const dialogEl = dialogRef.current;
    if (!dialogEl) return;

    const rect = dialogEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startWidth = rect.width;
    const startHeight = rect.height;
    let didDrag = false;

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (!didDrag && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 4) {
        return;
      }
      didDrag = true;
      const maxWidth = Math.max(320, window.innerWidth - 24);
      const maxHeight = Math.max(360, window.innerHeight - 24);
      const nextWidth = Math.min(maxWidth, Math.max(320, Math.round(startWidth + (startX - moveEvent.clientX))));
      const nextHeight = Math.min(maxHeight, Math.max(360, Math.round(startHeight + (startY - moveEvent.clientY))));
      setSizeMode('custom');
      setCustomSize({ width: nextWidth, height: nextHeight });
      setShowMaximizePrompt(false);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', cleanup);
    };

    const onPointerUp = () => {
      cleanup();
      if (!didDrag) {
        handleSelectSizePreset(sizeMode === 'compact' ? 'large' : 'compact');
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', cleanup);
  };

  // Process a visitor message, handle pagination or follow-up context, and append the directory reply
  const handleSendMessage = (textToSend?: string) => {
    // Resolve message text from button tap parameter or form input state
    const query = (textToSend || inputMessage).trim();
    // Ignore blank submissions
    if (!query) return;

    // Lowercase query copy for checking pagination and follow-up keywords
    const normalizedQuery = query.toLowerCase();

    // Detect requests asking for the next batch of previously matched resources
    const isMoreRequest = [
      'show me more',
      'show more',
      'more resources',
      'more results',
      'next resources',
      'next results'
    ].some(term => normalizedQuery.includes(term));

    // Phrases indicating the visitor is asking a follow-up about the previous topic
    const followUpTerms = [
      'which ones',
      'what about',
      'are any',
      'do they',
      'how about',
      'those',
      'them',
      'they',
      'their'
    ];

    // Treat pagination requests or contextual pronouns as follow-up queries
    const isFollowUp =
      isMoreRequest ||
      followUpTerms.some(term => normalizedQuery.includes(term));

    // Format current time for the user bubble timestamp
    const userTimestamp = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit'
    });

    // Append the visitor's message immediately and clear the composer
    setMessages(prev => [
      ...prev,
      {
        id: `user-${Date.now()}`,
        sender: 'user',
        text: query,
        timestamp: userTimestamp
      }
    ]);
    setInputMessage('');
    setIsTyping(true);

    // Cancel any existing reply timer before scheduling the next response
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }

    // Schedule directory lookup response after a brief natural pause
    timerRef.current = window.setTimeout(() => {
      let responseText = '';
      let matched: ResourceItem[] | undefined;
      let examplePrompts: string[] = [];

      if (isMoreRequest) {
        // Slice the next three unseen resources from the saved match list
        const nextResources = lastMatchedResources.slice(
          nextResourceIndex,
          nextResourceIndex + 3
        );

        if (nextResources.length > 0) {
          matched = nextResources;
          responseText = `Here are the next ${nextResources.length} resources matching your search:`;
          setNextResourceIndex(nextResourceIndex + nextResources.length);
        } else {
          matched = [];
          responseText =
            'You have viewed all the matching resources. Try searching for another type of assistance.';
        }
      } else {
        // Combine follow-up questions with the prior topic and immediately autocorrect spelling
        const rawSearchQuery =
          isFollowUp && lastTopic ? `${lastTopic} ${query}` : query;
        const auto = autocorrectQuery(rawSearchQuery);
        const searchQuery = auto.wasCorrected ? auto.correctedQuery : rawSearchQuery;

        // Run local rule-based category and keyword matching
        const result = matchDirectoryQuery(searchQuery);

        responseText = auto.wasCorrected
          ? `Autocorrected “${rawSearchQuery}” → “${auto.correctedQuery}”:\n\n${result.responseText}`
          : result.responseText;
        examplePrompts = result.examplePrompts || [];
        matched = result.matched || [];

        // Store results for subsequent pagination or follow-up filtering
        if (!isFollowUp) {
          setLastTopic(searchQuery);
          setLastMatchedResources(matched);
          setNextResourceIndex(3);
        } else if (matched.length > 0) {
          setLastMatchedResources(matched);
          setNextResourceIndex(3);
        }
      }

      // Format timestamp and unique message ID for the guide response bubble
      const guideTimestamp = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit'
      });
      const guideMessageId = `guide-${Date.now()}`;

      // Append guide reply without auto-scrolling and notify the user that the answer is ready
      setMessages(prev => [
        ...prev,
        {
          id: guideMessageId,
          sender: 'guide',
          text: responseText,
          timestamp: guideTimestamp,
          matchedResources: matched,
          examplePrompts
        }
      ]);
      setLatestAnswerId(guideMessageId);
      setHasNewAnswer(true);

      setIsTyping(false);
      timerRef.current = null;
    }, 450);
  };

  // Route visitor text through topic rules and return ranked Forsyth County directory listings
  const matchDirectoryQuery = (
    query: string
  ): {
    responseText: string;
    matched?: ResourceItem[];
    examplePrompts?: string[];
  } => {
    // Check each priority topic route sequentially until a keyword matches
    for (const route of TOPIC_ROUTES) {
      if (route.keywords.some(kw => matchesWordBoundary(query, kw))) {
        // Score food queries with pet-pantry filtering, otherwise use general relevance ranking
        const ranked = route.useFoodRanker
          ? rankFoodResources(query, resources)
          : rankResources(query, resources, route.category);

        // Fall back to emergency-flagged services when urgent crisis routes find no direct hits
        const matches =
          route.fallbackEmergency && ranked.length === 0
            ? resources.filter(r => r.isEmergency)
            : ranked;

        // Return category-tailored response message, matched listings, and follow-up suggestions
        return {
          responseText: route.responseText,
          matched: matches,
          examplePrompts: route.examplePrompts
        };
      }
    }

    // Fall back to typo-tolerant category inference so misspelled queries still match their topic route
    const inferredCategories = inferMatchingCategories(query);
    if (inferredCategories.length > 0) {
      const inferredRoute = TOPIC_ROUTES.find(r => inferredCategories.includes(r.category));
      if (inferredRoute) {
        const ranked = inferredRoute.useFoodRanker
          ? rankFoodResources(query, resources)
          : rankResources(query, resources, inferredRoute.category);

        const matches =
          inferredRoute.fallbackEmergency && ranked.length === 0
            ? resources.filter(r => r.isEmergency)
            : ranked;

        return {
          responseText: inferredRoute.responseText,
          matched: matches,
          examplePrompts: inferredRoute.examplePrompts
        };
      }
    }

    // Run full-directory keyword scoring when no specific topic rule matched
    const rankedGeneral = rankResources(query, resources);

    // Return ranked matches if one or more directory entries scored high enough
    if (rankedGeneral.length > 0) {
      const topName = rankedGeneral[0].name;

      return {
        responseText:
          "Here are some community resources that may match your search in Forsyth County. Check each listing for details and contact the organization to confirm current services.\n\nCould you tell me a little more about what you need?",
        matched: rankedGeneral,
        examplePrompts: [
          `What are the hours and phone number for ${topName}?`,
          'Are there free or reduced-cost options?',
          'Show me more resources in Cumming'
        ]
      };
    }

    // Return fallback referral helplines when no directory listings matched
    return {
      responseText:
        "I couldn't find a direct directory listing matching those keywords. You can try a different search or contact these referral services for additional help:\n\n• United Way: Dial 211 for community referrals\n• Forsyth County Government Information: (770) 781-2101\n\nYou can also try one of these topics:",
      matched: [],
      examplePrompts: [
        'Where can I get emergency groceries?',
        'Find a clinic or dentist',
        'Emergency rent or utility assistance'
      ]
    };
  };

  return (
    <>
      {/* Floating bottom-right launcher pill shown whenever the drawer is closed */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="fixed bottom-3 right-3 sm:bottom-4 sm:right-5 z-40 rounded-full bg-amber-700 hover:bg-amber-800 hover:scale-105 px-3.5 py-2 sm:px-4 sm:py-2.5 text-white shadow-xl transition-all duration-200 cursor-pointer flex items-center gap-1.5 sm:gap-2 max-w-[calc(100vw-2rem)] focus:outline-none focus:ring-4 focus:ring-amber-500/40 print:hidden group shrink-0"
          aria-label="Open CivicBridge Interactive Guide"
        >
          <div className="relative shrink-0">
            <MessageCircle className="w-4 h-4 sm:w-4.5 sm:h-4.5 transition-transform group-hover:scale-110" />
            <span className="absolute -top-0.5 -right-0.5 flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
          </div>

          <span className="text-xs font-bold tracking-wide whitespace-nowrap">
            Ask a Neighbor
          </span>
        </button>
      )}

      {/* Expanded directory guide dialog supporting presets, custom drag-resizing, and non-scrolling answer alerts */}
      {isOpen && (
        <div
          ref={dialogRef}
          role="dialog"
          aria-label="CivicBridge Interactive Guide"
          style={
            sizeMode === 'custom' && customSize
              ? { width: `${customSize.width}px`, height: `${customSize.height}px` }
              : undefined
          }
          className={`fixed z-50 bg-white rounded-2xl shadow-2xl border border-stone-200 flex flex-col overflow-hidden animate-in fade-in slide-in-from-bottom-5 duration-200 print:hidden ${
            sizeMode === 'maximized'
              ? 'inset-2 sm:inset-4 md:inset-6 w-auto h-auto'
              : sizeMode === 'large'
              ? 'bottom-3 right-3 sm:bottom-6 sm:right-6 w-[calc(100vw-1.5rem)] sm:w-[640px] md:w-[740px] h-[82vh] max-h-[90vh]'
              : sizeMode === 'custom'
              ? 'bottom-3 right-3 sm:bottom-6 sm:right-6 max-w-[calc(100vw-1.5rem)] max-h-[calc(100vh-1.5rem)]'
              : 'bottom-4 right-4 sm:bottom-6 sm:right-6 w-[calc(100vw-2rem)] sm:w-[420px] h-[560px] max-h-[85vh]'
          }`}
        >
          {/* Dialog header showing adjustable resize arrow, guide branding, size controls, and close button */}
          <header className="bg-amber-800 text-white px-3 py-3 flex items-center justify-between gap-2 shrink-0 shadow-xs">
            <div className="flex items-center gap-2 min-w-0">
              {/* Prominent top-left diagonal arrow handle for dragging to any size or clicking to expand */}
              {sizeMode !== 'maximized' && (
                <button
                  type="button"
                  onPointerDown={handleResizePointerDown}
                  title="Drag arrow to resize freely, or click to toggle larger size"
                  aria-label="Drag arrow to resize chat window or click to toggle larger size"
                  className="w-9 h-9 rounded-xl bg-amber-100 hover:bg-white active:scale-95 text-amber-950 border-2 border-amber-300 shadow-sm flex items-center justify-center cursor-nwse-resize touch-none shrink-0 transition-all"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="w-5 h-5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 5l14 14" />
                    <path d="M12 5H5v7" />
                    <path d="M12 19h7v-7" />
                  </svg>
                </button>
              )}

              <div className="p-1.5 bg-amber-700/80 rounded-lg shrink-0">
                <MessageCircle className="w-5 h-5 text-amber-100" />
              </div>

              <div className="min-w-0">
                <h2 className="text-sm font-bold font-serif leading-tight truncate">
                  CivicBridge Guide
                </h2>

                <span className="text-[11px] text-amber-200/90 flex items-center gap-1 font-mono truncate">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"></span>
                  Active · {resources.length} Local Places
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {/* Toggle medium expanded size */}
              <button
                type="button"
                onClick={() => handleSelectSizePreset(sizeMode === 'large' ? 'compact' : 'large')}
                title={sizeMode === 'large' ? 'Restore default width' : 'Wider reading view'}
                aria-label={sizeMode === 'large' ? 'Restore default width' : 'Wider reading view'}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  sizeMode === 'large'
                    ? 'bg-amber-950/60 text-white'
                    : 'text-amber-200 hover:text-white hover:bg-amber-700/60'
                }`}
              >
                <Expand className="w-4 h-4" />
              </button>

              {/* Toggle full-viewport maximize mode */}
              <button
                type="button"
                onClick={() => handleSelectSizePreset(sizeMode === 'maximized' ? 'compact' : 'maximized')}
                title={sizeMode === 'maximized' ? 'Restore chat size' : 'Maximize chat to full screen'}
                aria-label={sizeMode === 'maximized' ? 'Restore chat size' : 'Maximize chat to full screen'}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  sizeMode === 'maximized'
                    ? 'bg-amber-950/60 text-white'
                    : 'text-amber-200 hover:text-white hover:bg-amber-700/60'
                }`}
              >
                {sizeMode === 'maximized' ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 text-amber-200 hover:text-white hover:bg-amber-700/60 rounded-lg transition-colors cursor-pointer"
                aria-label="Close guide"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </header>

          {/* Horizontally scrollable quick-topic suggestion chips */}
          <div className="bg-stone-50 border-b border-stone-200 p-2 overflow-x-auto scrollbar-none flex gap-1.5 shrink-0">
            {SUGGESTED_TOPICS.map((topic, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() =>
                  // Strip the leading emoji prefix before running directory search
                  handleSendMessage(topic.replace(/^[^\s]+\s/, ''))
                }
                className="whitespace-nowrap px-2.5 py-1 text-[11px] font-medium bg-white hover:bg-amber-50 text-stone-700 hover:text-amber-900 border border-stone-200 rounded-full transition-colors cursor-pointer shrink-0"
              >
                {topic}
              </button>
            ))}
          </div>

          {/* Prompt inviting the visitor to maximize or freely drag-resize the window to their liking */}
          {showMaximizePrompt && sizeMode === 'compact' && (
            <div className="bg-amber-50/90 border-b border-amber-200 px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-amber-950 shrink-0">
              <div className="min-w-0">
                <span className="font-semibold">Want more room to read answers?</span>{' '}
                <span className="text-amber-900/80 hidden sm:inline">
                  Maximize or drag the top-left arrow to resize to your liking.
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSelectSizePreset('large')}
                  className="px-2 py-0.5 rounded-md bg-white hover:bg-amber-100 border border-amber-300 font-semibold text-amber-900 cursor-pointer"
                >
                  Wider
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectSizePreset('maximized')}
                  className="px-2 py-0.5 rounded-md bg-amber-800 hover:bg-amber-900 text-white font-semibold cursor-pointer"
                >
                  Maximize
                </button>
                <button
                  type="button"
                  onClick={() => setShowMaximizePrompt(false)}
                  className="p-0.5 text-amber-800/70 hover:text-amber-950 cursor-pointer"
                  aria-label="Dismiss maximize suggestion"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Reset/preset strip shown when the user custom-resized or expanded the dialog */}
          {sizeMode !== 'compact' && (
            <div className="bg-stone-100 border-b border-stone-200 px-3 py-1 flex items-center justify-between gap-2 text-[10.5px] text-stone-600 shrink-0">
              <span>
                {sizeMode === 'custom'
                  ? 'Custom size · Drag top-left arrow anytime to adjust'
                  : sizeMode === 'maximized'
                  ? 'Full-screen view'
                  : 'Expanded view · Drag top-left arrow to adjust'}
              </span>
              <button
                type="button"
                onClick={() => handleSelectSizePreset('compact')}
                className="font-bold text-amber-800 hover:text-amber-950 underline cursor-pointer"
              >
                Reset size
              </button>
            </div>
          )}

          {/* Scrollable message thread containing bubbles, resource cards, and follow-up prompts */}
          <div
            ref={scrollContainerRef}
            onScroll={handleThreadScroll}
            className="flex-1 p-3.5 overflow-y-auto space-y-3.5 bg-stone-50/50"
          >
            {messages.map(msg => {
              // Personalize the initial welcome greeting when the visitor has saved a name
              const displayText =
                msg.id === 'welcome' && userName
                  ? msg.text.replace('Hey there!', `Hey there, ${userName}!`)
                  : msg.text;

              return (
                <div
                  key={msg.id}
                  ref={el => {
                    messageRefs.current[msg.id] = el;
                  }}
                  className={`flex flex-col ${
                    msg.sender === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[92%] p-3 rounded-2xl text-xs leading-relaxed shadow-2xs ${
                      msg.sender === 'user'
                        ? 'bg-amber-800 text-white rounded-tr-none'
                        : 'bg-white text-stone-800 border border-stone-200 rounded-tl-none space-y-2.5'
                    }`}
                  >
                    {/* Message body preserving multi-line formatting */}
                    <p className="whitespace-pre-line">{displayText}</p>

                    {/* Compact directory cards matching the user's inquiry */}
                    {msg.matchedResources && msg.matchedResources.length > 0 && (
                      <div className="space-y-2 pt-1.5 border-t border-stone-100">
                        <span className="text-[10px] font-mono uppercase text-stone-500 block font-bold">
                          Matching Community Resources:
                        </span>

                        {msg.matchedResources
                          .slice(0, showAllResults.has(msg.id) ? undefined : 3)
                          .map(res => (
                            // Mini resource card embedded inside the guide reply
                            <div
                              key={res.id}
                              className="p-2.5 bg-stone-50 border border-stone-200 rounded-xl hover:border-amber-700/50 transition-colors space-y-1.5"
                            >
                              {/* Category badge, Verified pill, title, and cost tag */}
                              <div className="flex items-start justify-between gap-1">
                                <div>
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[10px] font-semibold text-amber-800 uppercase block">
                                      {res.categoryLabel}
                                    </span>

                                    {res.isVerified === true ? (
                                      <span className="inline-flex items-center gap-0.5 text-[9.5px] text-emerald-800 font-mono font-medium">
                                        <ShieldCheck className="w-2.5 h-2.5 text-emerald-600" />
                                        Verified
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-0.5 text-[9.5px] text-amber-800 font-mono font-medium">
                                        <ShieldAlert className="w-2.5 h-2.5 text-amber-700" />
                                        Pending Review
                                      </span>
                                    )}
                                  </div>

                                  <strong className="text-xs text-stone-900 block font-serif leading-tight mt-0.5">
                                    {res.name}
                                  </strong>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-stone-200/70 text-stone-700">
                                    {res.cost}
                                  </span>

                                  {onToggleStar && (
                                    <button
                                      type="button"
                                      onClick={() => onToggleStar(res.id)}
                                      aria-pressed={!!starredResources[res.id]}
                                      aria-label={starredResources[res.id] ? `Remove star from ${res.name}` : `Star ${res.name}`}
                                      title={starredResources[res.id] ? 'Remove star' : 'Star resource'}
                                      className={`p-1 rounded border transition-colors cursor-pointer ${
                                        starredResources[res.id]
                                          ? 'bg-amber-50 border-amber-300 text-amber-600'
                                          : 'bg-white border-stone-200 text-stone-400 hover:text-amber-600'
                                      }`}
                                    >
                                      <Star
                                        className={`w-3 h-3 ${starredResources[res.id] ? 'fill-amber-500 text-amber-600' : ''}`}
                                        aria-hidden="true"
                                      />
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* Eligibility callout strip */}
                              <div className="p-1.5 bg-amber-50/70 rounded-lg border border-amber-200/60 text-[10.5px] text-stone-700 flex items-start gap-1">
                                <Info className="w-3 h-3 text-amber-800 shrink-0 mt-0.5" />

                                <span className="leading-snug">
                                  <strong>Eligibility:</strong> {res.eligibility}
                                </span>
                              </div>

                              {/* Toggle button expanding full address, hours, services, and website */}
                              <button
                                type="button"
                                onClick={() => toggleSetId(setExpandedResources, res.id)}
                                className="text-[11px] font-bold text-amber-800 hover:text-amber-950 underline py-1"
                              >
                                {expandedResources.has(res.id) ? 'Show Less' : 'Learn More'}
                              </button>

                              {/* Collapsible organization logistics details */}
                              {expandedResources.has(res.id) && (
                                <div className="mt-2 space-y-2 text-[11px] text-stone-700 border-t border-stone-200 pt-2">
                                  <p>
                                    <strong>Description:</strong> {res.description}
                                  </p>

                                  <p>
                                    <strong>Address:</strong> {res.address}
                                  </p>

                                  <p>
                                    <strong>Hours:</strong> {res.hours}
                                  </p>

                                  <p>
                                    <strong>Languages:</strong>{' '}
                                    {res.languages?.join(', ') || 'Not listed'}
                                  </p>

                                  <p>
                                    <strong>Services:</strong>{' '}
                                    {res.keyServices?.join(', ') || 'Not listed'}
                                  </p>

                                  <p>
                                    <strong>Requirements:</strong>{' '}
                                    {res.intakeRequirements?.join(', ') || 'Contact provider for details'}
                                  </p>

                                  {res.website && /^https?:\/\//i.test(res.website.trim()) && (
                                    <a
                                      href={res.website.trim()}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-block text-amber-800 font-bold underline"
                                    >
                                      Visit Official Website
                                    </a>
                                  )}
                                </div>
                              )}

                              {/* Toggle button expanding a plain-language summary of how the provider helps */}
                              <button
                                type="button"
                                onClick={() => toggleSetId(setExplainedResources, res.id)}
                                className="text-[11px] font-bold text-amber-800 hover:text-amber-950 underline py-1"
                              >
                                {explainedResources.has(res.id)
                                  ? 'Hide Explanation'
                                  : 'Explain Further'}
                              </button>

                              {/* Collapsible summary panel explaining key offerings, cost, and intake expectations */}
                              {explainedResources.has(res.id) && (
                                <div className="mt-1 p-2.5 bg-amber-50 rounded-lg border border-amber-200 text-[11px] text-stone-700 space-y-1.5">
                                  <strong className="text-amber-900">
                                    How this resource may help:
                                  </strong>

                                  <p>
                                    {res.description ||
                                      'A detailed description is not currently available in the directory.'}
                                  </p>

                                  {res.keyServices?.length > 0 && (
                                    <p>
                                      <strong>Available services:</strong>{' '}
                                      {res.keyServices.join(', ')}.
                                    </p>
                                  )}

                                  <p>
                                    <strong>Cost:</strong>{' '}
                                    {res.cost || 'Contact the provider for pricing.'}
                                  </p>

                                  <p>
                                    <strong>Eligibility:</strong>{' '}
                                    {res.eligibility || 'Contact the provider to confirm eligibility.'}
                                  </p>

                                  <p className="text-stone-500 italic">
                                    Contact the organization directly to confirm current services and requirements.
                                  </p>
                                </div>
                              )}

                              {/* Card footer with direct click-to-call link and full details modal trigger */}
                              <div className="flex items-center justify-between gap-2 pt-1 border-t border-stone-200/60">
                                <a
                                  href={`tel:${res.phone.replace(/[^\d+]/g, '')}`}
                                  onClick={e => {
                                    if (onInitiateCall) {
                                      e.preventDefault();
                                      onInitiateCall(res.phone, res.name);
                                    }
                                  }}
                                  className="text-[11px] text-stone-600 hover:text-amber-800 flex items-center gap-1 font-mono font-medium hover:underline"
                                  title={`Call ${res.name} at ${res.phone}`}
                                >
                                  <Phone className="w-3 h-3 text-stone-400" />
                                  <span>{res.phone}</span>
                                </a>

                                <button
                                  type="button"
                                  onClick={() => onSelectResource(res)}
                                  className="text-[11px] text-amber-800 hover:text-amber-950 font-bold flex items-center gap-0.5 underline cursor-pointer"
                                >
                                  <span>View Details</span>
                                  <ArrowUpRight className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          ))}

                        {/* Button toggling visibility of remaining matched cards beyond the initial three */}
                        {msg.matchedResources.length > 3 && (
                          <button
                            type="button"
                            onClick={() => toggleSetId(setShowAllResults, msg.id)}
                            className="w-full text-center text-xs font-bold text-amber-800 hover:text-amber-950 py-2 underline"
                          >
                            {showAllResults.has(msg.id)
                              ? 'Show Fewer Resources'
                              : `Show ${msg.matchedResources.length - 3} More Resources`}
                          </button>
                        )}
                      </div>
                    )}

                    {/* Follow-up prompt buttons allowing one-tap refined searches */}
                    {msg.examplePrompts && msg.examplePrompts.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-stone-100">
                        <span className="text-[10.5px] font-bold text-amber-900 block flex items-center gap-1">
                          <Sparkles className="w-3.5 h-3.5 text-amber-700" />
                          <span>Tap an example or type below to specify:</span>
                        </span>

                        <div className="flex flex-col gap-1.5">
                          {msg.examplePrompts.map((promptText, pIdx) => (
                            <button
                              key={pIdx}
                              type="button"
                              onClick={() => handleSendMessage(promptText)}
                              className="text-left text-[11px] p-2 rounded-lg bg-amber-50/80 hover:bg-amber-100 border border-amber-200 text-stone-800 hover:text-amber-950 transition-colors cursor-pointer flex items-center justify-between gap-1.5 group shadow-2xs"
                            >
                              <span>&ldquo;{promptText}&rdquo;</span>

                              <ArrowUpRight className="w-3 h-3 text-amber-700 shrink-0 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Message send timestamp */}
                  <span className="text-[9.5px] text-stone-400 font-mono mt-1 px-1">
                    {msg.timestamp}
                  </span>
                </div>
              );
            })}

            {/* Status indicator informing user while lookup runs without forcing scroll */}
            {isTyping && (
              <div className="flex items-center gap-1.5 p-3 max-w-[80px] bg-white border border-stone-200 rounded-2xl rounded-tl-none">
                <span className="w-1.5 h-1.5 bg-amber-800 rounded-full animate-bounce"></span>
                <span className="w-1.5 h-1.5 bg-amber-800 rounded-full animate-bounce [animation-delay:0.15s]"></span>
                <span className="w-1.5 h-1.5 bg-amber-800 rounded-full animate-bounce [animation-delay:0.3s]"></span>
              </div>
            )}
          </div>

          {/* Non-scrolling answer-ready alert bar notifying the user that a reply is below */}
          {hasNewAnswer && (
            <div
              role="status"
              aria-live="polite"
              className="mx-3 mt-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 flex items-center justify-between gap-2 text-xs text-emerald-950 shadow-xs shrink-0"
            >
              <span className="font-semibold">
                Your answer is ready below.
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleJumpToAnswer}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold transition-colors cursor-pointer"
                >
                  <span>View answer</span>
                  <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setHasNewAnswer(false)}
                  className="p-0.5 text-emerald-800/70 hover:text-emerald-950 cursor-pointer"
                  aria-label="Dismiss answer notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Collapsible search tips banner above the input bar */}
          <div className="mx-3 mt-2 mb-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowSearchTips(prev => !prev)}
              aria-expanded={showSearchTips}
              className="w-full flex items-center justify-between gap-2 text-xs font-bold text-amber-950 cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <Info className="h-4 w-4 text-amber-800 shrink-0" />
                <span>How to Search CivicBridge</span>
              </span>
              <span className="text-[11px] font-semibold text-amber-800 underline">
                {showSearchTips ? 'Hide' : 'Show tips'}
              </span>
            </button>

            {showSearchTips && (
              <div className="mt-2 pt-2 border-t border-amber-200">
                <p className="text-xs text-amber-950 mb-1.5">
                  Describe the service you need. CivicBridge searches its
                  community resource directory and displays matching listings.
                </p>

                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-amber-950">
                  <p><strong>Food:</strong> groceries, pantry</p>
                  <p><strong>Housing:</strong> rent, shelter</p>
                  <p><strong>Healthcare:</strong> medical, clinic</p>
                  <p><strong>Jobs:</strong> employment, resume</p>
                </div>
              </div>
            )}
          </div>

          {/* Bottom message composer form */}
          <form
            onSubmit={e => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="p-2.5 bg-white border-t border-stone-200 flex items-center gap-2 shrink-0"
          >
            <input
              type="text"
              value={inputMessage}
              onChange={e => {
                const next = e.target.value;
                if (/[\s,.;!?]$/.test(next)) {
                  const auto = autocorrectQuery(next);
                  setInputMessage(auto.wasCorrected ? auto.correctedQuery : next);
                  return;
                }
                setInputMessage(next);
              }}
              placeholder="What kind of help do you need?"
              className="flex-1 text-xs py-2 px-3 bg-stone-50 border border-stone-300 rounded-xl text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-amber-800 focus:bg-white transition-colors"
              aria-label="Type your message to the CivicBridge guide"
            />

            <button
              type="submit"
              disabled={!inputMessage.trim()}
              className="p-2 bg-amber-800 hover:bg-amber-900 disabled:opacity-40 text-white rounded-xl transition-colors cursor-pointer shrink-0"
              aria-label="Send message"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
};
