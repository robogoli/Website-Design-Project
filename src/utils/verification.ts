// Shared verification metadata helpers ensuring strict integrity across Resource & Event forms and quick toggles

export interface VerificationState {
  isVerified: boolean;
  verificationDate: string;
  verificationSource: string;
  sourceUrl: string;
}

// Alias preserved for backwards compatibility with existing imports/tests
export type ResourceVerificationState = VerificationState;
export type EventVerificationState = VerificationState;

// Format today's date consistently with CivicBridge verification stamps (e.g., "Verified Dec 16, 2026")
export function formatVerificationStampLabel(date: Date = new Date()): string {
  const formatted = date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
  return `Verified ${formatted}`;
}

// Validate optional or required external HTTP/HTTPS URLs to prevent unsafe schemes
export function isSafeHttpUrl(url: string, options?: { required?: boolean }): boolean {
  const trimmed = url.trim();
  if (!trimmed) return !options?.required;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function createInitialResourceVerificationState(
  initialResource?: {
    isVerified?: boolean;
    verificationDate?: string;
    verificationSource?: string;
    sourceUrl?: string;
  } | null
): ResourceVerificationState {
  const isVerified = initialResource?.isVerified === true;
  return {
    isVerified,
    verificationDate: isVerified ? (initialResource?.verificationDate ?? '') : '',
    verificationSource: isVerified ? (initialResource?.verificationSource ?? '') : '',
    sourceUrl: isVerified ? (initialResource?.sourceUrl ?? '') : ''
  };
}

export function createInitialEventVerificationState(
  initialEvent?: {
    isVerified?: boolean;
    verificationDate?: string;
    verificationSource?: string;
    sourceUrl?: string;
  } | null
): EventVerificationState {
  const isVerified = initialEvent?.isVerified === true;
  return {
    isVerified,
    verificationDate: isVerified ? (initialEvent?.verificationDate ?? '') : '',
    verificationSource: isVerified ? (initialEvent?.verificationSource ?? '') : '',
    sourceUrl: isVerified ? (initialEvent?.sourceUrl ?? '') : ''
  };
}

export function applyVerificationToggleState(
  current: VerificationState,
  nextVerified: boolean
): VerificationState {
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

export function resolveSubmittedVerificationMetadata(state: VerificationState): {
  isVerified: boolean;
  verificationDate: string | undefined;
  verificationSource: string | undefined;
  sourceUrl: string | undefined;
} {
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
    verificationDate: state.verificationDate.trim() || formatVerificationStampLabel(),
    verificationSource: state.verificationSource.trim() || undefined,
    sourceUrl: state.sourceUrl.trim() || undefined
  };
}

// Clear all verification metadata fields cleanly when setting an item unverified
export function clearVerificationMetadata<
  T extends {
    isVerified?: boolean;
    verificationDate?: string;
    verificationSource?: string;
    sourceUrl?: string;
  }
>(record: T): T {
  return {
    ...record,
    isVerified: false,
    verificationDate: undefined,
    verificationSource: undefined,
    sourceUrl: undefined
  };
}

// Enforce non-empty source + date + valid http(s) sourceUrl for verified resources
export function validateVerifiedResourceMetadata(state: {
  isVerified?: boolean;
  verificationDate?: string;
  verificationSource?: string;
  sourceUrl?: string;
}): string | null {
  const date = (state.verificationDate ?? '').trim();
  const source = (state.verificationSource ?? '').trim();
  const url = (state.sourceUrl ?? '').trim();

  if (!state.isVerified) {
    if (url && !isSafeHttpUrl(url)) {
      return 'Source URL must begin with http:// or https://.';
    }
    return null;
  }

  if (!date) {
    return 'Verified resources require a Verification Date Label.';
  }
  if (!source) {
    return 'Verified resources require a Verification Source naming the reviewed authority or organization.';
  }
  if (!url || !isSafeHttpUrl(url, { required: true })) {
    return 'Verified resources require a valid public Verification Source URL beginning with http:// or https://.';
  }
  return null;
}

// Enforce non-empty source + date + valid http(s) sourceUrl for verified events (matching resources)
export function validateVerifiedEventMetadata(state: {
  isVerified?: boolean;
  verificationDate?: string;
  verificationSource?: string;
  sourceUrl?: string;
}): string | null {
  const date = (state.verificationDate ?? '').trim();
  const source = (state.verificationSource ?? '').trim();
  const url = (state.sourceUrl ?? '').trim();

  if (!state.isVerified) {
    if (url && !isSafeHttpUrl(url)) {
      return 'Verification Source URL must begin with http:// or https://.';
    }
    return null;
  }

  if (!date) {
    return 'Verified events require a Verification Date Label.';
  }
  if (!source) {
    return 'Verified events require a Verification Source confirming organizer details.';
  }
  if (!url || !isSafeHttpUrl(url, { required: true })) {
    return 'Verified events require a valid public Verification Source URL beginning with http:// or https://.';
  }
  return null;
}
