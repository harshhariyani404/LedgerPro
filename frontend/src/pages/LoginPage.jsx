import React, { useState } from 'react';
import { Lock, User, Eye, EyeOff, ShieldCheck, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getApiErrorMessage } from '../services/api';
import { DatabaseSwitchBar } from '../components/common/DbSetupScreen';

export default function LoginPage() {
  const { login } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(identifier.trim(), password);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Invalid credentials. Please check your username and password.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F0FFF0] dark:bg-[#091510] p-6">
      <div className="w-full max-w-md bg-white dark:bg-[#0F2419] rounded-3xl shadow-xl shadow-[#2E8B57]/10 border border-[#8FBC8F]/40 dark:border-[#1E3A2B] p-8">
        <div className="flex items-center gap-3.5 mb-7">
          <div className="w-11 h-11 rounded-2xl bg-[#2E8B57] flex items-center justify-center text-white shadow-md shadow-[#3CB371]/30">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#2E8B57] dark:text-white">LedgerPro</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sign in to manage client accounts & settlements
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
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Username or Email
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-[#2E8B57]/70 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                autoFocus
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="admin or admin@company.com"
                className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-[#8FBC8F]/50 dark:border-[#244634] bg-[#F0FFF0]/40 dark:bg-[#091510] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3CB371] focus:bg-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#2E8B57]/70 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full pl-10 pr-10 py-2.5 text-sm rounded-xl border border-[#8FBC8F]/50 dark:border-[#244634] bg-[#F0FFF0]/40 dark:bg-[#091510] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3CB371] focus:bg-white"
              />
              <button
                type="button"
                onClick={() => setShowPassword((p) => !p)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#2E8B57]"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-sm font-semibold shadow-md shadow-[#3CB371]/25 transition-all disabled:opacity-50"
          >
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
        <DatabaseSwitchBar />
      </div>
    </div>
  );
}
