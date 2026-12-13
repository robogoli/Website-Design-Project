# CivicBridge

A community resource directory and administrative platform connecting residents of Cumming and Forsyth County, Georgia, with local services, community events, neighbor notes, and civic support programs.

---

## Table of Contents
- [Project Overview](#project-overview)
- [Problem Being Addressed](#problem-being-addressed)
- [Target Audience](#target-audience)
- [Main Features](#main-features)
- [CivicBridge Admin Dashboard](#civicbridge-admin-dashboard)
- [Technologies](#technologies)
- [Installation Instructions](#installation-instructions)
- [Directory Structure](#directory-structure)
- [Data Sources & Verification](#data-sources--verification)
- [Accessibility & Design Standards](#accessibility--design-standards)

---

## Project Overview
**CivicBridge** connects Forsyth County residents with **274 community resource listings across 19 categories** and **57 scheduled community events**, backed by **Supabase** for live directory synchronization, community feedback, visitor engagement counters, and a private **CivicBridge Admin** dashboard. Both **verified** and **unverified** (pending review) resources and events are supported across the public website and the admin workspace.

---

## Problem Being Addressed
Public health assessments (such as the Forsyth County Community Health Needs Assessment) show that local support services are frequently scattered across agency PDFs, outdated social media pages, and municipal directories. Residents facing immediate needs—food insecurity, utility assistance, urgent healthcare, or transportation—often struggle to find current operating hours, direct phone numbers, and eligibility rules.

CivicBridge addresses this by providing:
1. **Centralized Directory**: 274 community resource listings across 19 service categories and 57 community events across Forsyth County.
2. **Transparent Verification Status**: Distinguishes **Verified** listings and events (with audit stamps, primary source URLs, and verification sources) from **Unverified · Pending Review** entries.
3. **Provider-Specific Eligibility**: Explicit eligibility criteria, intake documents, cost structure, accessibility indicators, and supported languages for each provider.
4. **Live Community Updates**: Real-time updates via Supabase when administrators add, edit, verify, unverify, publish, archive, or remove resources, events, or community notes.
5. **Desktop Call Safety**: Polite call confirmation dialog on desktop computers that copies verified phone numbers to the clipboard alongside mobile `tel:` dialing.

---

## Target Audience
- **Forsyth County Families & Residents**: Finding local food pantries, housing/utility aid, health clinics, childcare, and community gatherings.
- **Seniors & Caregivers**: Locating senior centers, Meals on Wheels, disability support, and transit services.
- **New Residents & Job Seekers**: Exploring libraries, workforce training, adult education (GED/ESL), legal aid, and tax/financial programs.
- **Caseworkers & Social Workers**: Printing clean, monochrome caseworker reference sheets with verified contacts and intake checklists.
- **Directory Administrators**: Managing listings, events, verification states, and neighbor feedback from the private `/admin` portal.

---

## Main Features
- **Instant Search & Typo Autocorrect**: Real-time filtering across resource names, descriptions, and services with category typo-correction suggestions and HTML5 `<datalist>` autocomplete.
- **19 Service Categories**:
  - Food & Meals
  - Housing & Utilities
  - Health & Dental
  - Schools & Education
  - Repairs & Maintenance
  - Childcare & Daycare
  - Sports & Parks
  - Local Restaurants
  - Workforce & Library
  - Senior Services
  - Youth & Family
  - Disability & Accessibility
  - Animal Services & Pet Support
  - Veterans & Military Support
  - Transportation & Mobility
  - Legal Aid & Assistance
  - Emergency Preparedness & Disaster Recovery
  - Recovery & Peer Support
  - Tax & Financial Assistance
- **Geographic District Filtering**: Central Cumming, North Forsyth, South Forsyth, East Forsyth, and West Forsyth.
- **Verified & Unverified Resources & Events**:
  - Verified entries display green verification badges with their audit date (for example, `Verified Dec 8, 2026`), primary source link, and verification source.
  - Unverified entries (new submissions or records toggled unverified in Admin) display an `Unverified · Pending Review` badge until audited.
- **Community Events & Local Gatherings**: Filterable by category, district, and timeframe (`Happening Soon`, `This Week`, `Upcoming`, or `Past Events`) with organizer contacts, registration links, free refreshments, and on-site childcare badges.
- **Neighbor Notes Community Board**: Real-time community feedback board stored in Supabase (`community_feedbacks`) supporting signed or anonymous posting (`"A Friendly Neighbor"`), helpful upvotes, `Verified Note` admin-applied status badges, and live Realtime notifications.
- **Saved Bookmarks & Engagement**: Star favorite resources locally (`localStorage`), confirm listing accuracy, and view live website visitor and like counts via Supabase.
- **Interactive Guide (Ask a Neighbor)**: Client-side directory guide matching resident queries against live published resources with eligibility summaries and quick-call actions.
- **Accessibility & Print Support**: Semantic landmarks, skip-to-content link, `Escape` key and focus-trapped modals, high-contrast palettes, and dedicated `@media print` styles.

---

## CivicBridge Admin Dashboard
Protected behind Supabase Authentication and `public.admin_users` Row Level Security (`#/admin` or `/admin`):
- **Overview & Live KPIs**: Tracks total/published/verified/unverified resources, published/upcoming/verified/unverified events, website views/likes, open community feedback, and recent audit activity.
- **Resource Manager**: Create and edit verified or unverified resources, filter by category/district/verification/visibility, toggle verification or stamp today's audit date, publish/draft, archive/restore, delete, and sync baseline directory listings.
- **Event Manager**: Create and edit verified or unverified events, filter by timeframe/verification/publication status, toggle verification or visibility, switch between List and Calendar views, delete, and sync baseline events.
- **Feedback Moderation**: Filter neighbor notes, mark submissions as `Verified & Applied`, or delete individual or all feedback notes with real-time sync to the public site.
- **Private Internal Notes**: Admin-only checklists, due dates, tags, and pinned notes isolated behind strict RLS.
- **Analytics & Activity Audit Log**: Real-time resource verification breakdowns by category, visitor engagement metrics, and append-only administrative activity history.

---

## Technologies
- **Frontend Framework**: React 19 (Functional components, hooks, lazy-loaded route/tab splits)
- **Language**: TypeScript 7 (Strict typing, explicit domain & admin interfaces)
- **Styling**: Tailwind CSS 4 + Custom CSS Design Tokens
- **Backend & Realtime**: Supabase (PostgreSQL, Row Level Security, Auth, Realtime subscriptions)
- **Preview & API Server**: Node.js + Express (`server.ts`)
- **Icons & Motion**: Lucide React, Motion
- **Build & Deployment**: Vite 8 + GitHub Pages (`/Website-Design-Project/`)

---

## Installation Instructions

### Prerequisites
- [Node.js](https://nodejs.org/) (version 22.0.0 or higher recommended)
- `npm` (included with Node.js)

### Local Development Setup
1. Clone the repository:
   ```bash
   git clone https://github.com/robogoli/Website-Design-Project.git
   cd Website-Design-Project
   ```

2. Install dependencies:
   ```bash
   npm ci
   ```

3. Start the development server:
   ```bash
   npm run dev
   ```

4. Open in your browser:
   ```text
   http://localhost:3000/Website-Design-Project/
   ```
   To access the private admin dashboard locally or on GitHub Pages, navigate to `/#/admin` (or `/admin`).

### Supabase Admin Database Setup
Run `supabase/admin_schema.sql` in your Supabase SQL Editor to provision/verify:
- `public.admin_users` and `public.is_admin()`
- `public.community_resources`, `public.community_events`, `public.admin_notes`, and `public.admin_activity_logs`
- Scoped table privileges and RLS policies (including admin moderation on `public.community_feedbacks`)
- `supabase_realtime` publication entries for live updates

### Building for Production
To create an optimized production bundle in `dist/`:
```bash
npm run build
```

To run TypeScript static type checks:
```bash
npm run lint
```

---

## Directory Structure
```text
Website-Design-Project/
├── .github/
│   └── workflows/               # GitHub Actions build and deployment workflow
├── public/
│   ├── 404.html                 # GitHub Pages deep-link redirect handler (/admin -> #/admin)
│   ├── favicon.ico              # 32x32 ICO browser icon
│   ├── favicon.svg              # SVG browser icon
│   └── assets/                  # Static public media assets
├── supabase/
│   └── admin_schema.sql         # Idempotent Supabase tables, RLS, grants, and Realtime setup
├── src/
│   ├── components/
│   │   ├── admin/               # CivicBridge Admin console (overview, resources, events, notes, feedback, analytics, activity, settings)
│   │   ├── CivicChatbot.tsx     # Interactive Ask-a-Neighbor guide
│   │   ├── CommunityVoices.tsx  # Homepage recent neighbor notes showcase
│   │   ├── EventsSection.tsx    # Public local gatherings view with verified/unverified badges
│   │   ├── FeedbackSection.tsx  # Community feedback board & submission form
│   │   ├── HeroBanner.tsx       # Search bar & autocorrect banner
│   │   ├── Navbar.tsx           # Header navigation, 988 quick-dial, and live stats
│   │   ├── ResourceCard.tsx     # Directory listing card with verified/unverified badge
│   │   └── ResourceDetails.tsx  # Resource modal with eligibility, intake steps, and neighbor notes
│   ├── data/
│   │   └── mockData.ts          # 274 baseline resources (19 categories), 57 events, and 10 initial neighbor notes
│   ├── hooks/
│   │   ├── useFeedback.ts       # Supabase feedback queries, mutations, likes, and Realtime sync
│   │   ├── useResources.ts      # Supabase/baseline resource loading, filtering, starring, and Realtime sync
│   │   └── useSiteStats.ts      # Cross-browser unique views & site likes via Supabase
│   ├── types/
│   │   ├── admin.ts             # Admin record, schema status, and dashboard interfaces
│   │   └── index.ts             # Public domain interfaces (ResourceItem, CommunityEvent, UserFeedback)
│   ├── utils/
│   │   ├── adminApi.ts          # Supabase admin/public CRUD, baseline sync, and snapshot helpers
│   │   ├── isAdmin.ts           # Supabase Auth + admin_users verification helpers
│   │   ├── resourceSearch.ts    # Autocorrect and keyword matching helpers
│   │   └── supabase.ts          # Shared Supabase client
│   ├── App.tsx                  # Root router separating public directory and protected AdminPortal
│   ├── index.css                # Tailwind CSS configuration and print styles
│   └── main.tsx                 # React entry point
├── index.html                   # HTML entry document with metadata, favicons, and font links
├── server.ts                    # Express server for dev preview and static/API serving
├── vite.config.ts               # Vite bundler configuration (/Website-Design-Project/ base path)
└── README.md                    # Project documentation
```

---

## Data Sources & Verification
Directory entries and events are compiled from publicly accessible municipal registries, state licensing portals, and local nonprofit sources:
1. **Forsyth County Government**: Senior Services, Parks & Recreation, and Public Health ([forsythco.com](https://www.forsythco.com)).
2. **Forsyth County Schools**: District zoning, family resources, and educational pathways ([forsyth.k12.ga.us](https://www.forsyth.k12.ga.us)).
3. **Forsyth County Public Library**: Branch services, digital access, and adult literacy programs ([forsythpl.org](https://www.forsythpl.org)).
4. **Georgia Department of Early Care and Learning (DECAL)**: Childcare licensing and CAPS subsidies ([decal.ga.gov](https://decal.ga.gov)).
5. **Community Non-Profits**: The Place of Forsyth County, Meals by Grace, Good Shepherd Clinic, Bald Ridge Lodge, Jesse's House, and United Way of Forsyth.
6. **Georgia Open Records Act**: Public agency contacts, operating schedules, and physical addresses referenced under O.C.G.A. § 50-18-70.

Verified resources and events record `isVerified: true`, `verificationDate`, `verificationSource`, and optional `sourceUrl`. Newly added or pending entries marked `isVerified: false` remain clearly labeled as **Unverified · Pending Review** until audited in the admin console.

---

## Accessibility & Design Standards
- **Keyboard Focus**: High-visibility 3px amber focus rings across interactive controls (`button`, `a`, `input`, `select`, `textarea`).
- **Modal Accessibility**: Focus-trapped dialogs with `Escape` key and backdrop dismissal.
- **Color Contrast & Readability**: Warm stone surfaces paired with dark high-contrast text and distinct verified/unverified status indicators.
- **Responsive & Print Layouts**: Tailored for mobile phones, tablets, desktops, and clean monochrome printed handouts.
