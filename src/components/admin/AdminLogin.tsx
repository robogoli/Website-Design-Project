
import { useState } from 'react';
import { supabase } from '../../utils/supabase';
import { checkIsAdmin } from '../../utils/isAdmin';

interface AdminLoginProps {
  onLoginSuccess: () => void;
}

export default function AdminLogin({
  onLoginSuccess,
}: AdminLoginProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const { error: loginError } =
        await supabase.auth.signInWithPassword({
          email,
          password,
        });

      if (loginError) throw loginError;

      const isAdmin = await checkIsAdmin();

      if (!isAdmin) {
        await supabase.auth.signOut();
        throw new Error('Access denied. You are not an authorized administrator.');
      }

      onLoginSuccess();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Login failed.'
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-stone-100 p-6">
      <form
        onSubmit={handleLogin}
        className="w-full max-w-md rounded-2xl bg-white p-8 shadow-lg"
      >
        <h1 className="text-2xl font-bold text-stone-900">
          CivicBridge Admin
        </h1>

        <p className="mt-2 text-sm text-stone-500">
          Sign in to access the management dashboard.
        </p>

        <label className="mt-6 block text-sm font-medium">
          Email address
        </label>
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mt-2 w-full rounded-lg border p-3"
          placeholder="Admin email"
        />

        <label className="mt-4 block text-sm font-medium">
          Password
        </label>
        <input
          type="password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-2 w-full rounded-lg border p-3"
          placeholder="Password"
        />

        {error && (
          <p className="mt-4 text-sm text-red-600">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="mt-6 w-full rounded-lg bg-amber-800 p-3 font-semibold text-white disabled:opacity-50"
        >
          {loading ? 'Signing in...' : 'Sign In'}
        </button>
      </form>
    </div>
  );
}
