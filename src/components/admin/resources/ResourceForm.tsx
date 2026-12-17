// Import React and state hooks for controlled resource creation and editing
import React, { useState } from 'react';
// Import Close icon and loading spinner
import { X, Loader2 } from 'lucide-react';
// Import CivicBridge categories and typed interfaces
import { CATEGORIES, CATEGORY_LABELS } from '../../../data/mockData';
import type { CategoryType, DistrictType, ResourceItem } from '../../../types';
import type { AdminResourceRecord } from '../../../types/admin';
import { formatVerificationStamp } from '../../../utils/adminApi';

// Props accepted by ResourceForm modal
interface ResourceFormProps {
  initialResource: AdminResourceRecord | null;
  onSave: (resource: AdminResourceRecord, isNew: boolean) => Promise<void>;
  onClose: () => void;
}

const COST_OPTIONS: ResourceItem['cost'][] = [
  'Free',
  'Sliding Scale',
  'Medicaid/Insurance',
  'Subsidized',
  'Subsidized / Sliding Scale',
  'Affordable / Paid'
];

const DISTRICT_OPTIONS: Exclude<DistrictType, 'all'>[] = [
  'Central Cumming',
  'North Forsyth',
  'South Forsyth',
  'East Forsyth',
  'West Forsyth',
  'Countywide / Regional'
];

// Validate optional external HTTP/HTTPS URLs to prevent unsafe schemes
function isSafeHttpUrl(url: string): boolean {
  if (!url.trim()) return true;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export interface ResourceVerificationState {
  isVerified: boolean;
  verificationDate: string;
  verificationSource: string;
  sourceUrl: string;
}

export function createInitialResourceVerificationState(
  initialResource?: Pick<
    AdminResourceRecord,
    'isVerified' | 'verificationDate' | 'verificationSource' | 'sourceUrl'
  > | null
): ResourceVerificationState {
  const isVerified = initialResource?.isVerified === true;
  return {
    isVerified,
    verificationDate: isVerified ? (initialResource?.verificationDate ?? '') : '',
    verificationSource: isVerified ? (initialResource?.verificationSource ?? '') : '',
    sourceUrl: isVerified ? (initialResource?.sourceUrl ?? '') : ''
  };
}

export function applyVerificationToggleState(
  current: ResourceVerificationState,
  nextVerified: boolean
): ResourceVerificationState {
  if (!nextVerified) {
    return {
      isVerified: false,
      verificationDate: '',
      verificationSource: '',
      sourceUrl: ''
    };
  }
  return {
    ...current,
    isVerified: true
  };
}

export function resolveSubmittedVerificationMetadata(
  state: ResourceVerificationState
): Pick<
  AdminResourceRecord,
  'isVerified' | 'verificationDate' | 'verificationSource' | 'sourceUrl'
> {
  if (!state.isVerified) {
    return {
      isVerified: false,
      verificationDate: undefined,
      verificationSource: undefined,
      sourceUrl: undefined
    };
  }
  return {
    isVerified: true,
    verificationDate: state.verificationDate.trim() || formatVerificationStamp(),
    verificationSource: state.verificationSource.trim() || undefined,
    sourceUrl: state.sourceUrl.trim() || undefined
  };
}

// Accessible modal dialog supporting adding and editing every CivicBridge resource field
export const ResourceForm: React.FC<ResourceFormProps> = ({
  initialResource,
  onSave,
  onClose
}) => {
  const isNew = !initialResource;
  const initialVerification = createInitialResourceVerificationState(initialResource);

  const [name, setName] = useState(initialResource?.name ?? '');
  const [category, setCategory] = useState<CategoryType>(initialResource?.category ?? 'food');
  const [district, setDistrict] = useState<Exclude<DistrictType, 'all'>>(
    (initialResource?.district && initialResource.district !== 'all'
      ? initialResource.district
      : 'Central Cumming')
  );
  const [tagline, setTagline] = useState(initialResource?.tagline ?? '');
  const [description, setDescription] = useState(initialResource?.description ?? '');
  const [address, setAddress] = useState(initialResource?.address ?? '');
  const [phone, setPhone] = useState(initialResource?.phone ?? '');
  const [email, setEmail] = useState(initialResource?.email ?? '');
  const [website, setWebsite] = useState(initialResource?.website ?? '');
  const [hours, setHours] = useState(initialResource?.hours ?? '');
  const [eligibility, setEligibility] = useState(initialResource?.eligibility ?? '');
  const [cost, setCost] = useState<ResourceItem['cost']>(initialResource?.cost ?? 'Free');
  const [languagesText, setLanguagesText] = useState(
    (initialResource?.languages ?? ['English']).join(', ')
  );
  const [keyServicesText, setKeyServicesText] = useState(
    (initialResource?.keyServices ?? []).join('\n')
  );
  const [intakeText, setIntakeText] = useState(
    (initialResource?.intakeRequirements ?? []).join('\n')
  );
  const [wheelchairAccessible, setWheelchairAccessible] = useState(
    initialResource?.wheelchairAccessible ?? false
  );
  const [transitAccessible, setTransitAccessible] = useState(
    initialResource?.transitAccessible ?? false
  );
  const [isEmergency, setIsEmergency] = useState(initialResource?.isEmergency ?? false);
  const [isVerified, setIsVerified] = useState(initialVerification.isVerified);
  const [verificationDate, setVerificationDate] = useState(
    initialVerification.verificationDate
  );
  const [verificationSource, setVerificationSource] = useState(
    initialVerification.verificationSource
  );
  const [sourceUrl, setSourceUrl] = useState(initialVerification.sourceUrl);
  const [published, setPublished] = useState(initialResource?.published ?? true);
  const [archived, setArchived] = useState(initialResource?.archived ?? false);

  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // Validate required attributes and submit normalized resource payload
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!name.trim() || !tagline.trim() || !address.trim() || !phone.trim() || !hours.trim()) {
      setErrorMessage('Name, tagline, street address, phone, and operating hours are required.');
      return;
    }

    if (!isSafeHttpUrl(website) || (isVerified && !isSafeHttpUrl(sourceUrl))) {
      setErrorMessage('Website and source URLs must begin with http:// or https://');
      return;
    }

    const generatedId =
      initialResource?.id ||
      `${category}-${name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 32)}-${Date.now().toString(36)}`;

    const languages = languagesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const keyServices = keyServicesText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const intakeRequirements = intakeText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const submittedVerification = resolveSubmittedVerificationMetadata({
      isVerified,
      verificationDate,
      verificationSource,
      sourceUrl
    });

    const record: AdminResourceRecord = {
      id: generatedId,
      name: name.trim(),
      category,
      categoryLabel: CATEGORY_LABELS[category] || category,
      tagline: tagline.trim(),
      description: description.trim() || tagline.trim(),
      address: address.trim(),
      district,
      phone: phone.trim(),
      email: email.trim() || undefined,
      website: website.trim() || undefined,
      hours: hours.trim(),
      eligibility: eligibility.trim() || 'Open to Forsyth County residents.',
      sourceUrl: submittedVerification.sourceUrl,
      verificationDate: submittedVerification.verificationDate,
      verificationSource: submittedVerification.verificationSource,
      cost,
      languages: languages.length > 0 ? languages : ['English'],
      wheelchairAccessible,
      transitAccessible,
      keyServices,
      intakeRequirements,
      isEmergency,
      isVerified: submittedVerification.isVerified,
      published: archived ? false : published,
      archived
    };

    setIsSaving(true);
    setErrorMessage('');
    try {
      await onSave(record, isNew);
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to save resource changes right now.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="resource-form-heading"
      className="fixed inset-0 z-50 bg-stone-900/60 flex items-center justify-center p-4"
    >
      <div className="bg-white border border-stone-200 rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between gap-4">
          <h2 id="resource-form-heading" className="text-lg font-bold font-serif text-stone-900">
            {isNew ? 'Add Community Resource' : `Edit Resource: ${initialResource.name}`}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close resource form"
            className="p-2 rounded-lg text-stone-500 hover:bg-stone-100 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5 text-sm">
          {errorMessage && (
            <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-medium">
              {errorMessage}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="res-name" className="font-semibold text-stone-800 block">
                Organization Name *
              </label>
              <input
                id="res-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="res-category" className="font-semibold text-stone-800 block">
                Category *
              </label>
              <select
                id="res-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as CategoryType)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              >
                {CATEGORIES.filter((c) => c.id !== 'all').map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="res-district" className="font-semibold text-stone-800 block">
                Forsyth County District *
              </label>
              <select
                id="res-district"
                value={district}
                onChange={(e) => setDistrict(e.target.value as Exclude<DistrictType, 'all'>)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              >
                {DISTRICT_OPTIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="res-tagline" className="font-semibold text-stone-800 block">
                Short Summary Tagline *
              </label>
              <input
                id="res-tagline"
                type="text"
                required
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="res-description" className="font-semibold text-stone-800 block">
                Full Description
              </label>
              <textarea
                id="res-description"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="res-phone" className="font-semibold text-stone-800 block">
                Phone Number *
              </label>
              <input
                id="res-phone"
                type="text"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="res-email" className="font-semibold text-stone-800 block">
                Contact Email
              </label>
              <input
                id="res-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="res-address" className="font-semibold text-stone-800 block">
                Street Address *
              </label>
              <input
                id="res-address"
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="res-hours" className="font-semibold text-stone-800 block">
                Operating Hours *
              </label>
              <input
                id="res-hours"
                type="text"
                required
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                placeholder="Mon–Fri: 9:00 AM – 5:00 PM"
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="res-cost" className="font-semibold text-stone-800 block">
                Cost Classification
              </label>
              <select
                id="res-cost"
                value={cost}
                onChange={(e) => setCost(e.target.value as ResourceItem['cost'])}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              >
                {COST_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="res-website" className="font-semibold text-stone-800 block">
                Website URL
              </label>
              <input
                id="res-website"
                type="url"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://example.org"
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="res-languages" className="font-semibold text-stone-800 block">
                Languages (comma-separated)
              </label>
              <input
                id="res-languages"
                type="text"
                value={languagesText}
                onChange={(e) => setLanguagesText(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="res-eligibility" className="font-semibold text-stone-800 block">
                Eligibility &amp; Service Scope
              </label>
              <textarea
                id="res-eligibility"
                rows={2}
                value={eligibility}
                onChange={(e) => setEligibility(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="res-services" className="font-semibold text-stone-800 block">
                Key Services (one per line)
              </label>
              <textarea
                id="res-services"
                rows={3}
                value={keyServicesText}
                onChange={(e) => setKeyServicesText(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="res-intake" className="font-semibold text-stone-800 block">
                Intake Requirements (one per line)
              </label>
              <textarea
                id="res-intake"
                rows={3}
                value={intakeText}
                onChange={(e) => setIntakeText(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="res-ver-date" className="font-semibold text-stone-800 block">
                Verification Date Label
              </label>
              <div className="flex gap-2">
                <input
                  id="res-ver-date"
                  type="text"
                  disabled={!isVerified}
                  value={verificationDate}
                  onChange={(e) => setVerificationDate(e.target.value)}
                  className="flex-1 px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl disabled:opacity-50"
                />
                <button
                  type="button"
                  disabled={!isVerified}
                  onClick={() => setVerificationDate(formatVerificationStamp())}
                  className="px-3 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Today
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="res-ver-source" className="font-semibold text-stone-800 block">
                Verification Source
              </label>
              <input
                id="res-ver-source"
                type="text"
                disabled={!isVerified}
                value={verificationSource}
                onChange={(e) => setVerificationSource(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl disabled:opacity-50"
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="res-source-url" className="font-semibold text-stone-800 block">
                Public Verification Source URL
              </label>
              <input
                id="res-source-url"
                type="url"
                disabled={!isVerified}
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl disabled:opacity-50"
              />
            </div>
          </div>

          {/* Accessibility, verification, and publication checkboxes */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-stone-200">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isVerified}
                onChange={(e) => {
                  const next = applyVerificationToggleState(
                    { isVerified, verificationDate, verificationSource, sourceUrl },
                    e.target.checked
                  );
                  setIsVerified(next.isVerified);
                  setVerificationDate(next.verificationDate);
                  setVerificationSource(next.verificationSource);
                  setSourceUrl(next.sourceUrl);
                }}
                className="h-4 w-4 accent-amber-900"
              />
              <span>Verified Listing</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={published}
                onChange={(e) => setPublished(e.target.checked)}
                disabled={archived}
                className="h-4 w-4 accent-amber-900"
              />
              <span>Published Publicly</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={archived}
                onChange={(e) => setArchived(e.target.checked)}
                className="h-4 w-4 accent-amber-900"
              />
              <span>Archived (Hidden)</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={wheelchairAccessible}
                onChange={(e) => setWheelchairAccessible(e.target.checked)}
                className="h-4 w-4 accent-amber-900"
              />
              <span>Wheelchair Accessible</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={transitAccessible}
                onChange={(e) => setTransitAccessible(e.target.checked)}
                className="h-4 w-4 accent-amber-900"
              />
              <span>Transit Accessible</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isEmergency}
                onChange={(e) => setIsEmergency(e.target.checked)}
                className="h-4 w-4 accent-amber-900"
              />
              <span>24/7 Emergency Service</span>
            </label>
          </div>

          <div className="pt-4 border-t border-stone-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-amber-900 hover:bg-amber-950 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              {isSaving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>{isNew ? 'Create Resource' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
