import React, { useState, useEffect } from 'react';
import {
  Cloud,
  HardDrive,
  Database,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  ExternalLink,
  ArrowLeft,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const MONGODB_DOWNLOAD_URL = 'https://www.mongodb.com/try/download/community';

export function DatabaseSwitchBar() {
  const { electronDbConfig, openDbSetupScreen } = useAuth();
  if (!window.electronAPI?.configureDbConnection) return null;

  const isCloud = electronDbConfig?.dbMode === 'cloud';
  return (
    <div className="mt-5 pt-4 border-t border-[#8FBC8F]/35 dark:border-[#1E3A2B] flex items-center justify-between gap-2 text-xs">
      <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
        {isCloud ? (
          <Cloud className="w-3.5 h-3.5 text-[#2E8B57]" />
        ) : (
          <HardDrive className="w-3.5 h-3.5 text-[#2E8B57]" />
        )}
        <span>
          Database:{' '}
          <strong className="text-slate-700 dark:text-slate-200">
            {isCloud ? 'Cloud MongoDB' : 'Local MongoDB'}
          </strong>
        </span>
      </div>
      <button
        type="button"
        onClick={openDbSetupScreen}
        className="font-semibold text-[#2E8B57] hover:text-[#3CB371] dark:text-[#8FBC8F] underline-offset-2 hover:underline"
      >
        Switch Database
      </button>
    </div>
  );
}

export default function DbSetupScreen({ allowCancel = false, initialError = '' }) {
  const { electronDbConfig, configureDesktopDb, closeDbSetupScreen, dbStatus } = useAuth();

  const [mode, setMode] = useState(
    electronDbConfig?.dbMode === 'local' ? 'local' : 'cloud'
  );
  const [cloudUri, setCloudUri] = useState('');
  const [localUri, setLocalUri] = useState('mongodb://127.0.0.1:27017/ledgerpro_accounts');
  const [showLocalAdvanced, setShowLocalAdvanced] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState(initialError || '');
  const [localMissing, setLocalMissing] = useState(false);

  useEffect(() => {
    if (electronDbConfig?.dbMode === 'local' || electronDbConfig?.dbMode === 'cloud') {
      setMode(electronDbConfig.dbMode);
    }
    if (electronDbConfig?.localMongoInstalled === false && electronDbConfig?.dbMode === 'local') {
      setLocalMissing(true);
    }
  }, [electronDbConfig]);

  const handleModeSelect = (nextMode) => {
    setMode(nextMode);
    setError('');
    setLocalMissing(false);
  };

  const handleConnect = async (e) => {
    e?.preventDefault?.();
    setError('');
    setLocalMissing(false);

    if (mode === 'cloud' && !cloudUri.trim()) {
      setError('Please paste your Cloud MongoDB URI.');
      return;
    }

    setConnecting(true);
    try {
      const res = await configureDesktopDb({
        mode,
        uri: mode === 'cloud' ? cloudUri.trim() : localUri.trim(),
      });
      if (!res?.ok) {
        setError(res?.error || 'Failed to connect to MongoDB.');
        if (mode === 'local' && res?.localMongoInstalled === false) {
          setLocalMissing(true);
        }
      }
    } finally {
      setConnecting(false);
    }
  };

  const handleDownloadMongo = async () => {
    if (window.electronAPI?.openExternalUrl) {
      await window.electronAPI.openExternalUrl(MONGODB_DOWNLOAD_URL);
    } else {
      window.open(MONGODB_DOWNLOAD_URL, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F0FFF0] dark:bg-[#091510] p-6">
      <div className="w-full max-w-2xl bg-white dark:bg-[#0F2419] rounded-3xl shadow-xl shadow-[#2E8B57]/10 border border-[#8FBC8F]/45 dark:border-[#1E3A2B] p-8 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[#2E8B57] flex items-center justify-center text-white shadow-md shadow-[#3CB371]/25 shrink-0">
              <Database className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[#2E8B57] dark:text-white">
                Choose Database Storage
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Select Cloud MongoDB (Atlas) or Local MongoDB on this computer before signing in.
              </p>
            </div>
          </div>
          {allowCancel && (
            <button
              type="button"
              onClick={closeDbSetupScreen}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
          )}
        </div>

        {/* Two Mode Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => handleModeSelect('cloud')}
            className={`text-left p-4 rounded-2xl border-2 transition-all space-y-2 ${
              mode === 'cloud'
                ? 'border-[#3CB371] bg-[#F0FFF0]/80 dark:bg-[#142D20] shadow-sm'
                : 'border-slate-200 dark:border-slate-700 hover:border-[#8FBC8F]'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="w-9 h-9 rounded-xl bg-[#2E8B57]/10 text-[#2E8B57] dark:text-[#8FBC8F] flex items-center justify-center">
                <Cloud className="w-5 h-5" />
              </div>
              {mode === 'cloud' && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#3CB371] text-white">
                  Selected
                </span>
              )}
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              Cloud MongoDB (Atlas)
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No local database install required. Paste your MongoDB Atlas URI to sync data in the cloud.
            </p>
          </button>

          <button
            type="button"
            onClick={() => handleModeSelect('local')}
            className={`text-left p-4 rounded-2xl border-2 transition-all space-y-2 ${
              mode === 'local'
                ? 'border-[#3CB371] bg-[#F0FFF0]/80 dark:bg-[#142D20] shadow-sm'
                : 'border-slate-200 dark:border-slate-700 hover:border-[#8FBC8F]'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="w-9 h-9 rounded-xl bg-[#2E8B57]/10 text-[#2E8B57] dark:text-[#8FBC8F] flex items-center justify-center">
                <HardDrive className="w-5 h-5" />
              </div>
              {mode === 'local' && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#3CB371] text-white">
                  Selected
                </span>
              )}
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              Local MongoDB (This PC)
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Offline storage on this PC (<span className="font-mono">127.0.0.1:27017</span>). Uses local MongoDB Server.
            </p>
          </button>
        </div>

        <form onSubmit={handleConnect} className="space-y-4">
          {mode === 'cloud' ? (
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Paste Your Cloud MongoDB Connection URI *
              </label>
              <input
                type="text"
                autoFocus
                value={cloudUri}
                onChange={(e) => setCloudUri(e.target.value)}
                placeholder="mongodb+srv://username:password@cluster.mongodb.net/ledgerpro_accounts?retryWrites=true&w=majority"
                className="w-full px-3.5 py-2.5 text-xs font-mono rounded-xl border border-[#8FBC8F]/60 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3CB371]"
              />
              {electronDbConfig?.maskedUri && electronDbConfig?.dbMode === 'cloud' && (
                <div className="text-[11px] text-slate-500 font-mono">
                  Current saved URI: {electronDbConfig.maskedUri}
                </div>
              )}
              <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                <div>• In MongoDB Atlas → Network Access, make sure your IP (or <span className="font-mono">0.0.0.0/0</span>) is allowed.</div>
                <div>• Include a database name after <span className="font-mono">.mongodb.net/</span> (for example <span className="font-mono">/ledgerpro_accounts</span>).</div>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  {electronDbConfig?.localMongoInstalled ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-[#3CB371]" />
                      <span className="font-semibold text-[#2E8B57] dark:text-[#8FBC8F]">
                        MongoDB Server detected on this PC
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-4 h-4 text-amber-500" />
                      <span className="font-semibold text-amber-700 dark:text-amber-300">
                        MongoDB Community Server not detected on this PC yet
                      </span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowLocalAdvanced((v) => !v)}
                  className="text-[11px] font-semibold text-slate-500 hover:text-[#2E8B57]"
                >
                  {showLocalAdvanced ? 'Hide URI' : 'Custom Local URI'}
                </button>
              </div>

              {!electronDbConfig?.localMongoInstalled && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 space-y-2">
                  <div className="font-semibold">
                    Install MongoDB Community Server to use Local mode (one-time setup):
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-[11px]">
                    <li>Download and run MongoDB Community Server (MSI installer).</li>
                    <li>Keep <strong>&ldquo;Install MongoDB as a Service&rdquo;</strong> checked during installation.</li>
                    <li>Click <strong>Connect Local Database</strong> below once installation finishes.</li>
                  </ol>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleDownloadMongo}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold inline-flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Download MongoDB Community Server
                    </button>
                    <button
                      type="button"
                      onClick={() => handleModeSelect('cloud')}
                      className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 text-[11px] font-semibold"
                    >
                      Use Cloud MongoDB Instead (No Install)
                    </button>
                  </div>
                </div>
              )}

              {showLocalAdvanced && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Local MongoDB URI
                  </label>
                  <input
                    type="text"
                    value={localUri}
                    onChange={(e) => setLocalUri(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              )}
            </div>
          )}

          {(error || (!dbStatus?.connected && dbStatus?.lastError && localMissing)) && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 space-y-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error || dbStatus?.lastError}</span>
              </div>
              {localMissing && (
                <div className="pl-6">
                  <button
                    type="button"
                    onClick={handleDownloadMongo}
                    className="text-xs font-bold underline inline-flex items-center gap-1"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Download MongoDB Community Server
                  </button>
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={connecting}
            className="w-full py-2.5 px-4 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-sm font-semibold shadow-md shadow-[#3CB371]/25 flex items-center justify-center gap-2 transition-all disabled:opacity-50"
          >
            {connecting ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                Connecting...
              </>
            ) : mode === 'cloud' ? (
              'Connect Cloud MongoDB & Continue'
            ) : (
              'Connect Local MongoDB & Continue'
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
