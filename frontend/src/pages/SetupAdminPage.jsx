import React, { useState } from 'react';
import { ShieldPlus, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getApiErrorMessage } from '../services/api';
import { DatabaseSwitchBar } from '../components/common/DbSetupScreen';

export default function SetupAdminPage() {
  const { setupFirstAdmin } = useAuth();
  const [form, setForm] = useState({
    displayName: 'System Administrator',
    username: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await setupFirstAdmin({
        displayName: form.displayName.trim(),
        username: form.username.trim(),
        email: form.email.trim(),
        password: form.password,
      });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to initialize admin account.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F0FFF0] dark:bg-[#091510] p-6">
      <div className="w-full max-w-lg bg-white dark:bg-[#0F2419] rounded-3xl shadow-xl border border-[#8FBC8F]/40 dark:border-[#1E3A2B] p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-2xl bg-[#2E8B57] flex items-center justify-center text-white shadow-md">
            <ShieldPlus className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#2E8B57] dark:text-white">
              First-Time Admin Setup
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Create your single administrator account to get started
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Display Name
              </label>
              <input
                type="text"
                required
                value={form.displayName}
                onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#8FBC8F]/50 dark:border-[#244634] bg-[#F0FFF0]/40 dark:bg-[#091510]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Admin Username
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                placeholder="admin"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#8FBC8F]/50 dark:border-[#244634] bg-[#F0FFF0]/40 dark:bg-[#091510]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Email Address
            </label>
            <input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="admin@company.com"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#8FBC8F]/50 dark:border-[#244634] bg-[#F0FFF0]/40 dark:bg-[#091510]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Password (min 8 chars)
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className="w-full px-3.5 pr-9 py-2.5 text-sm rounded-xl border border-[#8FBC8F]/50 dark:border-[#244634] bg-[#F0FFF0]/40 dark:bg-[#091510]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Confirm Password
              </label>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                value={form.confirmPassword}
                onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#8FBC8F]/50 dark:border-[#244634] bg-[#F0FFF0]/40 dark:bg-[#091510]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-sm font-semibold shadow-md transition-all disabled:opacity-50"
          >
            {submitting ? 'Creating Account...' : 'Create Admin & Launch'}
          </button>
        </form>
        <DatabaseSwitchBar />
      </div>
    </div>
  );
}
