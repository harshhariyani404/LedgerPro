import React, { useState, useRef, useEffect } from 'react';
import { Plus, Search, X } from 'lucide-react';

/** Searchable picker popover to choose a specific partner before attaching them to a form. */
export default function PartnerSearchPicker({
  partnersList = [],
  usedPartnerIds = [],
  onSelect,
  buttonSize = 'sm',
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  const usedSet = new Set(usedPartnerIds.map(String));
  const available = partnersList.filter((p) => !usedSet.has(String(p._id)));
  const q = query.trim().toLowerCase();
  const filtered = q
    ? available.filter(
        (p) =>
          p.partnerName?.toLowerCase().includes(q) ||
          p.username?.toLowerCase().includes(q)
      )
    : available;

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const handlePick = (partner) => {
    onSelect?.(partner);
    setQuery('');
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold flex items-center gap-1 ${
          buttonSize === 'md' ? 'px-3 py-1.5' : 'px-3 py-1'
        }`}
      >
        <Plus className="w-3.5 h-3.5" />
        Add Partner
      </button>

      {open && (
        <div className="absolute right-0 mt-1.5 w-72 bg-white dark:bg-[#0F2419] border border-[#8FBC8F]/60 dark:border-[#244634] rounded-2xl shadow-xl p-2.5 z-40 space-y-2">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-[#2E8B57]/70 absolute left-2.5 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setOpen(false);
                } else if (e.key === 'Enter' && filtered.length === 1) {
                  e.preventDefault();
                  handlePick(filtered[0]);
                }
              }}
              placeholder="Search partner name or code..."
              className="w-full pl-8 pr-7 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/50 bg-[#F0FFF0]/50 dark:bg-[#091510] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3CB371]"
            />
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="absolute right-2 text-slate-400 hover:text-slate-600"
              aria-label="Close partner search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="max-h-48 overflow-y-auto divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
            {partnersList.length === 0 ? (
              <div className="px-2 py-3 text-center text-xs text-slate-400">
                Create partners first in Clients &amp; Partners → Partners.
              </div>
            ) : available.length === 0 ? (
              <div className="px-2 py-3 text-center text-xs text-slate-400">
                All active partners are already attached.
              </div>
            ) : filtered.length === 0 ? (
              <div className="px-2 py-3 text-center text-xs text-slate-400">
                No partner matching &ldquo;{query}&rdquo;.
              </div>
            ) : (
              filtered.map((p) => (
                <button
                  key={p._id}
                  type="button"
                  onClick={() => handlePick(p)}
                  className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-[#F0FFF0] dark:hover:bg-[#173526] flex items-center justify-between gap-2 transition-colors"
                >
                  <span className="text-xs font-semibold text-slate-800 dark:text-white truncate">
                    {p.partnerName}
                  </span>
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">
                    {p.username}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
