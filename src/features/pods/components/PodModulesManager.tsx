// Pod Modules Manager - Enable/disable features for your pod
'use client';

import { useState, useEffect } from 'react';
import { supabase } from '@/utils/supabaseClient'; // still needed for realtime subscription
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import { EnhancedToggle } from '@/components/ui/enhanced-toggle';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { useDatabaseFirstPermissions } from '@/hooks/useDatabaseFirstPermissions';
import {
  MessageCircle,
  Users,
  DollarSign,
  Calendar,
  Trophy,
  ShoppingBag,
  Settings,
  Info,
  BookOpen,
  GitBranch,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Bot,
  Vote,
  KeyRound,
  Wallet,
  Palette,
  MapPin,
} from 'lucide-react';
import PodChatManager from './PodChatManager';
import PodForumManager from './PodForumManager';
import PodKnowledgeManager from './PodKnowledgeManager';
import { GovernanceSettingsCard } from './GovernanceSettingsCard';
import { DAOGovernanceSettingsCard } from '@/features/governance/components/DAOGovernanceSettingsCard';
import { CommunityTokensAdminCard } from '@/features/pods/components/CommunityTokensAdminCard';
import { SelfAdminCard } from '@/features/pods/components/SelfAdminCard';
import { PasswordVaultPanel } from '@/features/passwords/components/PasswordVaultPanel';
import PodFaceEditor from './PodFaceEditor';

interface PodModulesManagerProps {
  podId: string;
  podName: string;
  isManager: boolean;
  /** When true, this is the Executive Pod's manage panel. Surfaces
   *  DAO-wide governance settings inside the Governance module config. */
  isExecPod?: boolean;
  managementHatId?: string;
  membershipHatId?: string;
  /** Called when a module that creates a dedicated tab is toggled */
  onModuleToggle?: (moduleKey: string, enabled: boolean) => void;
}

interface PodModules {
  chat_enabled: boolean;
  forum_enabled: boolean;
  treasury_enabled: boolean;
  events_enabled: boolean;
  bounties_enabled: boolean;
  marketplace_enabled: boolean;
  knowledge_base_enabled: boolean;
  sub_pods_enabled: boolean;
  surveys_enabled: boolean;
  community_agent_enabled: boolean;
  governance_enabled: boolean;
  passwords_enabled: boolean;
  external_wallet_linking_enabled: boolean;
  custom_appearance_enabled: boolean;
  places_enabled: boolean;
  places_config?: any;
  chat_config?: any;
  forum_config?: any;
  treasury_config?: any;
  events_config?: any;
  bounties_config?: any;
  marketplace_config?: any;
  knowledge_base_config?: any;
  sub_pods_config?: any;
  surveys_config?: any;
  community_agent_config?: any;
  passwords_config?: any;
}

interface ModuleInfo {
  key: string;
  label: string;
  description: string;
  icon: any;
  color: string;
  bgColor: string;
  configComponent: string | null;
  /** When true, enabling this module creates a dedicated tab in the pod management menu */
  createsTab?: boolean;
  /** When true, only the Executive Pod may toggle this (pod leaders see it read-only) */
  execOnly?: boolean;
}

const CORE_MODULES: ModuleInfo[] = [
  {
    key: 'chat_enabled',
    label: 'Chat Channels',
    description: 'Enable real-time chat for your pod members',
    icon: MessageCircle,
    color: '#2F5D50',
    bgColor: '#E8F1EE',
    configComponent: 'chat',
  },
  {
    key: 'forum_enabled',
    label: 'Discussion Forum',
    description: 'Create threaded discussions and announcements',
    icon: Users,
    color: '#6A5F7A',
    bgColor: '#EDEAF0',
    configComponent: 'forum',
  },
  {
    key: 'treasury_enabled',
    label: 'Treasury',
    description: 'Manage pod funds and financial operations',
    icon: DollarSign,
    color: '#3F7A5A',
    bgColor: '#D1E6DC',
    configComponent: null,
  },
  {
    key: 'governance_enabled',
    label: 'Governance',
    description: 'Pod-level proposals and voting. Configure quorum, approval threshold, voting period, and voter base per tier.',
    icon: Vote,
    color: '#2F5D50',
    bgColor: '#E8F1EE',
    configComponent: 'governance',
  },
  {
    key: 'events_enabled',
    label: 'Events',
    description: 'Organize and manage pod events',
    icon: Calendar,
    color: '#C6933F',
    bgColor: '#FAF4EC',
    configComponent: null,
  },
  {
    key: 'bounties_enabled',
    label: 'Bounties',
    description: 'Create and manage bounties for tasks',
    icon: Trophy,
    color: '#C6933F',
    bgColor: '#FAF4EC',
    configComponent: null,
  },
  {
    key: 'marketplace_enabled',
    label: 'Marketplace',
    description: 'Create and sell products in the pod marketplace',
    icon: ShoppingBag,
    color: '#6A5F7A',
    bgColor: '#EDEAF0',
    configComponent: null,
  },
  {
    key: 'knowledge_base_enabled',
    label: 'Knowledge Base',
    description: 'Create a library of instructional videos and documents',
    icon: BookOpen,
    color: '#2F5D50',
    bgColor: '#E8F1EE',
    configComponent: 'knowledge',
  },
  {
    key: 'sub_pods_enabled',
    label: 'Sub-Pods',
    description: 'Allow pod leaders to create and approve sub-pods within this pod',
    icon: GitBranch,
    color: '#3F7A5A',
    bgColor: '#D1E6DC',
    configComponent: null,
  },
];

const ADDON_MODULES: ModuleInfo[] = [
  {
    key: 'surveys_enabled',
    label: 'Surveys',
    description: 'Create and distribute surveys to your pod members and sub-pods',
    icon: ClipboardCheck,
    color: '#6A5F7A',
    bgColor: '#EDEAF0',
    configComponent: null,
    createsTab: true,
  },
  {
    key: 'passwords_enabled',
    label: 'Password Vault',
    description:
      'End-to-end encrypted credential storage for the pod. Only members with passwordsAccess can decrypt — server never sees plaintext.',
    icon: KeyRound,
    color: '#1F453A',
    bgColor: '#E8F1EE',
    configComponent: 'passwords',
    createsTab: false,
  },
  {
    key: 'external_wallet_linking_enabled',
    label: 'External Wallet Linking',
    description:
      "Count members' verified external wallets (e.g. MetaMask) toward this pod's eligibility and voting. Members link and prove ownership by signing; balances are read-only. Enabled by the Executive Pod.",
    icon: Wallet,
    color: '#8F6B2F',
    bgColor: '#FAF4EC',
    configComponent: null,
    createsTab: false,
    execOnly: true,
  },
  {
    key: 'custom_appearance_enabled',
    label: 'Custom Appearance',
    description:
      "Design a custom look (\"face\") for the app — colors and main-screen icons — that your members can choose to wear. Editing is granted via the appearanceManage role permission.",
    icon: Palette,
    color: '#6A5F7A',
    bgColor: '#EDEAF0',
    configComponent: 'appearance',
    createsTab: false,
  },
  {
    key: 'places_enabled',
    label: 'Places',
    description:
      "A shared, members-only map of your community's places — land and assets, partner organisations, gathering sites, resources and proposed ideas — each with details and links to journal entries, events and people. Managing pins is granted via the placesManage role permission; every member can view.",
    icon: MapPin,
    color: '#3F7A5A',
    bgColor: '#D1E6DC',
    configComponent: null,
    createsTab: false,
  },
];

const PAID_MODULES: ModuleInfo[] = [
  {
    key: 'community_agent_enabled',
    label: 'Community AI Agent',
    description: 'AI-powered agent that posts daily discussions, replies to mentions, and generates events',
    icon: Bot,
    color: '#7A6E8F',
    bgColor: '#EDEAF0',
    configComponent: null,
    createsTab: true,
  },
];

export default function PodModulesManager({
  podId,
  podName,
  isManager,
  isExecPod = false,
  managementHatId,
  membershipHatId,
  onModuleToggle,
}: PodModulesManagerProps) {
  // Exec-only module toggles (e.g. external wallet linking) gate on whether the
  // CURRENT USER is an Executive Pod Leader, not on which pod's page this is.
  // So an exec can enable such a module on ANY pod they're managing.
  const { isExecutiveLeader } = useDatabaseFirstPermissions();
  const [modules, setModules] = useState<PodModules>({
    chat_enabled: false,
    forum_enabled: false,
    treasury_enabled: true,
    events_enabled: false,
    bounties_enabled: false,
    marketplace_enabled: false,
    knowledge_base_enabled: false,
    sub_pods_enabled: false,
    surveys_enabled: false,
    community_agent_enabled: false,
    governance_enabled: true,
    passwords_enabled: false,
    external_wallet_linking_enabled: false,
    custom_appearance_enabled: false,
    places_enabled: false,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [expandedModule, setExpandedModule] = useState<string | null>(null);
  const [coreExpanded, setCoreExpanded] = useState(false);
  const [addonsExpanded, setAddonsExpanded] = useState(false);
  const [paidExpanded, setPaidExpanded] = useState(false);
  const [agentVotePending, setAgentVotePending] = useState(false);

  // Load pod modules configuration
  useEffect(() => {
    loadModules();
  }, [podId]);

  const loadModules = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) return;

      const res = await fetch(`/api/pods/${podId}/modules`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      const data = json.modules;

      if (data) {
        setModules({
          chat_enabled: data.chat_enabled ?? false,
          forum_enabled: data.forum_enabled ?? false,
          treasury_enabled: data.treasury_enabled ?? true,
          events_enabled: data.events_enabled ?? false,
          bounties_enabled: data.bounties_enabled ?? false,
          marketplace_enabled: data.marketplace_enabled ?? false,
          knowledge_base_enabled: data.knowledge_base_enabled ?? false,
          sub_pods_enabled: data.sub_pods_enabled ?? false,
          surveys_enabled: data.surveys_enabled ?? false,
          community_agent_enabled: data.community_agent_enabled ?? false,
          governance_enabled: data.governance_enabled ?? true,
          passwords_enabled: data.passwords_enabled ?? false,
          external_wallet_linking_enabled:
            data.external_wallet_linking_enabled ?? false,
          custom_appearance_enabled: data.custom_appearance_enabled ?? false,
          places_enabled: data.places_enabled ?? false,
          places_config: data.places_config,
          chat_config: data.chat_config,
          forum_config: data.forum_config,
          treasury_config: data.treasury_config,
          events_config: data.events_config,
          bounties_config: data.bounties_config,
          marketplace_config: data.marketplace_config,
          knowledge_base_config: data.knowledge_base_config,
          sub_pods_config: data.sub_pods_config,
          surveys_config: data.surveys_config,
          community_agent_config: data.community_agent_config,
          passwords_config: data.passwords_config,
        });
      }
    } catch (error) {
      console.error('PodModulesManager: Error loading pod modules:', error);
    } finally {
      setLoading(false);
    }
  };

  const toggleModule = async (moduleKey: string, enabled: boolean) => {
    if (!isManager) return;

    console.log('PodModulesManager: Toggling module', {
      moduleKey,
      enabled,
      podId,
    });
    setSaving(true);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) throw new Error('Not authenticated');

      const res = await fetch(`/api/pods/${podId}/modules`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ [moduleKey]: enabled }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update module');

      // Pods with governance put first-time agent admission to a 7-day
      // community vote instead of enabling the module. Leave the toggle
      // off and show the pending vote rather than pretending it's on.
      if (moduleKey === 'community_agent_enabled' && json.pendingAdmissionProposal) {
        setAgentVotePending(true);
        setModules((prev) => ({ ...prev, community_agent_enabled: false }));
        return;
      }

      console.log('PodModulesManager: Database updated successfully:', json.modules);

      // Update local state immediately
      setModules((prev) => ({
        ...prev,
        [moduleKey]: enabled,
      }));

      // If enabling configurable modules, expand to show configuration
      if (moduleKey === 'chat_enabled' && enabled) {
        setExpandedModule('chat');
      } else if (moduleKey === 'forum_enabled' && enabled) {
        setExpandedModule('forum');
      } else if (moduleKey === 'knowledge_base_enabled' && enabled) {
        setExpandedModule('knowledge');
      } else if (moduleKey === 'governance_enabled' && enabled) {
        setExpandedModule('governance');
      } else if (moduleKey === 'custom_appearance_enabled' && enabled) {
        setExpandedModule('appearance');
      }

      // Notify parent when a tab-creating module is toggled
      if (onModuleToggle) {
        onModuleToggle(moduleKey, enabled);
      }

      console.log('PodModulesManager: Module toggle completed successfully');
    } catch (error) {
      console.error('PodModulesManager: Error updating module:', error);
      // Revert the UI state on error
      setModules((prev) => ({
        ...prev,
        [moduleKey]: !enabled,
      }));
    } finally {
      setSaving(false);
    }
  };

  const renderModuleCard = (module: ModuleInfo) => {
    const Icon = module.icon;
    const isEnabled = modules[module.key as keyof PodModules] as boolean;
    const isExpanded = expandedModule === module.configComponent;

    return (
      <div key={module.key} className="space-y-3">
        <Card
          className="p-4"
          style={{
            backgroundColor: isEnabled ? module.bgColor : '#f9fafb',
          }}
        >
          <div className="flex items-start justify-between">
            <div className="flex gap-3">
              <div
                className="mt-1"
                style={{ color: isEnabled ? module.color : '#9ca3af' }}
              >
                <Icon className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <Label
                  htmlFor={module.key}
                  className="text-base font-medium cursor-pointer"
                >
                  {module.label}
                  {module.execOnly && (
                    <Badge
                      variant="secondary"
                      className="ml-2 align-middle text-[10px]"
                    >
                      Exec only
                    </Badge>
                  )}
                  {module.key === 'community_agent_enabled' &&
                    agentVotePending &&
                    !isEnabled && (
                      <Badge
                        variant="outline"
                        className="ml-2 align-middle text-[10px]"
                      >
                        Vote pending
                      </Badge>
                    )}
                </Label>
                <p className="text-sm text-muted-foreground">
                  {module.description}
                </p>
              </div>
            </div>
            <EnhancedToggle
              id={module.key}
              checked={isEnabled}
              onCheckedChange={(checked) =>
                toggleModule(module.key, checked)
              }
              disabled={
                !isManager ||
                saving ||
                (module.execOnly && !isExecutiveLeader)
              }
              size="md"
              variant="button"
            />
          </div>

          {/* Show configuration button for enabled modules with config */}
          {isEnabled && module.configComponent && (
            <div className="mt-3 pt-3 border-t">
              <button
                onClick={() =>
                  setExpandedModule(
                    isExpanded ? null : module.configComponent,
                  )
                }
                className="text-sm text-primary hover:underline"
              >
                {isExpanded ? 'Hide' : 'Configure'} {module.label}
              </button>
            </div>
          )}

          {/* Agent admission vote in progress (governance pods) */}
          {module.key === 'community_agent_enabled' &&
            agentVotePending &&
            !isEnabled && (
              <div className="mt-3 pt-3 border-t">
                <p className="text-xs" style={{ color: '#5F5A54' }}>
                  Admitting an AI agent is before the community for a
                  7-day vote. The agent turns on automatically if the vote
                  passes.{' '}
                  <a
                    href="/governance"
                    className="underline font-medium"
                    style={{ color: '#1F453A' }}
                  >
                    View proposals
                  </a>
                </p>
              </div>
            )}

          {/* Hint for modules that create their own tab */}
          {isEnabled && module.createsTab && (
            <div className="mt-3 pt-3 border-t">
              <p className="text-xs" style={{ color: '#5F5A54' }}>
                A <strong>{module.label}</strong> tab has been added to your pod menu above.
              </p>
            </div>
          )}
        </Card>

        {/* Expanded configuration panel */}
        {isExpanded &&
          module.configComponent === 'chat' &&
          modules.chat_enabled && (
            <Card className="mt-4 p-4 bg-gray-50">
              <PodChatManager
                podId={podId}
                podName={podName}
                managementHatId={managementHatId || ''}
                membershipHatId={membershipHatId}
                isManager={isManager}
              />
            </Card>
          )}

        {/* Forum configuration panel */}
        {isExpanded &&
          module.configComponent === 'forum' &&
          modules.forum_enabled && (
            <Card className="mt-4 p-4 bg-gray-50">
              <PodForumManager
                podId={podId}
                podName={podName}
                managementHatId={managementHatId || ''}
                membershipHatId={membershipHatId}
                isManager={isManager}
              />
            </Card>
          )}

        {/* Knowledge Base configuration panel */}
        {isExpanded &&
          module.configComponent === 'knowledge' &&
          modules.knowledge_base_enabled && (
            <div className="mt-4">
              <PodKnowledgeManager
                podId={podId}
                podName={podName}
                managementHatId={managementHatId || ''}
                membershipHatId={membershipHatId}
                isManager={isManager}
              />
            </div>
          )}

        {/* Governance configuration panel */}
        {isExpanded &&
          module.configComponent === 'governance' &&
          modules.governance_enabled && (
            <div className="mt-4 space-y-4">
              <GovernanceSettingsCard podId={podId} />
              {/* DAO-wide settings only render on the Executive Pod's
                  manage page, and only for managers there. The on-chain
                  Governor's onlyGovernance modifier is the actual gate;
                  this UI check just prevents non-exec pods from seeing
                  controls that would never take effect for them. */}
              {isExecPod && isManager && (
                <>
                  <DAOGovernanceSettingsCard canPropose={isManager} />
                  <CommunityTokensAdminCard />
                  <SelfAdminCard />
                </>
              )}
            </div>
          )}

        {/* Password Vault — full UI lives in the Passwords tab. The
            module config shows a summary + link so leaders still have
            a clear entry point from the Modules surface. */}
        {isExpanded &&
          module.configComponent === 'passwords' &&
          modules.passwords_enabled && (
            <Card className="mt-4 p-4">
              <p className="text-sm" style={{ color: '#1F1F1F' }}>
                Password Vault is enabled. Open the{' '}
                <a
                  href={`/pods/${podId}/manage?tab=passwords`}
                  className="underline font-medium"
                  style={{ color: '#1F453A' }}
                >
                  Passwords tab
                </a>{' '}
                to add credentials, manage audience, or grant access to
                new members.
              </p>
            </Card>
          )}

        {/* Custom Appearance (Pod Faces) editor */}
        {isExpanded &&
          module.configComponent === 'appearance' &&
          modules.custom_appearance_enabled && (
            <Card className="mt-4 p-4">
              <PodFaceEditor
                podId={podId}
                podName={podName}
                isManager={isManager}
              />
            </Card>
          )}

      </div>
    );
  };

  if (loading) {
    return (
      <Card className="w-full">
        <CardContent className="p-6">
          <div className="flex items-center justify-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Card className="w-full">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Settings className="h-5 w-5" />
                Pod Modules
              </CardTitle>
              <CardDescription>
                Enable or disable features for {podName}
              </CardDescription>
            </div>
            {!isManager && <Badge variant="secondary">View Only</Badge>}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Core Modules Section */}
          <div>
            <button
              onClick={() => setCoreExpanded(!coreExpanded)}
              className="flex items-center justify-between w-full py-2 px-1 text-left rounded-md hover:bg-gray-50 transition-colors"
            >
              <span
                className="text-xs font-semibold uppercase tracking-wider"
                style={{ color: '#5F5A54' }}
              >
                Core
              </span>
              {coreExpanded ? (
                <ChevronUp className="h-4 w-4" style={{ color: '#5F5A54' }} />
              ) : (
                <ChevronDown className="h-4 w-4" style={{ color: '#5F5A54' }} />
              )}
            </button>
            {coreExpanded && (
              <div className="space-y-3 mt-2">
                {CORE_MODULES.map(renderModuleCard)}
              </div>
            )}
          </div>

          {/* Divider */}
          <div className="border-t" style={{ borderColor: '#E8E4DC' }} />

          {/* Add-Ons Section */}
          <div>
            <button
              onClick={() => setAddonsExpanded(!addonsExpanded)}
              className="flex items-center justify-between w-full py-2 px-1 text-left rounded-md hover:bg-gray-50 transition-colors"
            >
              <span
                className="text-xs font-semibold uppercase tracking-wider"
                style={{ color: '#5F5A54' }}
              >
                Add-Ons
              </span>
              {addonsExpanded ? (
                <ChevronUp className="h-4 w-4" style={{ color: '#5F5A54' }} />
              ) : (
                <ChevronDown className="h-4 w-4" style={{ color: '#5F5A54' }} />
              )}
            </button>
            {addonsExpanded && (
              <div className="space-y-3 mt-2">
                {ADDON_MODULES.map(renderModuleCard)}
              </div>
            )}
          </div>

          {/* Divider */}
          <div className="border-t" style={{ borderColor: '#E8E4DC' }} />

          {/* Paid Section */}
          <div>
            <button
              onClick={() => setPaidExpanded(!paidExpanded)}
              className="flex items-center justify-between w-full py-2 px-1 text-left rounded-md hover:bg-gray-50 transition-colors"
            >
              <span
                className="text-xs font-semibold uppercase tracking-wider"
                style={{ color: '#5F5A54' }}
              >
                Paid
              </span>
              {paidExpanded ? (
                <ChevronUp className="h-4 w-4" style={{ color: '#5F5A54' }} />
              ) : (
                <ChevronDown className="h-4 w-4" style={{ color: '#5F5A54' }} />
              )}
            </button>
            {paidExpanded && (
              <div className="space-y-3 mt-2">
                {PAID_MODULES.map(renderModuleCard)}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Info card about modules */}
      <Card style={{ backgroundColor: '#E8F1EE', borderColor: '#B8D9CA' }}>
        <CardContent className="p-4">
          <div className="flex gap-2">
            <Info
              className="h-5 w-5 mt-0.5 flex-shrink-0"
              style={{ color: '#2F5D50' }}
            />
            <div className="text-sm space-y-2">
              <p className="font-medium" style={{ color: '#1F453A' }}>
                About Pod Modules
              </p>
              <ul className="space-y-1" style={{ color: '#2F5D50' }}>
                <li>• Modules can be enabled or disabled at any time</li>
                <li>• Only pod managers can change module settings</li>
                <li>• Disabling a module doesn't delete its data</li>
                <li>• Some modules may require additional configuration</li>
              </ul>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
