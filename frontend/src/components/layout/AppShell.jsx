import React, { useState } from 'react';
import Sidebar from './Sidebar';
import TopNav from './TopNav';

export default function AppShell({
  activePage,
  onNavigate,
  globalSearch,
  onGlobalSearch,
  children,
}) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#F0FFF0] dark:bg-[#091510] text-slate-900 dark:text-slate-100">
      <Sidebar
        activePage={activePage}
        onNavigate={onNavigate}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((c) => !c)}
      />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopNav
          activePage={activePage}
          globalSearch={globalSearch}
          onGlobalSearch={onGlobalSearch}
          onNavigate={onNavigate}
        />
        <main className="flex-1 overflow-y-auto p-5 lg:p-6">
          <div className="max-w-[1480px] mx-auto">{children}</div>
        </main>
      </div>
    </div>
  );
}
