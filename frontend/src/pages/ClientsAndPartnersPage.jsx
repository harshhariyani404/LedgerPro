import React, { useState, useEffect } from 'react';
import { Users, Handshake } from 'lucide-react';
import ClientsPage from './ClientsPage';
import PartnersPage from './PartnersPage';

export default function ClientsAndPartnersPage({ initialTab = 'clients', onTabChange }) {
  const [tab, setTab] = useState(initialTab);

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  const switchTab = (next) => {
    setTab(next);
    onTabChange?.(next);
  };

  return (
    <div className="space-y-5">
      <div className="inline-flex p-1 rounded-2xl bg-white dark:bg-[#0F2419] border border-[#8FBC8F]/40">
        <button
          type="button"
          onClick={() => switchTab('clients')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
            tab === 'clients'
              ? 'bg-[#3CB371] text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:text-[#2E8B57]'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          Clients
        </button>
        <button
          type="button"
          onClick={() => switchTab('partners')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
            tab === 'partners'
              ? 'bg-[#3CB371] text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:text-[#2E8B57]'
          }`}
        >
          <Handshake className="w-3.5 h-3.5" />
          Partners
        </button>
      </div>

      {tab === 'clients' ? <ClientsPage /> : <PartnersPage />}
    </div>
  );
}
