import React from 'react';

export default function LoadingSpinner({ label = 'Loading...' }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 gap-3">
      <div className="w-8 h-8 border-2 border-[#3CB371] border-t-transparent rounded-full animate-spin" />
      <span className="text-xs font-medium text-[#2E8B57] dark:text-[#8FBC8F]">{label}</span>
    </div>
  );
}
