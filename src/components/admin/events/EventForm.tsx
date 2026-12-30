// Import React and state hooks for controlled event creation and editing
import React, { useState } from 'react';
// Import Close icon and spinner
import { X, Loader2, Info } from 'lucide-react';
// Import categories and AdminEventRecord type
import { CATEGORIES } from '../../../data/mockData';
import type { CategoryType, DistrictType } from '../../../types';
import type { AdminEventRecord } from '../../../types/admin';
import { formatVerificationStamp } from '../../../utils/adminApi';
import { useFocusTrap } from '../../../hooks/useFocusTrap';
import {
  applyVerificationToggleState,
  createInitialEventVerificationState,
  isSafeHttpUrl,
  resolveSubmittedVerificationMetadata,
  validateVerifiedEventMetadata,
  type EventVerificationState
} from '../../../utils/verification';

export {
  applyVerificationToggleState,
  createInitialEventVerificationState,
  resolveSubmittedVerificationMetadata,
  type EventVerificationState
};

// Props passed to EventForm modal
interface EventFormProps {
  initialEvent: AdminEventRecord | null;
  initialNotice?: string;
  onSave: (eventItem: AdminEventRecord, isNew: boolean) => Promise<void>;
  onClose: () => void;
}

const DISTRICT_OPTIONS: Exclude<DistrictType, 'all'>[] = [
  'Central Cumming',
  'North Forsyth',
  'South Forsyth',
  'East Forsyth',
  'West Forsyth',
  'Countywide / Regional'
];

// Accessible modal dialog supporting adding and editing community events
export const EventForm: React.FC<EventFormProps> = ({
  initialEvent,
  initialNotice,
  onSave,
  onClose
}) => {
  const isNew = !initialEvent;
  const dialogRef = useFocusTrap<HTMLDivElement>(true, { onClose });
  const initialVerification = createInitialEventVerificationState(initialEvent);

  const [title, setTitle] = useState(initialEvent?.title ?? '');
  const [category, setCategory] = useState<CategoryType>(initialEvent?.category ?? 'food');
  const [district, setDistrict] = useState<Exclude<DistrictType, 'all'>>(
    initialEvent?.district && initialEvent.district !== 'all'
      ? initialEvent.district
      : 'Central Cumming'
  );
  const [date, setDate] = useState(initialEvent?.date ?? '');
  const [startTime, setStartTime] = useState(
    initialEvent?.startTime ?? initialEvent?.time?.split('–')[0]?.trim() ?? ''
  );
  const [endTime, setEndTime] = useState(
    initialEvent?.endTime ?? initialEvent?.time?.split('–')[1]?.trim() ?? ''
  );
  const [location, setLocation] = useState(initialEvent?.location ?? '');
  const [organizer, setOrganizer] = useState(initialEvent?.organizer ?? '');
  const [contactPhone, setContactPhone] = useState(initialEvent?.contactPhone ?? '');
  const [registrationLink, setRegistrationLink] = useState(initialEvent?.registrationLink ?? '');
  const [description, setDescription] = useState(initialEvent?.description ?? '');
  const [languagesText, setLanguagesText] = useState(
    (initialEvent?.languages ?? ['English']).join(', ')
  );
  const [freeRefreshments, setFreeRefreshments] = useState(
    initialEvent?.freeRefreshments ?? false
  );
  const [childcareAvailable, setChildcareAvailable] = useState(
    initialEvent?.childcareAvailable ?? false
  );
  const [isVerified, setIsVerified] = useState(initialVerification.isVerified);
  const [verificationDate, setVerificationDate] = useState(
    initialVerification.verificationDate
  );
  const [verificationSource, setVerificationSource] = useState(
    initialVerification.verificationSource
  );
  const [sourceUrl, setSourceUrl] = useState(initialVerification.sourceUrl);
  const [published, setPublished] = useState(initialEvent?.published ?? true);

  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // Validate fields and persist event changes
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!title.trim() || !date.trim() || !startTime.trim() || !location.trim() || !organizer.trim()) {
      setErrorMessage('Event title, date, start time, location, and organizer are required.');
      return;
    }

    if (!isSafeHttpUrl(registrationLink)) {
      setErrorMessage('Registration link must begin with http:// or https://');
      return;
    }

    const verificationError = validateVerifiedEventMetadata({
      isVerified,
      verificationDate,
      verificationSource,
      sourceUrl
    });
    if (verificationError) {
      setErrorMessage(verificationError);
      return;
    }

    const displayTime = endTime.trim()
      ? `${startTime.trim()} – ${endTime.trim()}`
      : startTime.trim();

    const generatedId =
      initialEvent?.id ||
      `evt-${title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 32)}-${Date.now().toString(36)}`;

    const languages = languagesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const submittedVerification = resolveSubmittedVerificationMetadata({
      isVerified,
      verificationDate,
      verificationSource,
      sourceUrl
    });

    const record: AdminEventRecord = {
      id: generatedId,
      title: title.trim(),
      date: date.trim(),
      time: displayTime,
      startTime: startTime.trim(),
      endTime: endTime.trim() || undefined,
      location: location.trim(),
      district,
      category,
      description: description.trim() || title.trim(),
      organizer: organizer.trim(),
      contactPhone: contactPhone.trim() || '(770) 781-2101',
      registrationLink: registrationLink.trim() || undefined,
      sourceUrl: submittedVerification.sourceUrl,
      freeRefreshments,
      childcareAvailable,
      languages: languages.length > 0 ? languages : ['English'],
      isVerified: submittedVerification.isVerified,
      verificationDate: submittedVerification.verificationDate,
      verificationSource: submittedVerification.verificationSource,
      published
    };

    setIsSaving(true);
    setErrorMessage('');
    try {
      await onSave(record, isNew);
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save event.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-form-heading"
      className="fixed inset-0 z-50 bg-stone-900/60 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-stone-200 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
      >
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between gap-4">
          <h2 id="event-form-heading" className="text-lg font-bold font-serif text-stone-900">
            {isNew ? 'Add Community Event' : `Edit Event: ${initialEvent.title}`}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close event form"
            className="p-2 rounded-lg text-stone-500 hover:bg-stone-100 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4 text-sm">
          {initialNotice && !errorMessage && (
            <div role="status" className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs font-medium flex items-start gap-2">
              <Info className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{initialNotice}</span>
            </div>
          )}
          {errorMessage && (
            <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-medium">
              {errorMessage}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="evt-title" className="font-semibold text-stone-800 block">
                Event Name *
              </label>
              <input
                id="evt-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="evt-category" className="font-semibold text-stone-800 block">
                Category *
              </label>
              <select
                id="evt-category"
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
              <label htmlFor="evt-district" className="font-semibold text-stone-800 block">
                District *
              </label>
              <select
                id="evt-district"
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
              <label htmlFor="evt-date" className="font-semibold text-stone-800 block">
                Date (e.g. Saturday, Dec 19, 2026) *
              </label>
              <input
                id="evt-date"
                type="text"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                placeholder="Saturday, Dec 19, 2026"
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="evt-start" className="font-semibold text-stone-800 block">
                Start Time *
              </label>
              <input
                id="evt-start"
                type="text"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                placeholder="9:00 AM"
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="evt-end" className="font-semibold text-stone-800 block">
                End Time
              </label>
              <input
                id="evt-end"
                type="text"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                placeholder="12:00 PM"
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="evt-location" className="font-semibold text-stone-800 block">
                Location &amp; Address *
              </label>
              <input
                id="evt-location"
                type="text"
                required
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="evt-organizer" className="font-semibold text-stone-800 block">
                Organizer *
              </label>
              <input
                id="evt-organizer"
                type="text"
                required
                value={organizer}
                onChange={(e) => setOrganizer(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="evt-phone" className="font-semibold text-stone-800 block">
                Contact Phone
              </label>
              <input
                id="evt-phone"
                type="text"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="(770) 887-1098"
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="evt-reg" className="font-semibold text-stone-800 block">
                Registration Link
              </label>
              <input
                id="evt-reg"
                type="url"
                value={registrationLink}
                onChange={(e) => setRegistrationLink(e.target.value)}
                placeholder="https://..."
                aria-describedby="evt-reg-help"
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
              <p id="evt-reg-help" className="text-[11px] text-stone-500">
                Optional attendee RSVP or sign-up link. Never used as verification evidence.
              </p>
            </div>

            <div className="space-y-1">
              <label htmlFor="evt-languages" className="font-semibold text-stone-800 block">
                Languages
              </label>
              <input
                id="evt-languages"
                type="text"
                value={languagesText}
                onChange={(e) => setLanguagesText(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="evt-desc" className="font-semibold text-stone-800 block">
                Description
              </label>
              <textarea
                id="evt-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="evt-ver-date" className="font-semibold text-stone-800 block">
                Verification Date Label {isVerified ? '*' : ''}
              </label>
              <div className="flex gap-2">
                <input
                  id="evt-ver-date"
                  type="text"
                  disabled={!isVerified}
                  required={isVerified}
                  value={verificationDate}
                  onChange={(e) => setVerificationDate(e.target.value)}
                  placeholder="Verified Dec 16, 2026"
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
              <label htmlFor="evt-ver-source" className="font-semibold text-stone-800 block">
                Verification Source {isVerified ? '*' : ''}
              </label>
              <input
                id="evt-ver-source"
                type="text"
                disabled={!isVerified}
                required={isVerified}
                value={verificationSource}
                onChange={(e) => setVerificationSource(e.target.value)}
                placeholder="Organizer Confirmation / Official Flyer"
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl disabled:opacity-50"
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="evt-source-url" className="font-semibold text-stone-800 block">
                Public Verification Source URL {isVerified ? '*' : ''}
              </label>
              <input
                id="evt-source-url"
                type="url"
                disabled={!isVerified}
                required={isVerified}
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://official-organizer.org/events"
                aria-describedby="evt-source-url-help"
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl disabled:opacity-50"
              />
              <p id="evt-source-url-help" className="text-[11px] text-stone-500">
                Official organizer page or public announcement confirming event details — distinct from the registration link.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-stone-200">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={published}
                onChange={(e) => setPublished(e.target.checked)}
                className="h-4 w-4 accent-amber-900"
              />
              <span>Publish on Public Website</span>
            </label>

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
              <span>Verified Event Listing</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={freeRefreshments}
                onChange={(e) => setFreeRefreshments(e.target.checked)}
                className="h-4 w-4 accent-amber-900"
              />
              <span>Free Refreshments</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={childcareAvailable}
                onChange={(e) => setChildcareAvailable(e.target.checked)}
                className="h-4 w-4 accent-amber-900"
              />
              <span>Childcare Available</span>
            </label>
          </div>

          <div className="pt-4 border-t border-stone-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[40px] px-5 py-2 rounded-xl bg-amber-900 hover:bg-amber-950 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              {isSaving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>{isNew ? 'Create Event' : 'Save Event'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
