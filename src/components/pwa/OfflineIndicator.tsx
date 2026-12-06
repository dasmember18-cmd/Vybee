import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-24 left-4 right-4 z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-amber-400/35 bg-[#101C30]/95 px-4 py-3 text-xs font-medium text-[#F5FAFF] shadow-xl backdrop-blur-xl lg:bottom-6 lg:left-auto lg:right-6"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-amber-300" />
      <span>Offline mode — showing cached VYBE interface and local drafts.</span>
    </div>
  );
};
