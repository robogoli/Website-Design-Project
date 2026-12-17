// Import React hooks for controlled form state and loading/error status
import React, { useEffect, useState } from 'react';
// Import vector icons for lock mark, password toggle, navigation return, and error alerts
import { ShieldCheck, Eye, EyeOff, ArrowLeft, AlertCircle, Loader2 } from 'lucide-react';
// Import Supabase administrator sign-in and verification helper
import { signInAdmin, type AdminAuthResult } from '../../utils/isAdmin';

// Props accepted by the dedicated administrator login view
interface AdminLoginProps {
  // Invoked after credentials and admin_users verification succeed
  onAuthenticated: (result: AdminAuthResult) => void;
  // Navigates cleanly back to the public CivicBridge directory
  onReturnPublic: () => void;
  // Optional authorization error message when a signed-in non-admin visits /admin
  initialError?: string;
}

// Dedicated administrator login screen guarding all CivicBridge Admin routes
export const AdminLogin: React.FC<AdminLoginProps> = ({
  onAuthenticated,
  onReturnPublic,
  initialError = ''
}) => {
  // Controlled email address input
  const [email, setEmail] = useState('');
  // Controlled password input
  const [password, setPassword] = useState('');
  // Controls plain-text vs masked password visibility
  const [showPassword, setShowPassword] = useState(false);
  // True while verifying credentials and admin_users table access
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Readable authentication or authorization failure message
  const [errorMessage, setErrorMessage] = useState(initialError);

  useEffect(() => {
    setErrorMessage(initialError);
  }, [initialError]);

  // Submit administrator email and password through Supabase Auth
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setErrorMessage('Enter both your administrator email and password.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage('');

    try {
      const result = await signInAdmin(email, password);
      if (result.isAdmin && result.user) {
        onAuthenticated(result);
      } else {
        setErrorMessage(
          result.error || 'Access denied. This account does not have administrator privileges.'
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to sign in right now. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-stone-50 flex flex-col justify-center px-4 py-10">
      <div className="w-full max-w-md mx-auto space-y-6">
        {/* Return link preserving access to the public Forsyth County directory */}
        <div>
          <button
            type="button"
            onClick={onReturnPublic}
            className="inline-flex items-center gap-2 text-sm font-medium text-stone-600 hover:text-stone-900 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to Public Directory</span>
          </button>
        </div>

        {/* Single-elevation login panel */}
        <section
          aria-labelledby="admin-login-heading"
          className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-8 shadow-xs space-y-6"
        >
          <div className="space-y-2">
            <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-amber-900 text-white">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <h1 id="admin-login-heading" className="text-2xl font-bold font-serif text-stone-900">
              CivicBridge Admin
            </h1>
            <p className="text-sm text-stone-600 leading-relaxed">
              Sign in with an authorized administrator account to manage community resources, events, notes, and feedback.
            </p>
          </div>

          {/* Inline authentication or authorization error banner */}
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="admin-email" className="block text-sm font-semibold text-stone-800">
                Administrator Email
              </label>
              <input
                id="admin-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@civicbridge.org"
                className="w-full px-3.5 py-2.5 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900 focus:bg-white focus:border-amber-800"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-password" className="block text-sm font-semibold text-stone-800">
                Password
              </label>
              <div className="relative">
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full px-3.5 py-2.5 pr-11 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900 focus:bg-white focus:border-amber-800"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 px-3 flex items-center text-stone-500 hover:text-stone-800 cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-900 hover:bg-amber-950 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Verifying Access...</span>
                </>
              ) : (
                <span>Sign In to Admin Console</span>
              )}
            </button>
          </form>

          <p className="text-xs text-stone-500 pt-2 border-t border-stone-100">
            Access is enforced by Supabase Authentication and database Row Level Security against the authorized administrators table.
          </p>
        </section>
      </div>
    </div>
  );
};
