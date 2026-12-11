// src/lib/surveyAudience.ts
// One definition of "can this wallet answer this survey right now", shared by
// the respond route (which enforces it) and the survey list (which uses it to
// only offer surveys the viewer can actually answer).

import { supabaseAdmin } from '@/utils/supabaseAdminClient';
import { isPodLeader } from '@/lib/serverPodAuth';

/** Is the survey active and inside its optional start/end window? */
export function isSurveyOpen(
  survey: { status?: string | null; starts_at?: string | null; ends_at?: string | null },
  now: Date = new Date(),
): boolean {
  if (survey.status !== 'active') return false;
  if (survey.starts_at && new Date(survey.starts_at) > now) return false;
  if (survey.ends_at && new Date(survey.ends_at) < now) return false;
  return true;
}

/** Is the Surveys module switched on for the pod that owns the survey? */
export async function isSurveysModuleEnabled(podId: string): Promise<boolean> {
  const { data } = await supabaseAdmin
    .from('pod_modules')
    .select('surveys_enabled')
    .eq('pod_id', podId)
    .maybeSingle();
  return !!data?.surveys_enabled;
}

/**
 * Is the wallet a member of the pod for audience purposes? Active members
 * count, and so do pod leaders — leaders are often listed only in
 * pods.pod_leads (or wear the management hat) with no pod_members row.
 */
async function isAudiencePodMember(podId: string, wallet: string): Promise<boolean> {
  const w = wallet.toLowerCase();

  const { data: member } = await supabaseAdmin
    .from('active_pod_members')
    .select('id')
    .eq('pod_id', podId)
    .eq('wallet', w)
    .limit(1)
    .maybeSingle();
  if (member) return true;

  const { data: pod } = await supabaseAdmin
    .from('pods')
    .select('pod_leads')
    .eq('id', podId)
    .maybeSingle();
  if (
    Array.isArray(pod?.pod_leads) &&
    pod.pod_leads.some((lead: string | null) => lead?.toLowerCase() === w)
  ) {
    return true;
  }

  return isPodLeader(podId, w);
}

/**
 * Is the wallet in the survey's audience? Pass a shared `cache` when checking
 * many surveys in one request so each pod is only looked up once.
 */
export async function isInSurveyAudience(
  wallet: string,
  audience: Array<{ type?: string; pod_id?: string }> | null | undefined,
  cache: Map<string, Promise<boolean>> = new Map(),
): Promise<boolean> {
  for (const target of audience || []) {
    if (target.type === 'all_users') return true;

    if (target.type === 'pod' && target.pod_id) {
      let check = cache.get(target.pod_id);
      if (!check) {
        check = isAudiencePodMember(target.pod_id, wallet);
        cache.set(target.pod_id, check);
      }
      if (await check) return true;
    }
  }
  return false;
}
