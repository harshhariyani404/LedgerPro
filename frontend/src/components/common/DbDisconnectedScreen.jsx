import React, { useState } from 'react';
import { Database, RefreshCw, AlertCircle, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import DbSetupScreen from './DbSetupScreen';

export default function DbDisconnectedScreen() {
  const { dbStatus, reconnectDb } = useAuth();
  const [retrying, setRetrying] = useState(false);
  const [customUri, setCustomUri] = useState('');
  const [uriMessage, setUriMessage] = useState('');

  if (window.electronAPI?.configureDbConnection) {
    return (
      <DbSetupScreen
        initialError={dbStatus?.lastError || 'Cannot reach MongoDB server at configured URI.'}
      />
    );
  }

  const handleRetry = async () => {
    setRetrying(true);
    setUriMessage('');
    try {
      await reconnectDb();
    } finally {
      setRetrying(false);
    }
  };

  const handleUpdateUri = async (e) => {
    e.preventDefault();
    if (!window.electronAPI?.updateMongoUri) return;
    setRetrying(true);
    setUriMessage('');
    try {
      const res = await window.electronAPI.updateMongoUri(customUri);
      if (res.ok) {
        setUriMessage('Connected successfully!');
        await reconnectDb();
      } else {
        setUriMessage(res.error || 'Failed to connect with provided URI.');
      }
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
      <div className="max-w-lg w-full bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl p-8">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-11 h-11 rounded-xl bg-rose-100 dark:bg-rose-950 text-rose-600 dark:text-rose-400 flex items-center justify-center">
            <Database className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">
              MongoDB Connection Unavailable
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Start your MongoDB service or verify the connection URI.
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5 mb-5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{dbStatus?.lastError || 'Cannot reach MongoDB server at configured URI.'}</span>
        </div>

        <button
          type="button"
          onClick={handleRetry}
          disabled={retrying}
          className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${retrying ? 'animate-spin' : ''}`} />
          {retrying ? 'Connecting...' : 'Retry Database Connection'}
        </button>

        {window.electronAPI?.updateMongoUri && (
          <form onSubmit={handleUpdateUri} className="mt-6 pt-6 border-t border-slate-200 dark:border-slate-800">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Update MongoDB Connection URI (Stored Locally)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={customUri}
                onChange={(e) => setCustomUri(e.target.value)}
                placeholder="mongodb://127.0.0.1:27017/ledgerpro_accounts"
                className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="submit"
                disabled={retrying || !customUri.trim()}
                className="px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
              >
                Save & Test
              </button>
            </div>
            {uriMessage && (
              <p className="text-xs mt-2 flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <CheckCircle2 className="w-3.5 h-3.5 text-indigo-500" />
                {uriMessage}
              </p>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
