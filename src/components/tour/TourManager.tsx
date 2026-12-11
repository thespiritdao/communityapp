'use client';

/**
 * TourManager — reads the user's canonical wallet (useUserWallet, not the
 * per-device CDP wallet) and feeds it to TourProvider, so tour progress follows
 * the member across devices.
 * Rendered inside providers.tsx so it has access to all provider contexts.
 * Also renders the global TourOverlay and TourPrompt portals.
 */

import { useUserWallet } from '@/hooks/useUserWallet';
import { TourProvider } from '@/context/TourContext';
import { TourOverlay } from './TourOverlay';
import { TourPrompt } from './TourPrompt';

interface TourManagerProps {
  children: React.ReactNode;
}

export function TourManager({ children }: TourManagerProps) {
  const userWallet = useUserWallet();

  return (
    <TourProvider walletAddress={userWallet}>
      {children}
      <TourOverlay />
      <TourPrompt />
    </TourProvider>
  );
}
