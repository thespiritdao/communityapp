'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  useChainId,
  useReadContract,
  useBlockNumber,
  useWaitForTransactionReceipt,
} from 'wagmi';
import { useCurrentUser } from '@coinbase/cdp-hooks';
import { useUserWallet } from '@/hooks/useUserWallet';
import { useSendUserOperationWithAttribution as useSendUserOperation } from '@/hooks/useSendUserOperationWithAttribution';
import { useQueryClient } from '@tanstack/react-query';
import { base } from 'viem/chains';
import { encodeFunctionData, type Abi } from 'viem';
import MembershipTokenV2ABIJson from '@/abis/MembershipTokenV2ABI.json';
import DAOGovernorABIJson from '@/abis/DAO_GovernorABI.json';
import { ProposalThreadSelector } from './ProposalThreadSelector';
import { ThresholdPicker, type ThresholdPreset } from '@/features/pods/components/ThresholdPicker';
import { getPodGovernanceConfig, type PodGovernanceConfig } from '@/features/pods/services/podGovernanceConfigService';
import { insertProposalMetadata } from '@/features/governance/services/proposalMetadataService';
import { ExpectedOutcomeFields } from '@/features/governance/outcomes/ExpectedOutcomeFields';
import { PastOutcomes } from '@/features/governance/outcomes/OutcomesList';
import { draftError, emptyDraft } from '@/features/governance/outcomes/outcomes';
import {
  saveDraftAfterCreate,
  saveDraftForOnchainProposal,
} from '@/features/governance/outcomes/outcomeService';

const AdvocateMembershipABI = MembershipTokenV2ABIJson as Abi;
const DAOGovernorABI = DAOGovernorABIJson as Abi;
import { useToast } from '@/components/ui/use-toast';
import { createPublicClient, http } from 'viem';
import { useForum } from '@/features/forum/hooks/useForum';
import { htmlToMarkdown } from '@/features/governance/utils/proposalContent';
import { supabase } from '@/utils/supabaseClient';
import { fetchTokenBalances } from '@/utils/fetchTokenBalances';
import {
  getUserIdentity,
  canParticipateInGovernance,
  logUserIdentity,
} from '@/utils/accessControlUtils';
import { useHatPermissions } from '@/hooks/useHatPermissions';
import { GovernanceService } from '@/features/governance/services/governanceService';
import { useGovernancePermission } from '@/hooks/useGovernancePermission';
import UserTagging from '@/components/UserTagging';
import { useUnifiedNotifications } from '@/context/UnifiedNotificationContext';
import { votingReminderService } from '@/services/votingReminderService';
import { parseAbiItem, parseEventLogs } from 'viem';

const GOVERNOR_ADDRESS = process.env.NEXT_PUBLIC_DAO_GOVERNOR as `0x${string}`;

if (!GOVERNOR_ADDRESS) {
  throw new Error('Missing DAO Governor contract address');
}

type GovernanceTier = 'DAO_CONSTITUTIONAL' | 'POD_TREASURY_BINDING' | 'POD_OPERATIONAL';

interface ProposalFormData {
  title: string;
  body: string;
  forumThreadId: string;
  selectedToken: string; // token gating
  governanceTier: GovernanceTier;
  /** Optional per-proposal stricter approval threshold (basis points). Null = use pod default. */
  approvalOverrideBps: number | null;
}

interface CreateProposalFormProps {
  onSuccess?: () => void;
}

// Helper function to validate BigInt values
const validateBigIntArray = (values: any[], fieldName: string): bigint[] => {
  if (!Array.isArray(values)) {
    console.error(`❌ ${fieldName} is not an array:`, values);
    throw new Error(`${fieldName} must be an array`);
  }

  return values.map((value, index) => {
    if (value === null || value === undefined) {
      console.error(`❌ ${fieldName}[${index}] is null/undefined`);
      throw new Error(`${fieldName}[${index}] cannot be null or undefined`);
    }

    if (typeof value === 'bigint') {
      return value;
    }

    if (typeof value === 'number') {
      if (isNaN(value) || !isFinite(value)) {
        console.error(`❌ ${fieldName}[${index}] is NaN or infinite:`, value);
        throw new Error(`${fieldName}[${index}] cannot be NaN or infinite`);
      }
      const bigIntValue = BigInt(value);
      return bigIntValue;
    }

    if (typeof value === 'string') {
      if (value.trim() === '' || value === 'NaN') {
        console.error(
          `❌ ${fieldName}[${index}] is empty string or 'NaN':`,
          value,
        );
        throw new Error(`${fieldName}[${index}] cannot be empty or 'NaN'`);
      }
      try {
        const bigIntValue = BigInt(value);
        return bigIntValue;
      } catch (error) {
        console.error(
          `❌ Failed to convert ${fieldName}[${index}] string to BigInt:`,
          value,
          error,
        );
        throw new Error(
          `${fieldName}[${index}] '${value}' is not a valid integer`,
        );
      }
    }

    console.error(
      `❌ ${fieldName}[${index}] has unsupported type:`,
      typeof value,
      value,
    );
    throw new Error(
      `${fieldName}[${index}] has unsupported type: ${typeof value}`,
    );
  });
};

// Helper function to validate address arrays
const validateAddressArray = (
  addresses: any[],
  fieldName: string,
): `0x${string}`[] => {
  if (!Array.isArray(addresses)) {
    console.error(`❌ ${fieldName} is not an array:`, addresses);
    throw new Error(`${fieldName} must be an array`);
  }

  return addresses.map((address, index) => {
    if (typeof address !== 'string') {
      console.error(
        `❌ ${fieldName}[${index}] is not a string:`,
        typeof address,
        address,
      );
      throw new Error(`${fieldName}[${index}] must be a string`);
    }

    if (!address.startsWith('0x')) {
      console.error(
        `❌ ${fieldName}[${index}] doesn't start with 0x:`,
        address,
      );
      throw new Error(`${fieldName}[${index}] must start with 0x`);
    }

    if (address.length !== 42) {
      console.error(
        `❌ ${fieldName}[${index}] has wrong length:`,
        address.length,
        address,
      );
      throw new Error(`${fieldName}[${index}] must be 42 characters long`);
    }

    return address as `0x${string}`;
  });
};

// Helper function to validate calldata arrays
const validateCalldataArray = (
  calldatas: any[],
  fieldName: string,
): `0x${string}`[] => {
  if (!Array.isArray(calldatas)) {
    console.error(`❌ ${fieldName} is not an array:`, calldatas);
    throw new Error(`${fieldName} must be an array`);
  }

  return calldatas.map((calldata, index) => {
    if (typeof calldata !== 'string') {
      console.error(
        `❌ ${fieldName}[${index}] is not a string:`,
        typeof calldata,
        calldata,
      );
      throw new Error(`${fieldName}[${index}] must be a string`);
    }

    if (!calldata.startsWith('0x')) {
      console.error(
        `❌ ${fieldName}[${index}] doesn't start with 0x:`,
        calldata,
      );
      throw new Error(`${fieldName}[${index}] must start with 0x`);
    }

    return calldata as `0x${string}`;
  });
};

// Add validation utility (copied from Cart.tsx)
const validateTransactionData = (data: any) => {
  const validation = {
    isValid: true,
    issues: [] as string[],
    data: {} as any,
  };
  try {
    validation.data = JSON.parse(
      JSON.stringify(data, (key, value) => {
        if (typeof value === 'bigint') {
          return value.toString();
        }
        return value;
      }),
    );
    if (!validation.data.address) validation.issues.push('Missing address');
    if (!validation.data.chainId) validation.issues.push('Missing chainId');
    if (!validation.data.calls) validation.issues.push('Missing calls');
    if (Array.isArray(validation.data.calls)) {
      validation.data.calls.forEach((call: any, index: number) => {
        if (!call.address)
          validation.issues.push(`Call ${index}: Missing address`);
        if (!call.abi) validation.issues.push(`Call ${index}: Missing ABI`);
        if (!call.functionName)
          validation.issues.push(`Call ${index}: Missing functionName`);
        if (!Array.isArray(call.args))
          validation.issues.push(`Call ${index}: Missing args array`);
      });
    } else {
      validation.issues.push('Calls is not an array');
    }
    validation.isValid = validation.issues.length === 0;
  } catch (e) {
    validation.isValid = false;
    validation.issues.push(
      `Serialization error: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  return validation;
};

export function CreateProposalForm({
  onSuccess,
}: CreateProposalFormProps): React.ReactElement {
  const { currentUser } = useCurrentUser();
  const { sendUserOperation } = useSendUserOperation();
  // Identity wallet (canonical, from JWT) for balances, delegation checks and
  // attribution. The proposal itself is signed by this device's smart account
  // (currentUser.evmSmartAccounts[0]).
  const address = useUserWallet();
  const chainId = useChainId();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { userHats, permissions: hatPermissions, userRoles } = useHatPermissions();

  // Check wallet connection status
  const isConnected = Boolean(currentUser && address);

  // ✅ FIXED: Check governance participation permission for SPECIFIC pods, not global
  // Use pod-specific permissions instead of consolidated permissions to prevent bypass
  const podsWithGovernancePermission = React.useMemo(() => {
    return (userRoles || [])
      .filter(role => role.permissions?.governanceParticipation === true && role.podId)
      .map(role => role.podId);
  }, [userRoles]);

  // User can create proposals if they have governance permission in at least one pod
  const hasGovernancePermission = podsWithGovernancePermission.length > 0;

  console.log('🏛️ Governance Permission Check:', {
    address,
    isConnected,
    hasGovernancePermission,
    podsWithGovernance: podsWithGovernancePermission.length,
    userRolesCount: userRoles?.length || 0,
  });

  // Fetch token addresses from database
  const [advocateAddress, setAdvocateAddress] = useState<`0x${string}` | null>(null);
  const [pocAddress, setPocAddress] = useState<`0x${string}` | null>(null);
  const [advocateAddressLoading, setAdvocateAddressLoading] = useState(true);

  React.useEffect(() => {
    const fetchTokenAddresses = async () => {
      try {
        const { data, error } = await supabase
          .from('tokens')
          .select('id, contract_address')
          .in('id', ['advocate', 'poc'])
          .eq('is_active', true);

        if (error) {
          console.error('❌ Failed to fetch token addresses:', error);
          return;
        }

        for (const token of data || []) {
          if (token.id === 'advocate' && token.contract_address) {
            console.log('✅ Loaded Advocate token address:', token.contract_address);
            setAdvocateAddress(token.contract_address as `0x${string}`);
          }
          if (token.id === 'poc' && token.contract_address) {
            console.log('✅ Loaded PoC token address:', token.contract_address);
            setPocAddress(token.contract_address as `0x${string}`);
          }
        }
      } catch (err) {
        console.error('❌ Error fetching token addresses:', err);
      } finally {
        setAdvocateAddressLoading(false);
      }
    };

    fetchTokenAddresses();
  }, []);

  const [formData, setFormData] = useState<ProposalFormData>({
    title: '',
    body: '',
    forumThreadId: '',
    selectedToken: '',
    governanceTier: 'POD_OPERATIONAL',
    approvalOverrideBps: null,
  });
  // Optional: what the proposal should achieve, saved beside it once it exists.
  const [outcomeDraft, setOutcomeDraft] = useState(() => emptyDraft());
  const outcomeError = draftError(outcomeDraft);
  const [userTokens, setUserTokens] = useState<{ id: string; label: string }[]>(
    [],
  );

  // Pod governance config for the currently-selected pod, so the per-proposal
  // stricter override picker knows the floor it cannot drop below.
  const [podGovConfig, setPodGovConfig] = useState<PodGovernanceConfig | null>(null);
  const [showOverridePicker, setShowOverridePicker] = useState(false);

  useEffect(() => {
    const selected = formData.selectedToken;
    if (!selected || selected === 'dao-wide') {
      setPodGovConfig(null);
      return;
    }
    let cancelled = false;
    getPodGovernanceConfig(selected)
      .then((cfg) => {
        if (!cancelled) setPodGovConfig(cfg);
      })
      .catch((e) => console.error('Failed to load pod gov config', e));
    return () => {
      cancelled = true;
    };
  }, [formData.selectedToken]);

  // Reset the override + collapse the picker whenever the pod or tier changes.
  useEffect(() => {
    setShowOverridePicker(false);
    setFormData((prev) =>
      prev.approvalOverrideBps == null ? prev : { ...prev, approvalOverrideBps: null },
    );
  }, [formData.selectedToken, formData.governanceTier]);
  const { loadPosts } = useForum();
  const { refreshNotifications } = useUnifiedNotifications();

  const [debugMode, setDebugMode] = useState(true);
  const [isDelegating, setIsDelegating] = useState(false);
  const [delegationTxHash, setDelegationTxHash] = useState<
    `0x${string}` | undefined
  >();
  const [validationError, setValidationError] = useState<string | null>(null);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [governanceAccess, setGovernanceAccess] = useState<boolean | null>(
    null,
  ); // null = loading, boolean = result
  const [hasProcessedProposal, setHasProcessedProposal] = useState<
    string | null
  >(null);
  const [submissionStatus, setSubmissionStatus] = useState<string>('');

  // Check governance access when wallet connects
  useEffect(() => {
    const checkGovernanceAccess = async () => {
      if (!address || !isConnected) {
        setGovernanceAccess(false);
        return;
      }

      try {
        // Fetch token balances
        const tokenBalances = await fetchTokenBalances(address);

        // Get user identity
        const identity = await getUserIdentity(
          address,
          tokenBalances,
          userHats,
        );
        logUserIdentity(identity, 'Governance Access Check');

        // Check if user can participate in governance
        const canParticipate = canParticipateInGovernance(identity);
        console.log(`🗳️ User can participate in governance: ${canParticipate}`);

        setGovernanceAccess(canParticipate);
      } catch (error) {
        console.error('Error checking governance access:', error);
        setGovernanceAccess(false);
      }
    };

    checkGovernanceAccess();
  }, [address, isConnected, userHats]);

  // Get the latest block number (Base chain)
  const { data: latestBlock } = useBlockNumber();

  // Wait for delegation transaction confirmation
  const { isLoading: isDelegationPending, isSuccess: isDelegationSuccess } =
    useWaitForTransactionReceipt({
      hash: delegationTxHash,
      confirmations: 2, // Wait for 2 confirmations on Base
    });

  // Read NFT balance with more robust error handling
  const {
    data: nftBalance,
    isLoading: isLoadingBalance,
    refetch: refetchBalance,
    error: balanceError,
  } = useReadContract({
    address: advocateAddress || undefined,
    abi: AdvocateMembershipABI,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    query: {
      enabled: !!address && !!advocateAddress && isConnected,
      staleTime: 60000, // ✅ 1 minute
      gcTime: 120000, // ✅ 2 minutes
      retry: (failureCount, error) => {
        if (
          error?.message?.includes('429') ||
          error?.message?.includes('rate limit')
        ) {
          return false;
        }
        return failureCount < 2;
      },
      retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 10000),
    },
  });

  // Robust Voting Power Hooks
  const {
    data: votingPower,
    refetch: refetchVotingPower,
    isLoading: isLoadingVotingPower,
    error: votingPowerError,
  } = useReadContract({
    address: advocateAddress || undefined,
    abi: AdvocateMembershipABI,
    functionName: 'getVotes',
    args: address ? [address] : undefined,
    query: {
      enabled: !!address && !!advocateAddress && isConnected,
      refetchInterval: false, // ✅ Disable automatic refetching to reduce calls
      staleTime: 60000, // ✅ 1 minute - data stays fresh longer
      gcTime: 120000, // ✅ 2 minutes - keep in cache longer
      retry: (failureCount, error) => {
        // Don't retry on rate limit errors
        if (
          error?.message?.includes('429') ||
          error?.message?.includes('rate limit')
        ) {
          return false;
        }
        return failureCount < 2; // Only retry twice for other errors
      },
      retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 10000), // Exponential backoff
    },
  });

  // Check current delegate with better error handling
  const {
    data: currentDelegate,
    refetch: refetchDelegate,
    error: delegateError,
  } = useReadContract({
    address: advocateAddress || undefined,
    abi: AdvocateMembershipABI,
    functionName: 'delegates',
    args: address ? [address] : undefined,
    query: {
      enabled: !!address && !!advocateAddress && isConnected,
      staleTime: 60000, // ✅ 1 minute
      gcTime: 120000, // ✅ 2 minutes
      retry: (failureCount, error) => {
        if (
          error?.message?.includes('429') ||
          error?.message?.includes('rate limit')
        ) {
          return false;
        }
        return failureCount < 2;
      },
      retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 10000),
    },
  });

  // PoC token reads (for pod-level governance activation)
  const { data: pocBalance, isLoading: isLoadingPocBalance } = useReadContract({
    address: pocAddress || undefined,
    abi: AdvocateMembershipABI,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    query: { enabled: !!address && !!pocAddress && isConnected, staleTime: 60000, gcTime: 120000 },
  });
  const { data: pocVotingPower, isLoading: isLoadingPocVotingPower } = useReadContract({
    address: pocAddress || undefined,
    abi: AdvocateMembershipABI,
    functionName: 'getVotes',
    args: address ? [address] : undefined,
    query: { enabled: !!address && !!pocAddress && isConnected, staleTime: 60000, gcTime: 120000 },
  });
  const { data: pocDelegate } = useReadContract({
    address: pocAddress || undefined,
    abi: AdvocateMembershipABI,
    functionName: 'delegates',
    args: address ? [address] : undefined,
    query: { enabled: !!address && !!pocAddress && isConnected, staleTime: 60000, gcTime: 120000 },
  });

  // Get proposal threshold
  const { data: proposalThreshold, isLoading: isLoadingThreshold } =
    useReadContract({
      address: GOVERNOR_ADDRESS,
      abi: DAOGovernorABI,
      functionName: 'proposalThreshold',
      query: {
        enabled: !!GOVERNOR_ADDRESS && isConnected,
      },
    });

  // Public client for direct RPC test
  const publicClient = createPublicClient({
    chain: base,
    transport: http(process.env.NEXT_PUBLIC_RPC_URL!),
  });

  // Handle delegation transaction completion
  useEffect(() => {
    if (isDelegationSuccess && delegationTxHash) {
      // Delegation transaction confirmed

      // Clear caches and refetch after delegation success
      setTimeout(async () => {
        // Invalidate all queries to force fresh data
        queryClient.invalidateQueries();

        await Promise.all([
          refetchVotingPower(),
          refetchDelegate(),
          refetchBalance(),
        ]);

        setIsDelegating(false);
        setDelegationTxHash(undefined);

        toast({
          title: 'Delegation Successful!',
          description:
            'Your voting power is now active. You can create proposals.',
        });
      }, 3000);
    }
  }, [
    isDelegationSuccess,
    delegationTxHash,
    queryClient,
    refetchVotingPower,
    refetchDelegate,
    refetchBalance,
    toast,
  ]); // ❌ Removed votingPowerQueryKey from dependencies

  // ✅ Load user's pods with governance permission from database (not hardcoded)
  useEffect(() => {
    async function loadUserPodsWithGovernance() {
      if (!address) return;

      try {
        console.log('🗳️ Loading pods where user has governanceParticipation permission...');

        const tokens: { id: string; label: string }[] = [];
        const addedPodIds = new Set<string>(); // Track to avoid duplicates
        const EXEC_POD_ID = process.env.NEXT_PUBLIC_GOVERNANCE_POD_ID;

        // ✅ SECURITY FIX: Only load pods where user has governanceParticipation permission
        // Removed pod_leads bypass that allowed proposal creation without permission check
        for (const role of userRoles || []) {
          if (role.permissions?.governanceParticipation && role.podId) {
            const { data: pod } = await supabase
              .from('pods')
              .select('name')
              .eq('id', role.podId)
              .single();

            if (pod && !addedPodIds.has(role.podId)) {
              // ✅ If this is Executive Pod, add "SpiritDAO (All)" option for DAO-wide proposals.
              // DAO-wide proposals go through the on-chain Governor, independent of any pod's
              // governance_enabled flag, so this option is always available to exec members.
              if (role.podId === EXEC_POD_ID) {
                tokens.push({
                  id: 'dao-wide',
                  label: 'SpiritDAO (All Members)',
                });
                console.log(`  ✅ Added DAO-wide proposal option (Executive Pod member)`);
              }

              // Check pod-level governance module flag. If governance_enabled
              // is false on this pod, hide the pod itself from the dropdown —
              // existing proposals remain viewable on the governance page,
              // but no new pod-level proposals can be filed.
              const { data: mod } = await supabase
                .from('pod_modules')
                .select('governance_enabled')
                .eq('pod_id', role.podId)
                .maybeSingle();
              const govEnabled = mod?.governance_enabled ?? true; // backward compat

              if (govEnabled) {
                // Add the pod itself for pod-level proposals
                tokens.push({
                  id: role.podId,
                  label: pod.name,
                });
                addedPodIds.add(role.podId);
                console.log(`  ✅ Added pod with governance permission: ${pod.name}`);
              } else {
                console.log(`  🔒 Skipped pod (governance module disabled): ${pod.name}`);
                addedPodIds.add(role.podId);
              }
            }
          } else if (role.podId) {
            // Log pods where user does NOT have governance permission
            const { data: pod } = await supabase
              .from('pods')
              .select('name')
              .eq('id', role.podId)
              .single();
            if (pod) {
              console.log(`  ⚠️ Skipped pod (no governance permission): ${pod.name}`);
            }
          }
        }

        console.log(`📋 Total options available: ${tokens.length}`);
        setUserTokens(tokens);
      } catch (error) {
        console.error('❌ Error loading user pods with governance permission:', error);
        setUserTokens([]);
      }
    }

    loadUserPodsWithGovernance();
  }, [address, userRoles]);

  // Determine delegation needs with enhanced logic
  // Determine which token the user holds (and needs to activate)
  const hasAdvocateToken = !!nftBalance && BigInt(nftBalance.toString()) > 0n;
  const hasPocToken = !!pocBalance && BigInt(pocBalance.toString()) > 0n;

  // Check if a token needs activation (has balance but no voting power / not delegated to self)
  const advocateNeedsActivation = React.useMemo(() => {
    if (isLoadingBalance || isLoadingVotingPower || !address || !hasAdvocateToken) return false;
    if (votingPower && BigInt(votingPower.toString()) > 0n) {
      const d = currentDelegate as string | undefined;
      return !d || d.toLowerCase() !== address.toLowerCase();
    }
    return true;
  }, [address, hasAdvocateToken, votingPower, currentDelegate, isLoadingBalance, isLoadingVotingPower]);

  const pocNeedsActivation = React.useMemo(() => {
    if (isLoadingPocBalance || isLoadingPocVotingPower || !address || !hasPocToken) return false;
    if (pocVotingPower && BigInt(pocVotingPower.toString()) > 0n) {
      const d = pocDelegate as string | undefined;
      return !d || d.toLowerCase() !== address.toLowerCase();
    }
    return true;
  }, [address, hasPocToken, pocVotingPower, pocDelegate, isLoadingPocBalance, isLoadingPocVotingPower]);

  // needsDelegation: true if the user holds any governance token but hasn't activated it
  const needsDelegation = advocateNeedsActivation || pocNeedsActivation;

  // Which contract to call delegate() on
  const activationTokenAddress = advocateNeedsActivation ? advocateAddress : pocAddress;

  // Enhanced delegation handlers
  const handleDelegationStart = () => {
    // Starting delegation process
    setIsDelegating(true);
  };

  const handleDelegationSuccess = (transactionHash: `0x${string}`) => {
    // Delegation transaction submitted
    setDelegationTxHash(transactionHash);
    // Don't set isDelegating to false here - wait for confirmation
  };

  const handleDelegationError = (error: any) => {
    console.error('Delegation failed:', error);
    setIsDelegating(false);
    setDelegationTxHash(undefined);

    let errorMessage = 'Unknown error occurred';

    // Parse common error types
    if (error.message?.includes('NaN')) {
      errorMessage =
        'Invalid address parameter. Please try refreshing the page.';
    } else if (error.shortMessage) {
      errorMessage = error.shortMessage;
    } else if (error.message) {
      errorMessage = error.message;
    }

    toast({
      title: 'Delegation Failed',
      description: errorMessage,
      variant: 'destructive',
    });
  };

  // CDP transaction handler for delegation
  const handleCDPDelegation = useCallback(async () => {
    if (!currentUser?.evmSmartAccounts?.[0]) {
      toast({
        title: 'Error',
        description: 'Smart Account not found',
        variant: 'destructive',
      });
      return;
    }

    if (!address) {
      toast({
        title: 'Error',
        description: 'No address to delegate to',
        variant: 'destructive',
      });
      return;
    }

    handleDelegationStart();

    try {
      const smartAccount = currentUser.evmSmartAccounts[0];

      const tokenToActivate = activationTokenAddress;
      if (!tokenToActivate) {
        toast({ title: 'Error', description: 'No governance token found to activate', variant: 'destructive' });
        setIsDelegating(false);
        return;
      }

      const callData = encodeFunctionData({
        abi: AdvocateMembershipABI,
        functionName: 'delegate',
        args: [address],
      });

      console.log('🚀 CDP Activation:', {
        smartAccount,
        delegateTo: address,
        tokenContract: tokenToActivate,
      });

      const result = await sendUserOperation({
        evmSmartAccount: smartAccount,
        network: 'base',
        calls: [{
          to: tokenToActivate,
          value: 0n,
          data: callData,
        }],
        useCdpPaymaster: true,
      });

      console.log('✅ Delegation submitted:', result);

      // Use userOperationHash as transaction hash
      if (result.userOperationHash) {
        handleDelegationSuccess(result.userOperationHash as `0x${string}`);
      }

      toast({
        title: 'Delegation Submitted',
        description: 'Your voting power delegation is being processed.',
        variant: 'success',
      });
    } catch (error: any) {
      handleDelegationError(error);
    }
  }, [currentUser, address, sendUserOperation, toast]);

  // Handler for thread selection
  const handleThreadSelect = async (threadId: string) => {
    setFormData((prev) => ({ ...prev, forumThreadId: threadId }));
    if (threadId) {
      const result = await loadPosts(threadId, 0, 1);
      if (result.success && result.thread?.content) {
        // Forum posts are TipTap HTML; proposals speak markdown. Convert so
        // the textarea shows clean editable text and displays render rich.
        setFormData((prev) => ({
          ...prev,
          body: htmlToMarkdown(result.thread.content),
        }));
      }
    }
  };

  // Form handlers
  const handleFormChange = (field: keyof ProposalFormData, value: any) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setHasInteracted(true);
    // Clear validation error when form changes
    if (validationError) {
      setValidationError(null);
    }
  };

  // Active voting power: Advocate (DAO-wide) or PoC (pod-level)
  const hasAdvocateVotingPower = !!votingPower && BigInt(votingPower.toString()) > 0n;
  const hasPocVotingPower = !!pocVotingPower && BigInt(pocVotingPower.toString()) > 0n;

  const hasVotingPower = React.useMemo(() => {
    // Hat-based governance permission bypasses token requirement
    if (hasGovernancePermission) {
      return true;
    }
    const tier = formData.governanceTier;
    if (tier === 'DAO_CONSTITUTIONAL') {
      // DAO-wide votes require Advocate token
      return hasAdvocateVotingPower;
    }
    // POD_TREASURY_BINDING and POD_OPERATIONAL: PoC OR Advocate suffices
    return hasPocVotingPower || hasAdvocateVotingPower;
  }, [hasGovernancePermission, hasAdvocateVotingPower, hasPocVotingPower, formData.governanceTier]);

  // Check if user can create proposals
  const canCreateProposal = React.useMemo(() => {
    if (!hasGovernancePermission) {
      return false;
    }
    if (!hasVotingPower) {
      return false;
    }
    return true;
  }, [hasGovernancePermission, hasVotingPower]);

  // ENHANCED: Memoized proposal arguments with comprehensive validation and logging
  const proposalArgs = React.useMemo(() => {
    // Wait for advocate address to load from database
    if (!advocateAddress) {
      return [
        [] as `0x${string}`[],
        [] as bigint[],
        [] as `0x${string}`[],
        '',
        '',
        '',
      ] as const;
    }

    const targets = [advocateAddress];
    const values = [0n];
    const calldatas = [
      encodeFunctionData({
        abi: AdvocateMembershipABI,
        functionName: 'name',
        args: [],
      }),
    ];

    const description = `# ${formData.title}\n\n${formData.body}${formData.forumThreadId ? `\n\nForum: ${formData.forumThreadId}` : ''}`;
    try {
      setValidationError(null);

      // Only validate if user has actually started filling out the form and the form is not empty
      if (hasInteracted && (formData.title || formData.body)) {
        if (!formData.title?.trim())
          throw new Error('Title is required and cannot be empty');
        if (!formData.body?.trim())
          throw new Error('Body is required and cannot be empty');
      }
      if (
        targets.length !== values.length ||
        targets.length !== calldatas.length
      ) {
        throw new Error(
          `Array length mismatch: targets(${targets.length}), values(${values.length}), calldatas(${calldatas.length})`,
        );
      }

      // Log the constructed values for debug
      // Removed console.log statements for cleaner output

      return [
        targets,
        values,
        calldatas,
        description,
        formData.title,
        formData.forumThreadId || '',
      ] as const;
    } catch (error) {
      // Only log error if user is actively editing and form is not empty
      if (hasInteracted && (formData.title || formData.body)) {
        console.error('❌ === PROPOSAL ARGS PREPARATION FAILED ===');
        console.error('Error:', error);
        setValidationError(
          error instanceof Error ? error.message : 'Unknown validation error',
        );
      }
      // Return safe defaults so the component doesn't crash (but this proposal will fail to send)
      return [
        targets,
        values,
        calldatas,
        description,
        formData.title,
        formData.forumThreadId || '',
      ] as const;
    }
  }, [formData, advocateAddress, AdvocateMembershipABI, hasInteracted]);

  // Enhanced validation for submit button
  const canSubmitProposal = React.useMemo(() => {
    const checks = {
      canCreateProposal,
      needsDelegation: !needsDelegation,
      hasTitle: formData.title.trim().length > 0,
      hasBody: formData.body.trim().length > 0,
      notDelegating: !isDelegating,
      noValidationError: !validationError,
      outcomeComplete: !outcomeError,
      argsValid:
        proposalArgs &&
        proposalArgs[0].length > 0 &&
        proposalArgs[1].length > 0,
    };

    const canSubmit = Object.values(checks).every(Boolean);

    return canSubmit && !!formData.forumThreadId && !!formData.selectedToken;
  }, [
    canCreateProposal,
    needsDelegation,
    formData.title,
    formData.body,
    isDelegating,
    validationError,
    outcomeError,
    proposalArgs,
  ]);

  // ❌ REMOVED EARLY RETURNS - they violated Rules of Hooks by returning after hooks were called
  // Now we handle these cases in the JSX render instead

  const proposeCall = {
    address: GOVERNOR_ADDRESS,
    abi: DAOGovernorABI,
    functionName: 'proposeWithMetadata',
    args: [...proposalArgs] as unknown as any[], // flatten tuple to array to avoid deep type recursion
  };

  // Helper function to wait for receipt and extract real proposal ID
  const waitForProposalConfirmation = async (
    userOpHash: string,
    tempProposalId: string,
    proposalTitle: string,
    proposalBody: string,
    proposerAddress: string,
    forumThreadId?: string,
  ): Promise<string | null> => {
    try {
      console.log('\n========================================');
      console.log('🔄 PROPOSAL CONFIRMATION DIAGNOSTICS');
      console.log('========================================');
      console.log('   UserOperationHash:', userOpHash);
      console.log('   Temporary ID:', tempProposalId);
      console.log('   Proposer Address:', proposerAddress);
      console.log('   Title:', proposalTitle);
      console.log('   Body (first 100 chars):', proposalBody.substring(0, 100));

      // Create public client for Base
      const publicClient = createPublicClient({
        chain: base,
        transport: http(),
      });

      const currentBlock = await publicClient.getBlockNumber();
      console.log('   Current Block:', currentBlock);

      // Try to check if the transaction exists at all
      console.log('\n🔍 STEP 1: Checking if UserOperation transaction exists...');
      try {
        const tx = await publicClient.getTransaction({
          hash: userOpHash as `0x${string}`,
        });
        if (tx) {
          console.log('✅ Transaction found on-chain!');
          console.log('   Block Number:', tx.blockNumber);
          console.log('   From:', tx.from);
          console.log('   To:', tx.to);
          console.log('   Status:', tx.blockNumber ? 'Mined' : 'Pending');
        }
      } catch (txError: any) {
        console.log('⚠️ Transaction not found by userOperationHash:', txError.message);
        console.log('   This is expected for ERC-4337 transactions (hash mismatch)');
      }

      // APPROACH 1: Try to get receipt by userOperationHash (may work if hash matches)
      console.log('\n🔍 STEP 2: Attempting direct receipt lookup (5s timeout)...');
      let receipt;
      try {
        receipt = await publicClient.waitForTransactionReceipt({
          hash: userOpHash as `0x${string}`,
          timeout: 5_000, // Only wait 5 seconds instead of 30
        });
        console.log('✅ Receipt found! Block:', receipt.blockNumber);
        console.log('   Transaction Hash:', receipt.transactionHash);
        console.log('   Status:', receipt.status);

        // Parse ProposalCreated event from logs
        const proposalCreatedAbi = parseAbiItem(
          'event ProposalCreated(uint256 proposalId, address proposer, address[] targets, uint256[] values, string[] signatures, bytes[] calldatas, uint256 startBlock, uint256 endBlock, string description)',
        );

        const logs = parseEventLogs({
          abi: [proposalCreatedAbi],
          logs: receipt.logs,
        });

        if (logs.length > 0) {
          const realProposalId = logs[0].args.proposalId?.toString();
          if (realProposalId) {
            // Success via receipt lookup
            await supabase
              .from('proposal_metadata')
              .update({
                onchain_proposal_id: realProposalId,
                transaction_hash: receipt.transactionHash,
              })
              .eq('onchain_proposal_id', tempProposalId);

            // Also update pod_level_proposals if it exists (for deduplication to work)
            await supabase
              .from('pod_level_proposals')
              .update({
                onchain_proposal_id: realProposalId,
                transaction_hash: receipt.transactionHash,
              })
              .eq('onchain_proposal_id', tempProposalId);

            console.log('✅ Proposal metadata updated successfully');
            toast({
              title: '✅ Proposal Confirmed!',
              description: `Proposal #${realProposalId} is now live on-chain`,
            });

            return realProposalId;
          }
        }
      } catch (waitError: any) {
        console.warn('⚠️ Direct receipt lookup failed (expected for ERC-4337):', waitError.message);
        console.log('🔄 Proceeding to event query method (the reliable approach)...');
      }

      // APPROACH 2: Query on-chain events directly (handles ERC-4337 hash mismatch)
      console.log('\n🔍 STEP 3: Querying blockchain for ProposalCreated events...');
      console.log('   Governor Contract:', GOVERNOR_ADDRESS);

      // Wait 3 seconds for ERC-4337 bundler to process transaction
      console.log('   ⏳ Waiting 3 seconds for bundler to process transaction...');
      await new Promise(resolve => setTimeout(resolve, 3000));
      console.log('   ✅ Wait complete, querying events...');

      // Get latest block number (transactions may have been mined during the wait)
      const latestBlock = await publicClient.getBlockNumber();
      const fromBlock = latestBlock - 100n; // Look back ~5 minutes
      console.log('   Latest Block:', latestBlock);
      console.log('   Scanning blocks:', fromBlock, 'to', latestBlock, `(${100n} blocks)`);

      const proposalCreatedAbi = parseAbiItem(
        'event ProposalCreated(uint256 proposalId, address proposer, address[] targets, uint256[] values, string[] signatures, bytes[] calldatas, uint256 startBlock, uint256 endBlock, string description)',
      );

      console.log('   Event ABI:', proposalCreatedAbi.name);

      let logs;
      try {
        logs = await publicClient.getLogs({
          address: GOVERNOR_ADDRESS,
          event: proposalCreatedAbi,
          fromBlock,
          toBlock: latestBlock,
        });
        console.log(`✅ Query successful! Found ${logs.length} recent ProposalCreated events`);
      } catch (logError: any) {
        console.error('❌ Failed to query logs:', logError.message);
        console.error('   Full error:', logError);
        return null;
      }

      if (logs.length === 0) {
        console.log('⚠️ No ProposalCreated events found in the last 100 blocks');
        console.log('   This suggests the proposal transaction may not have been executed yet');
        console.log('   OR the transaction failed');
        console.log('   OR we\'re looking at the wrong contract address');
        return null;
      }

      // Build expected description format (MUST match the format used when creating the proposal)
      const expectedDescription = `# ${proposalTitle}\n\n${proposalBody}${forumThreadId ? `\n\nForum: ${forumThreadId}` : ''}`;

      console.log('   📋 Expected description includes forum ID:', !!forumThreadId);
      if (forumThreadId) {
        console.log('   📋 Forum Thread ID:', forumThreadId);
      }

      // Normalize function for comparison (handles whitespace differences)
      const normalizeDescription = (desc: string) => {
        return desc
          .trim()
          .replace(/\s+/g, ' ')  // Collapse multiple spaces
          .replace(/\n\s+/g, '\n')  // Remove leading spaces from lines
          .toLowerCase();
      };

      const normalizedExpected = normalizeDescription(expectedDescription);

      console.log('\n🔍 STEP 4: Matching proposal by proposer + description...');
      console.log('   Expected Proposer:', proposerAddress.toLowerCase());
      console.log('   Expected Description Length:', expectedDescription.length);
      console.log('   Expected Description (first 150 chars):');
      console.log('   "' + expectedDescription.substring(0, 150).replace(/\n/g, '\\n') + '..."');
      console.log('   Normalized Expected Length:', normalizedExpected.length);
      console.log('   Normalized Expected (first 150 chars):');
      console.log('   "' + normalizedExpected.substring(0, 150).replace(/\n/g, '\\n') + '..."');

      // Find matching proposal
      console.log(`\n📝 Checking ${logs.length} events for match...`);
      for (let i = 0; i < logs.length; i++) {
        const log = logs[i];
        const parsed = parseEventLogs({
          abi: [proposalCreatedAbi],
          logs: [log],
        })[0];

        const logProposer = (parsed.args.proposer as string)?.toLowerCase();
        const logDescription = parsed.args.description as string;
        const proposalId = parsed.args.proposalId?.toString();

        const normalizedLogDescription = normalizeDescription(logDescription || '');
        const exactMatch = logDescription === expectedDescription;
        const normalizedMatch = normalizedLogDescription === normalizedExpected;

        const proposerMatches = logProposer === proposerAddress.toLowerCase();

        console.log(`\n   ═══════════════════════════════════════`);
        console.log(`   Event ${i + 1}/${logs.length}:`);
        console.log('   ───────────────────────────────────────');
        console.log('     Proposal ID:', proposalId);
        console.log('     Block:', log.blockNumber);
        console.log('     Transaction Hash:', log.transactionHash);
        console.log('   ───────────────────────────────────────');
        console.log('     Proposer:', logProposer);
        console.log('     Proposer Match:', proposerMatches ? '✅ YES' : '❌ NO');
        console.log('   ───────────────────────────────────────');
        console.log('     Description Length:', logDescription?.length || 0);
        console.log('     Description (first 150 chars):');
        console.log('     "' + (logDescription?.substring(0, 150).replace(/\n/g, '\\n') || '') + '..."');
        console.log('   ───────────────────────────────────────');
        console.log('     Normalized Length:', normalizedLogDescription.length);
        console.log('     Normalized (first 150 chars):');
        console.log('     "' + normalizedLogDescription.substring(0, 150).replace(/\n/g, '\\n') + '..."');
        console.log('   ───────────────────────────────────────');
        console.log('     Exact Match:', exactMatch ? '✅ YES' : '❌ NO');
        console.log('     Normalized Match:', normalizedMatch ? '✅ YES' : '❌ NO');

        if (!exactMatch && !normalizedMatch && proposerMatches) {
          console.log('   ───────────────────────────────────────');
          console.log('     🔍 PROPOSER MATCHES BUT DESCRIPTION DIFFERS');
          console.log('     Comparing character by character (first 200):');
          const maxLen = Math.max(expectedDescription.length, (logDescription?.length || 0));
          for (let j = 0; j < Math.min(maxLen, 200); j++) {
            const expectedChar = expectedDescription[j] || '(end)';
            const logChar = (logDescription || '')[j] || '(end)';
            if (expectedChar !== logChar) {
              console.log(`       Position ${j}: Expected "${expectedChar}" (code ${expectedChar.charCodeAt(0)}) vs Got "${logChar}" (code ${logChar.charCodeAt(0)})`);
            }
          }
        }

        if (logProposer === proposerAddress.toLowerCase() && (exactMatch || normalizedMatch)) {
          const realProposalId = proposalId;

          console.log('\n========================================');
          console.log('✅ MATCH FOUND!');
          console.log('========================================');
          console.log('   Real Proposal ID:', realProposalId);
          console.log('   Transaction Hash:', log.transactionHash);
          console.log('   Block Number:', log.blockNumber);

          // Update database - BOTH tables
          const { error: updateError } = await supabase
            .from('proposal_metadata')
            .update({
              onchain_proposal_id: realProposalId,
              transaction_hash: log.transactionHash,
            })
            .eq('onchain_proposal_id', tempProposalId);

          if (updateError) {
            console.error('❌ Failed to update proposal_metadata:', updateError);
          } else {
            console.log('✅ Proposal metadata updated successfully in database');
          }

          // ✅ ALSO update pod_level_proposals if it exists
          const { error: podUpdateError } = await supabase
            .from('pod_level_proposals')
            .update({
              onchain_proposal_id: realProposalId,
              transaction_hash: log.transactionHash,
            })
            .eq('onchain_proposal_id', tempProposalId);

          if (podUpdateError) {
            console.log('ℹ️ No pod-level proposal to update (this is OK for DAO-wide proposals)');
          } else {
            console.log('✅ Pod-level proposal also updated with real ID');
          }

          toast({
            title: '✅ Proposal Confirmed!',
            description: `Proposal #${realProposalId} is now live on-chain`,
          });

          return realProposalId;
        }
      }

      console.log('\n========================================');
      console.log('⏳ NO MATCH FOUND');
      console.log('========================================');
      console.log('   Checked', logs.length, 'events but none matched');
      console.log('   Possible reasons:');
      console.log('   1. Transaction still pending (not yet mined)');
      console.log('   2. Transaction failed (check wallet/bundler)');
      console.log('   3. Description format mismatch');
      console.log('   4. Wrong contract address');
      console.log('   Will retry automatically in background polling');
      console.log('========================================\n');
      return null;
    } catch (error: any) {
      console.error('\n========================================');
      console.error('❌ ERROR IN CONFIRMATION PROCESS');
      console.error('========================================');
      console.error('Error message:', error.message);
      console.error('Error stack:', error.stack);
      console.error('========================================\n');
      return null;
    }
  };

  const warnOutcomeNotSaved = () =>
    toast({
      title: 'Expected outcome not saved',
      description:
        'Your proposal was created. Open it on the Vote tab and choose "Add the expected outcome" to try again.',
      variant: 'destructive',
    });

  // CDP transaction handler for proposal creation
  const handleCDPProposalCreation = useCallback(async () => {
    if (!currentUser?.evmSmartAccounts?.[0] || !proposalArgs) {
      toast({
        title: 'Error',
        description: 'Cannot create proposal - missing required data',
        variant: 'destructive',
      });
      return;
    }

    // ✅ SECURITY: Validate governance permission based on proposal scope
    // DAO_CONSTITUTIONAL (dao-wide) → must have governanceParticipation in exec pod
    // Pod-level proposals → must have governanceParticipation in the specific pod
    const selectedPodId = formData.selectedToken;
    const EXEC_POD_ID_AUTH = process.env.NEXT_PUBLIC_GOVERNANCE_POD_ID;
    const isDaoWide = !selectedPodId || selectedPodId === 'dao-wide';
    const podToCheck = isDaoWide ? EXEC_POD_ID_AUTH : selectedPodId;

    if (podToCheck && !podsWithGovernancePermission.includes(podToCheck)) {
      console.error('❌ Authorization failed: User does not have governance permission in selected pod', {
        selectedPod: selectedPodId,
        podToCheck,
        allowedPods: podsWithGovernancePermission,
      });
      toast({
        title: 'Authorization Error',
        description: isDaoWide
          ? 'DAO-wide proposals require Executive Pod membership'
          : 'You do not have governance participation permission in the selected pod',
        variant: 'destructive',
      });
      return;
    }

    // ✅ Proposal-type routing
    // - selectedPodId === 'dao-wide'  → DAO-wide on-chain proposal (Executive Pod members vote)
    // - selectedPodId === <pod uuid>  → Pod-scoped proposal; tier dropdown decides:
    //     POD_OPERATIONAL       → DB-only (pod_level_proposals)
    //     POD_TREASURY_BINDING  → on-chain Governor + DB record
    //
    // Executive Pod is treated like any other pod here: when it's
    // selected (as opposed to the 'dao-wide' synthetic option exec
    // members also see), the tier dropdown is authoritative — so the
    // exec pod can run internal off-chain votes scoped to its own
    // members, separate from DAO-wide governance.
    const EXEC_POD_ID = process.env.NEXT_PUBLIC_GOVERNANCE_POD_ID;
    const isPodLevelProposal = selectedPodId && selectedPodId !== 'dao-wide';

    console.log('🏛️ [PROPOSAL TYPE]', {
      selectedPod: selectedPodId,
      execPodId: EXEC_POD_ID,
      isPodLevel: isPodLevelProposal,
      isExecPodInternal:
        isPodLevelProposal && selectedPodId === EXEC_POD_ID,
      type: isPodLevelProposal
        ? selectedPodId === EXEC_POD_ID
          ? 'Executive Pod internal (pod-scoped, exec members vote)'
          : 'Pod-Level (pod-scoped voting)'
        : 'DAO-Wide (on-chain, Executive Pod voting)',
    });

    if (isPodLevelProposal) {
      // ✅ TIER ROUTING: POD_OPERATIONAL → DB only (no Governor submission)
      const tier = formData.governanceTier;

      if (tier === 'POD_OPERATIONAL') {
        console.log('🌱 [POD_OPERATIONAL] Creating DB-only proposal (no blockchain submission)');
        setSubmissionStatus('💾 Saving operational proposal to database...');

        // Capture form values before reset
        const proposalTitle = formData.title;
        const proposalBody = formData.body;
        const proposalTokenId = formData.selectedToken;
        const proposalForumThreadId = formData.forumThreadId;

        setFormData({ title: '', body: '', forumThreadId: '', selectedToken: '', governanceTier: 'POD_OPERATIONAL', approvalOverrideBps: null });
        setOutcomeDraft(emptyDraft());
        setHasInteracted(false);

        try {
          const proposalId = await GovernanceService.createPodLevelProposal({
            title: proposalTitle,
            description: proposalBody,
            pod_id: (proposalTokenId && proposalTokenId !== 'dao-wide') ? proposalTokenId : null,
            created_by: address!,
            governance_tier: 'POD_OPERATIONAL',
            approval_threshold_override_bps: formData.approvalOverrideBps,
            metadata: {
              forum_thread_id: proposalForumThreadId,
              choices: ['For', 'Against', 'Abstain'],
            },
          });

          console.log('✅ [POD_OPERATIONAL] Proposal saved to DB');
          const outcomeSaved = await saveDraftAfterCreate(
            { podProposalId: proposalId },
            outcomeDraft,
          );
          setSubmissionStatus('✅ Proposal created successfully!');
          setTimeout(() => setSubmissionStatus(''), 3000);

          toast({
            title: '✅ Proposal Created',
            description: 'Your operational proposal is now open for voting in your pod.',
          });
          if (!outcomeSaved) warnOutcomeNotSaved();

          onSuccess?.();
          setTimeout(() => refreshNotifications(), 2000);
        } catch (dbError: any) {
          console.error('❌ [POD_OPERATIONAL] DB insert failed:', dbError);
          setSubmissionStatus('❌ Failed to create proposal');
          setTimeout(() => setSubmissionStatus(''), 5000);
          toast({
            title: 'Proposal Failed',
            description: dbError.message || 'Failed to save proposal',
            variant: 'destructive',
          });
        }
        return; // ← Stop here. Do NOT submit to Governor.
      }

      // POD_TREASURY_BINDING: fall through to on-chain submission below.
      // After blockchain submission, we'll also save to pod_level_proposals table.
      console.log('🏛️ [POD_TREASURY_BINDING] Will submit on-chain AND save to pod_level_proposals table');
    }

    // ✅ CREATE DAO-WIDE / TREASURY-BINDING PROPOSAL (on-chain, Governor)
    const smartAccount = currentUser.evmSmartAccounts[0];

    try {
      setSubmissionStatus('🔄 Preparing transaction...');

      // ✅ VALIDATE: Ensure all addresses are properly formatted before encoding
      const targets = proposalArgs[0];
      const values = proposalArgs[1];
      const calldatas = proposalArgs[2];

      console.log('🔍 Pre-encoding validation:');
      console.log('  Targets:', targets);
      console.log('  Target lengths:', targets.map((t: string) => t.length));
      console.log('  Values:', values.map((v: bigint) => v.toString()));
      console.log('  Calldatas length:', calldatas.length);

      // Validate address format
      for (let i = 0; i < targets.length; i++) {
        const addr = targets[i];
        if (typeof addr !== 'string') {
          throw new Error(`Target[${i}] is not a string: ${typeof addr}`);
        }
        if (!addr.startsWith('0x')) {
          throw new Error(`Target[${i}] doesn't start with 0x: ${addr}`);
        }
        if (addr.length !== 42) {
          throw new Error(`Target[${i}] has invalid length ${addr.length} (expected 42): ${addr}`);
        }
      }

      console.log('✅ All addresses validated successfully');

      // Encode the proposal call
      const callData = encodeFunctionData({
        abi: DAOGovernorABI,
        functionName: 'proposeWithMetadata',
        args: proposalArgs,
      });

      console.log('🚀 CDP Proposal Creation:', {
        smartAccount,
        args: proposalArgs,
        callData: callData.substring(0, 100) + '...',
        callDataLength: callData.length,
        targetContract: GOVERNOR_ADDRESS,
        governorAddressLength: GOVERNOR_ADDRESS.length,
      });

      setSubmissionStatus('📡 Submitting to blockchain...');

      // ✅ VALIDATE: Governor address before sending transaction
      if (!GOVERNOR_ADDRESS || GOVERNOR_ADDRESS.length !== 42) {
        throw new Error(`Invalid GOVERNOR_ADDRESS: ${GOVERNOR_ADDRESS} (length: ${GOVERNOR_ADDRESS?.length})`);
      }

      console.log('🔍 Transaction call validation:');
      console.log('  To:', GOVERNOR_ADDRESS);
      console.log('  To length:', GOVERNOR_ADDRESS.length);
      console.log('  Data:', callData.substring(0, 50) + '...');

      const result = await sendUserOperation({
        evmSmartAccount: smartAccount,
        network: 'base',
        calls: [{
          to: GOVERNOR_ADDRESS,
          value: 0n,
          data: callData,
        }],
        useCdpPaymaster: true,
      });

      console.log('✅ Proposal submitted:', result);
      console.log('🔑 UserOperation Hash:', result.userOperationHash);
      console.log('📝 Smart Account:', smartAccount);

      // Process success (extracted from OnchainKit onSuccess)
      setHasInteracted(false);
      const txHash = result.userOperationHash;

      if (hasProcessedProposal === txHash) {
        return;
      }
      setHasProcessedProposal(txHash || null);

      setSubmissionStatus('✅ Transaction submitted! Creating proposal metadata...');

      toast({
        title: '✅ Proposal Submitted!',
        description: 'Waiting for blockchain confirmation...'
      });

      // Capture form data values before resetting (for use in async callbacks)
      const proposalTitle = formData.title;
      const proposalBody = formData.body;
      const proposalTokenId = formData.selectedToken;
      const proposalForumThreadId = formData.forumThreadId;
      const proposalGovernanceTier = formData.governanceTier;

      // Reset form
      setFormData({
        title: '',
        body: '',
        forumThreadId: '',
        selectedToken: '',
        governanceTier: 'POD_OPERATIONAL',
        approvalOverrideBps: null,
      });
      setOutcomeDraft(emptyDraft());

      // Use a temporary ID based on the user operation hash
      const tempProposalId = txHash ? `temp_${txHash.slice(2, 10)}` : null;
      console.log('🆔 Temporary Proposal ID:', tempProposalId);

      if (tempProposalId && txHash) {
        try {
          // On-chain proposals (DAO_CONSTITUTIONAL / POD_TREASURY_BINDING) are tracked
          // exclusively via proposal_metadata. Writing to pod_level_proposals here would
          // cause the proposal to appear twice in the governance list.
          await insertProposalMetadata({
            tempProposalId,
            title: proposalTitle,
            description: proposalBody,
            proposerAddress: address!,
            forumThreadId: proposalForumThreadId,
            tokenId: proposalTokenId,
            transactionHash: txHash,
          }).catch((e) =>
            console.error('❌ Error inserting proposal metadata:', e),
          );

          // Before the confirmation step below swaps the temporary id.
          if (!(await saveDraftForOnchainProposal(tempProposalId, outcomeDraft))) {
            warnOutcomeNotSaved();
          }

          setSubmissionStatus('⏳ Waiting for blockchain confirmation (this may take 30-60 seconds)...');

          // Wait for on-chain confirmation and update with real ID
          // This runs in the background - don't await it
          waitForProposalConfirmation(
            txHash,
            tempProposalId,
            proposalTitle,
            proposalBody,
            address!,
            proposalForumThreadId, // Pass forum thread ID so we can match the exact description format
          ).then((realProposalId) => {
            if (realProposalId) {
              setSubmissionStatus('✅ Proposal confirmed on-chain! Sending notifications...');

              // Send token holder notifications with real ID
              if (proposalTokenId) {
                votingReminderService.notifyTokenHoldersOfNewProposal(
                  realProposalId,
                  proposalTitle,
                  address!,
                ).then(() => {
                  console.log('✅ Token holder notifications sent');
                  setSubmissionStatus('✅ Proposal created successfully!');
                  setTimeout(() => setSubmissionStatus(''), 3000);
                }).catch((err) => {
                  console.error('❌ Error creating token holder notifications:', err);
                  setSubmissionStatus('⚠️ Proposal created but notification failed');
                  setTimeout(() => setSubmissionStatus(''), 5000);
                });
              } else {
                setSubmissionStatus('✅ Proposal created successfully!');
                setTimeout(() => setSubmissionStatus(''), 3000);
              }

              // Refresh proposals list to show confirmed proposal
              onSuccess?.();
            } else {
              setSubmissionStatus('⏳ Proposal pending confirmation - will update automatically');
              setTimeout(() => setSubmissionStatus(''), 5000);
              console.log('⏳ Proposal remains in pending state - will be confirmed later');
            }
          }).catch((err) => {
            console.error('❌ Error in confirmation process:', err);
            setSubmissionStatus('⚠️ Confirmation check failed - proposal may still be processing');
            setTimeout(() => setSubmissionStatus(''), 5000);
          });

          console.log('✅ Proposal submitted with temporary ID - confirmation in progress');
        } catch (error) {
          console.error('❌ Error in post-transaction processing:', error);
          setSubmissionStatus('❌ Error processing proposal');
          setTimeout(() => setSubmissionStatus(''), 5000);
        }
      }

      // Refresh and reload immediately (will show pending proposal)
      onSuccess?.();
      setTimeout(() => {
        refreshNotifications();
        // Don't reload the page - it logs users out
        // Just refresh the proposals list via onSuccess callback
      }, 2000);

    } catch (error: any) {
      console.error('❌ Proposal Transaction Error:', error.message);
      console.error('Full error:', error);
      setSubmissionStatus('❌ Transaction failed');
      setTimeout(() => setSubmissionStatus(''), 5000);
      toast({
        title: 'Proposal Failed',
        description: error.message || 'Unknown error',
        variant: 'destructive',
      });
    }
  }, [currentUser, proposalArgs, sendUserOperation, formData, outcomeDraft, address, toast, hasProcessedProposal, onSuccess, refreshNotifications, podsWithGovernancePermission]);

  // Validate transaction data before rendering Transaction
  const transactionData = {
    address: address?.toLowerCase() as `0x${string}`,
    chainId: base.id, // Use base.id for Base
    calls: [proposeCall],
    isSponsored: true,
  };
  const validation = validateTransactionData(transactionData);
  if (validation.isValid) {
    // Transaction data validated successfully
  } else {
    console.error('Invalid transaction data:', validation.issues);
  }

  // ✅ Handle error states in render instead of early returns
  if (!isConnected || !address) {
    return (
      <div className="proposal-form p-6">
        <h2 className="text-2xl font-bold mb-4">Create a New Proposal</h2>
        <div className="mb-4" style={{ color: '#8B3A3A' }}>
          Please connect your wallet to create proposals.
        </div>
      </div>
    );
  }

  if (chainId !== base.id) {
    return (
      <div className="proposal-form p-6">
        <h2 className="text-2xl font-bold mb-4">Create a New Proposal</h2>
        <div className="mb-4" style={{ color: '#8B3A3A' }}>
          Please switch to Base network. Currently on chain ID: {chainId}
        </div>
      </div>
    );
  }

  // Show loading state while fetching Advocate address from database
  if (advocateAddressLoading) {
    return (
      <div className="proposal-form p-6">
        <h2 className="text-2xl font-bold mb-4">Create a New Proposal</h2>
        <div className="mb-4 flex items-center">
          <div
            className="w-6 h-6 rounded-full animate-spin mr-3"
            style={{
              border: '3px solid #2F5D50',
              borderTopColor: 'transparent',
            }}
          ></div>
          <span>Loading governance configuration...</span>
        </div>
      </div>
    );
  }

  if (!GOVERNOR_ADDRESS || !advocateAddress) {
    return (
      <div className="proposal-form p-6">
        <h2 className="text-2xl font-bold mb-4">Create a New Proposal</h2>
        <div className="mb-4" style={{ color: '#8B3A3A' }}>
          Missing contract addresses. Please check the governance token configuration.
        </div>
      </div>
    );
  }

  return (
    <div className="py-8">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">

        <div className="bg-white rounded-xl shadow-lg overflow-hidden">
          <div className="p-8">

            {validationError ? (
              <div
                className="mb-6 p-4 rounded-lg"
                style={{
                  backgroundColor: '#F5E6E6',
                  borderWidth: '1px',
                  borderStyle: 'solid',
                  borderColor: '#D9B3B3',
                }}
              >
                <h4 className="font-medium mb-2" style={{ color: '#5C1F1F' }}>
                  Validation Error
                </h4>
                <p className="text-sm" style={{ color: '#8B3A3A' }}>
                  {validationError}
                </p>
              </div>
            ) : null}

            <div
              className="mb-8 p-6 rounded-lg"
              style={{
                backgroundColor: '#E8F1EE',
                borderWidth: '1px',
                borderStyle: 'solid',
                borderColor: '#B8D9CA',
              }}
            >
              <h4 className="font-semibold mb-3" style={{ color: '#1F453A' }}>
                📋 Requirements
              </h4>
              <div
                className="grid md:grid-cols-2 gap-4 text-sm"
                style={{ color: '#2F5D50' }}
              >
                <div className="space-y-2">
                  <div className="flex items-center">
                    <span
                      className="w-2 h-2 rounded-full mr-2"
                      style={{
                        backgroundColor:
                          nftBalance !== undefined && nftBalance !== null && BigInt(String(nftBalance)) > 0n
                            ? '#3F7A5A'
                            : '#8B3A3A',
                      }}
                    />
                    Verified Member
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center">
                    <span
                      className="w-2 h-2 rounded-full mr-2"
                      style={{
                        backgroundColor:
                          nftBalance !== undefined && nftBalance !== null && BigInt(String(nftBalance)) > 0n
                            ? '#3F7A5A'
                            : '#8B3A3A',
                      }}
                    />
                    Role w/ Governance Permissions
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center">
                    <span
                      className="w-2 h-2 rounded-full mr-2"
                      style={{
                        backgroundColor:
                          formData.title.length >= 10 ? '#3F7A5A' : '#C6933F',
                      }}
                    />
                    Clear, descriptive title
                  </div>
                  <div className="flex items-center">
                    <span
                      className="w-2 h-2 rounded-full mr-2"
                      style={{
                        backgroundColor:
                          formData.body.length >= 50 ? '#3F7A5A' : '#C6933F',
                      }}
                    />
                    Detailed description (50+ chars)
                  </div>
                </div>
              </div>
            </div>


            {needsDelegation && (
              <div
                className="mb-6 p-4 rounded-lg"
                style={{
                  backgroundColor: '#FAF4EC',
                  borderWidth: '1px',
                  borderStyle: 'solid',
                  borderColor: '#E8D7B8',
                }}
              >
                <div className="flex items-center">
                  <div className="w-5 h-5 mr-3" style={{ color: '#C6933F' }}>
                    ⚠️
                  </div>
                  <p className="font-medium" style={{ color: '#8F6B2F' }}>
                    Activation Required
                  </p>
                </div>
                <p className="text-sm mt-2" style={{ color: '#C6933F' }}>
                  {advocateNeedsActivation
                    ? `You hold ${nftBalance?.toString()} Advocate token(s) but need to activate your governance participation.`
                    : `You hold ${pocBalance?.toString()} PoC token(s) but need to activate your governance participation.`}
                </p>

                {isDelegating && (
                  <div
                    className="mb-3 p-2 rounded text-sm"
                    style={{
                      backgroundColor: '#E8F1EE',
                      borderWidth: '1px',
                      borderStyle: 'solid',
                      borderColor: '#B8D9CA',
                      color: '#2F5D50',
                    }}
                  >
                    {isDelegationPending
                      ? '⏳ Waiting for transaction confirmation...'
                      : '🔄 Activation in progress...'}
                  </div>
                )}

                <div className="flex flex-col space-y-2">
                  <button
                    onClick={handleCDPDelegation}
                    disabled={isDelegating || !address}
                    className="w-full disabled:bg-gray-400 disabled:cursor-not-allowed text-white font-medium py-2 px-4 rounded transition-colors bg-[#C6933F] hover:bg-[#8F6B2F]"
                  >
                    {isDelegating
                      ? 'Activating...'
                      : 'Activate Governance Participation'}
                  </button>
                  <div className="text-xs" style={{ color: '#C6933F' }}>
                    This transaction will register your governance participation,
                    enabling you to vote and create proposals.
                  </div>
                </div>
              </div>
            )}


            {!needsDelegation &&
              (hasAdvocateToken || hasPocToken) &&
              !hasAdvocateVotingPower && !hasPocVotingPower ? (
                <div
                  className="mb-6 p-4 rounded-lg"
                  style={{
                    backgroundColor: '#F5E6E6',
                    borderWidth: '1px',
                    borderStyle: 'solid',
                    borderColor: '#D9B3B3',
                  }}
                >
                  <div className="flex items-center">
                    <div className="w-5 h-5 mr-3" style={{ color: '#8B3A3A' }}>
                      🚨
                    </div>
                    <p className="font-medium" style={{ color: '#5C1F1F' }}>
                      Voting Power Issue Detected
                    </p>
                  </div>
                  <p className="text-sm mt-2" style={{ color: '#8B3A3A' }}>
                    You hold governance token(s) but have 0 active voting power. This may be
                    due to a contract redeployment. Please re-activate your governance participation.
                  </p>

                  <div className="flex flex-col space-y-2">
                    <button
                      onClick={async () => {
                        await handleCDPDelegation();
                        // Force refetch after delegation
                        setTimeout(() => {
                          refetchVotingPower();
                          refetchDelegate();
                          refetchBalance();
                        }, 3000);
                      }}
                      disabled={isDelegating || !address}
                      className="w-full disabled:bg-gray-400 disabled:cursor-not-allowed text-white font-medium py-2 px-4 rounded transition-colors bg-[#8B3A3A] hover:bg-[#5C1F1F]"
                    >
                      {isDelegating ? 'Activating...' : 'Re-activate Governance Participation'}
                    </button>
                    <div className="text-xs" style={{ color: '#8B3A3A' }}>
                      This will delegate your voting power to yourself. This
                      is needed after contract redeployments.
                    </div>
                  </div>
                </div>
              ) : null}


            <details className="mb-6">
              <summary className="cursor-pointer text-sm text-gray-600 hover:text-gray-800 flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={debugMode}
                  onChange={(e) => setDebugMode(e.target.checked)}
                  className="mr-2"
                />
                Enhanced Debug Information
              </summary>
              <div className="mt-2 p-3 bg-gray-100 rounded text-xs font-mono space-y-1">
                <div>Address: {address || 'N/A'}</div>
                <div>Wallet: CDP Smart Account</div>
                <div>NFT Balance: {nftBalance?.toString() || 'N/A'}</div>
                <div>Voting Power: {votingPower?.toString() || 'N/A'}</div>
                <div>
                  Proposal Threshold: {proposalThreshold?.toString() || 'N/A'}
                </div>
                <div>Current Delegate: {currentDelegate ? String(currentDelegate) : 'N/A'}</div>
                <div>Needs Delegation: {needsDelegation ? 'Yes' : 'No'}</div>
                <div className="font-bold" style={{ color: '#2F5D50' }}>
                  Has Governance Permission:{' '}
                  {hasGovernancePermission ? 'Yes ✅' : 'No ❌'}
                </div>
                <div className="font-bold" style={{ color: '#2F5D50' }}>
                  Has Voting Power: {hasVotingPower ? 'Yes ✅' : 'No ❌'}
                </div>
                <div>
                  Can Create Proposal: {canCreateProposal ? 'Yes' : 'No'}
                </div>
                <div>
                  Can Submit Proposal: {canSubmitProposal ? 'Yes' : 'No'}
                </div>
                <div>Is Delegating: {isDelegating ? 'Yes' : 'No'}</div>
                <div>Delegation Tx: {delegationTxHash || 'N/A'}</div>
                <div>
                  Delegation Pending: {isDelegationPending ? 'Yes' : 'No'}
                </div>
                <div>Validation Error: {validationError || 'None'}</div>
                <div>
                  Proposal Args Length: targets={proposalArgs[0].length},
                  values={proposalArgs[1].length}, calldatas=
                  {proposalArgs[2].length}
                </div>
                <div>
                  Proposal Values: [
                  {proposalArgs[1].map((v) => v.toString()).join(', ')}]
                </div>
                <div>
                  Proposal Value Types: [
                  {proposalArgs[1].map((v) => typeof v).join(', ')}]
                </div>
                {balanceError && (
                  <div style={{ color: '#8B3A3A' }}>
                    Balance Error: {balanceError.message}
                  </div>
                )}
                {votingPowerError && (
                  <div style={{ color: '#8B3A3A' }}>
                    Voting Power Error: {votingPowerError.message}
                  </div>
                )}
                {delegateError && (
                  <div style={{ color: '#8B3A3A' }}>
                    Delegate Error: {delegateError.message}
                  </div>
                )}
              </div>
            </details>


            <div className="space-y-6">

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  Link Forum Discussion
                </label>
                <ProposalThreadSelector onThreadSelect={handleThreadSelect} />
                {!formData.forumThreadId && (
                  <p className="text-xs mt-1" style={{ color: '#8B3A3A' }}>
                    Forum thread is required.
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="title"
                  className="block text-sm font-semibold text-gray-700 mb-2"
                >
                  Proposal Title *
                </label>
                <input
                  id="title"
                  type="text"
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:border-transparent transition-colors"
                  style={
                    {
                      '--tw-ring-color': '#2F5D50',
                    } as React.CSSProperties
                  }
                  onFocus={(e) => {
                    e.currentTarget.style.boxShadow = '0 0 0 2px #2F5D50';
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.boxShadow = '';
                  }}
                  value={formData.title}
                  onChange={(e) => handleFormChange('title', e.target.value)}
                  placeholder="Enter a clear, descriptive title for your proposal"
                  disabled={isDelegating}
                  maxLength={200}
                />
                <div className="flex justify-between mt-1">
                  <p className="text-xs text-gray-500">
                    Make it clear and specific - this will be the main
                    identifier for your proposal
                  </p>
                  <span className="text-xs text-gray-400">
                    {formData.title.length}/200
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="body"
                  className="block text-sm font-semibold text-gray-700 mb-2"
                >
                  Proposal Description *
                </label>
                <UserTagging
                  value={formData.body}
                  onChange={(value) => handleFormChange('body', value)}
                  placeholder="Provide a detailed description of your proposal... Use @ to mention someone"
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:border-transparent transition-colors resize-none"
                  style={
                    {
                      '--tw-ring-color': '#2F5D50',
                    } as React.CSSProperties
                  }
                  multiLine={true}
                  contextType="governance"
                  contextId="new-proposal"
                  contextUrl="/governance"
                />
                <div className="flex justify-between mt-1">
                  <p className="text-xs text-gray-500">
                    Supports Markdown formatting. One paragraph summarizing the
                    proposal purpose and the impact.
                  </p>
                  <span className="text-xs text-gray-400">
                    {formData.body.length}/10,000
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="token"
                  className="block text-sm font-semibold text-gray-700 mb-2"
                >
                  Accessible To (Pod/Token) *
                </label>
                <select
                  id="token"
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:border-transparent transition-colors"
                  style={
                    {
                      '--tw-ring-color': '#2F5D50',
                    } as React.CSSProperties
                  }
                  onFocus={(e) => {
                    e.currentTarget.style.boxShadow = '0 0 0 2px #2F5D50';
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.boxShadow = '';
                  }}
                  value={formData.selectedToken}
                  onChange={(e) =>
                    handleFormChange('selectedToken', e.target.value)
                  }
                  required={true}
                >
                  <option value="">Select a token</option>
                  {userTokens.map((token) => (
                    <option key={token.id} value={token.id}>
                      {token.label}
                    </option>
                  ))}
                </select>
                {!formData.selectedToken && (
                  <p className="text-xs mt-1" style={{ color: '#8B3A3A' }}>
                    Token selection is required.
                  </p>
                )}
              </div>

              {/* Governance Tier — only visible for pod-level proposals */}
              {formData.selectedToken && formData.selectedToken !== 'dao-wide' && (
                <div>
                  <label
                    htmlFor="governanceTier"
                    className="block text-sm font-semibold text-gray-700 mb-2"
                  >
                    Proposal Type *
                  </label>
                  <select
                    id="governanceTier"
                    className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:border-transparent transition-colors"
                    style={{ '--tw-ring-color': '#2F5D50' } as React.CSSProperties}
                    onFocus={(e) => { e.currentTarget.style.boxShadow = '0 0 0 2px #2F5D50'; }}
                    onBlur={(e) => { e.currentTarget.style.boxShadow = ''; }}
                    value={formData.governanceTier}
                    onChange={(e) => handleFormChange('governanceTier', e.target.value as GovernanceTier)}
                  >
                    <option value="POD_OPERATIONAL">Off-chain: Internal pod decision (no treasury impact)</option>
                    <option value="POD_TREASURY_BINDING">On-chain: Funds Exchanged</option>
                  </select>
                  <p className="text-xs mt-1 text-gray-500">
                    Off-chain proposals are stored in the database and voted on by pod members only. On-chain proposals are recorded on Base after passing.
                  </p>
                </div>
              )}

              {/* Per-proposal stricter approval override (pod-level only) */}
              {formData.selectedToken &&
                formData.selectedToken !== 'dao-wide' &&
                formData.governanceTier !== 'DAO_CONSTITUTIONAL' &&
                podGovConfig && (() => {
                  const tierDefaults =
                    formData.governanceTier === 'POD_TREASURY_BINDING'
                      ? podGovConfig.treasury
                      : podGovConfig.operational;
                  const defaultPct = (tierDefaults.approval_bps / 100).toFixed(
                    tierDefaults.approval_bps % 100 === 0 ? 0 : 2,
                  );
                  const overridePresets: ThresholdPreset[] = [
                    { key: 'o-70', label: '70%', bps: 7000, description: 'High consensus' },
                    { key: 'o-80', label: '80%', bps: 8000, description: 'Supermajority' },
                    { key: 'o-90', label: '90%', bps: 9000, description: 'Near-unanimous' },
                  ].filter((p) => p.bps > tierDefaults.approval_bps);
                  return (
                    <div className="mt-4 p-4 rounded-lg border border-[#E8E4DC] bg-[#F5F4ED]">
                      <button
                        type="button"
                        onClick={() => setShowOverridePicker((v) => !v)}
                        className="text-sm font-medium text-[#1F453A] hover:underline"
                      >
                        {showOverridePicker ? '−' : '+'} Require a stricter approval threshold for this proposal?
                      </button>
                      <p className="text-xs text-gray-600 mt-1">
                        Pod default is {defaultPct}%. You can opt UP to a stricter bar for this proposal only; you cannot go below the default.
                      </p>
                      {showOverridePicker && overridePresets.length > 0 && (
                        <div className="mt-3">
                          <ThresholdPicker
                            label="Stricter approval (this proposal only)"
                            value={
                              formData.approvalOverrideBps ?? tierDefaults.approval_bps
                            }
                            onChange={(bps) =>
                              handleFormChange('approvalOverrideBps', bps)
                            }
                            presets={overridePresets}
                            min={Math.max(tierDefaults.approval_bps, 5001)}
                            max={10000}
                            step={100}
                            customChipDescription={`Any value ${defaultPct}%+`}
                          />
                          {formData.approvalOverrideBps != null && (
                            <button
                              type="button"
                              className="mt-2 text-xs text-[#2F5D50] hover:underline"
                              onClick={() => handleFormChange('approvalOverrideBps', null as any)}
                            >
                              Clear override (use pod default)
                            </button>
                          )}
                        </div>
                      )}
                      {showOverridePicker && overridePresets.length === 0 && (
                        <p className="text-xs text-gray-600 mt-2">
                          Pod default is already at the maximum ({defaultPct}%) — no stricter option available.
                        </p>
                      )}
                    </div>
                  );
                })()}

              {formData.selectedToken && <PastOutcomes scope={formData.selectedToken} />}
              <ExpectedOutcomeFields
                value={outcomeDraft}
                onChange={(next) => {
                  setOutcomeDraft(next);
                  setHasInteracted(true);
                }}
                allowPrivate={!!formData.selectedToken && formData.selectedToken !== 'dao-wide'}
                error={outcomeError}
              />
            </div>


            <div className="mt-8 pt-6 border-t border-gray-200">

              {!canSubmitProposal && hasInteracted && (
                <div
                  className="mb-6 p-4 rounded-lg"
                  style={{
                    backgroundColor: '#FAF4EC',
                    borderWidth: '1px',
                    borderStyle: 'solid',
                    borderColor: '#E8D7B8',
                  }}
                >
                  <h4 className="font-medium mb-2" style={{ color: '#8F6B2F' }}>
                    Cannot Submit Proposal:
                  </h4>
                  <ul
                    className="text-sm space-y-1"
                    style={{ color: '#C6933F' }}
                  >
                    {!hasGovernancePermission && (
                      <li>
                        •{' '}
                        <span className="font-semibold">
                          No governance participation permission
                        </span>
                        <br />
                        <span className="text-xs ml-4">
                          You need the "governanceParticipation" permission in
                          your pod role to create proposals
                        </span>
                      </li>
                    )}
                    {hasGovernancePermission && !hasVotingPower && (
                      <li>
                        •{' '}
                        <span className="font-semibold">
                          Insufficient voting power
                        </span>
                        <br />
                        <span className="text-xs ml-4">
                          You need more Advocate NFTs or voting tokens to meet
                          the proposal threshold
                        </span>
                      </li>
                    )}
                    {needsDelegation && (
                      <li>• Need to delegate voting power first</li>
                    )}
                    {!formData.title.trim() && <li>• Title is required</li>}
                    {!formData.body.trim() && (
                      <li>• Description is required</li>
                    )}
                    {!formData.forumThreadId && (
                      <li>• Forum thread is required</li>
                    )}
                    {!formData.selectedToken && (
                      <li>• Token selection is required</li>
                    )}
                    {isDelegating && <li>• Delegation in progress</li>}
                    {outcomeError && <li>• {outcomeError}</li>}
                    {validationError && (
                      <li>• Validation error: {validationError}</li>
                    )}
                    {(!proposalArgs || proposalArgs[0].length === 0) && (
                      <li>• Invalid proposal arguments</li>
                    )}
                  </ul>
                </div>
              )}

              {isConnected && canCreateProposal ? (
                <>
                  <button
                    onClick={handleCDPProposalCreation}
                    disabled={!canSubmitProposal || submissionStatus !== ''}
                    className="w-full font-semibold py-4 px-8 rounded-lg transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
                    style={{
                      backgroundColor: '#2F5D50',
                      color: '#FFFFFF',
                    }}
                    onMouseEnter={(e) => {
                      if (!e.currentTarget.disabled) {
                        e.currentTarget.style.backgroundColor = '#1F453A';
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!e.currentTarget.disabled) {
                        e.currentTarget.style.backgroundColor = '#2F5D50';
                      }
                    }}
                  >
                    {isDelegating ? 'Delegating...' : 'Submit Proposal'}
                  </button>

                  {/* Submission Status Display */}
                  {submissionStatus && (
                    <div className="mt-4 p-3 rounded-lg bg-[#E8F1EE] border border-[#B8D9CA]">
                      <p className="text-sm text-[#1F453A] text-center font-medium">
                        {submissionStatus}
                      </p>
                    </div>
                  )}
                </>
              ) : (
                <div className="text-center">
                  <button
                    disabled={true}
                    className="w-full bg-gray-300 text-gray-500 font-semibold py-4 px-8 rounded-lg cursor-not-allowed"
                  >
                    {isConnected
                      ? 'Requirements Not Met'
                      : 'Connect Wallet to Submit'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default CreateProposalForm;
