import { type NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabaseAdminClient';
import { requirePodPermissionOrLeader } from '@/lib/apiPodGuard';
import { isInSurveyAudience, isSurveyOpen, isSurveysModuleEnabled } from '@/lib/surveyAudience';
import jwt from 'jsonwebtoken';
import { verifySessionTokenOrThrow } from '@/lib/verifySessionToken';

export const runtime = 'nodejs';

async function getWalletFromToken(token: string): Promise<string | null> {
  try {
    const payload = (await verifySessionTokenOrThrow(token)) as any;
    return payload.wallet_address || payload.user_metadata?.wallet_address || null;
  } catch {
    return null;
  }
}


function podIdFromRequest(req: NextRequest): string {
  const match = req.nextUrl.pathname.match(/\/api\/pods\/([^/]+)\/surveys/);
  return match?.[1] ?? '';
}

/**
 * Surveys the caller can answer right now from this pod's page: this pod's
 * surveys plus any from the parent pod that target this pod, filtered to
 * active + inside dates + Surveys module on + caller in audience + not yet
 * answered. Same rules the respond route enforces.
 */
async function listRespondableSurveys(podId: string, wallet: string): Promise<any[]> {
  const w = wallet.toLowerCase();

  const { data: pod } = await supabaseAdmin
    .from('pods')
    .select('parent_pod_id')
    .eq('id', podId)
    .maybeSingle();

  const { data: own } = await supabaseAdmin
    .from('surveys')
    .select('*')
    .eq('pod_id', podId)
    .eq('status', 'active')
    .order('created_at', { ascending: false });

  let candidates: any[] = own || [];

  if (pod?.parent_pod_id) {
    const { data: parentSurveys } = await supabaseAdmin
      .from('surveys')
      .select('*')
      .eq('pod_id', pod.parent_pod_id)
      .eq('status', 'active')
      .order('created_at', { ascending: false });
    candidates = candidates.concat(
      (parentSurveys || []).filter((s: any) =>
        (s.audience || []).some((t: any) => t?.type === 'pod' && t.pod_id === podId),
      ),
    );
  }

  const now = new Date();
  candidates = candidates.filter((s) => isSurveyOpen(s, now));
  if (candidates.length === 0) return [];

  // Module must be on for the pod that owns each survey
  const owningPods = Array.from(new Set(candidates.map((s) => s.pod_id as string)));
  const enabled = new Set<string>();
  await Promise.all(
    owningPods.map(async (id) => {
      if (await isSurveysModuleEnabled(id)) enabled.add(id);
    }),
  );
  candidates = candidates.filter((s) => enabled.has(s.pod_id));
  if (candidates.length === 0) return [];

  // Drop surveys already answered
  const { data: responses } = await supabaseAdmin
    .from('survey_responses')
    .select('survey_id')
    .eq('respondent_wallet', w)
    .in('survey_id', candidates.map((s) => s.id));
  const answered = new Set((responses || []).map((r: any) => r.survey_id));
  candidates = candidates.filter((s) => !answered.has(s.id));

  // Audience check (cached per pod across surveys)
  const cache = new Map<string, Promise<boolean>>();
  const inAudience = await Promise.all(
    candidates.map((s) => isInSurveyAudience(w, s.audience, cache)),
  );
  return candidates
    .filter((_, i) => inAudience[i])
    .map((s) => ({ ...s, has_responded: false }));
}

// GET /api/pods/[id]/surveys — List surveys for a pod
// GET /api/pods/[id]/surveys?for=me — Only surveys the caller can answer now
export async function GET(req: NextRequest): Promise<NextResponse> {
  const token = req.headers.get('Authorization')?.replace('Bearer ', '');
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const wallet = await getWalletFromToken(token);
  if (!wallet) return NextResponse.json({ error: 'Invalid token' }, { status: 401 });

  const podId = podIdFromRequest(req);
  if (!podId) return NextResponse.json({ error: 'Missing pod ID' }, { status: 400 });

  if (req.nextUrl.searchParams.get('for') === 'me') {
    const surveys = await listRespondableSurveys(podId, wallet);
    return NextResponse.json({ surveys });
  }

  const { data: surveys, error } = await supabaseAdmin
    .from('surveys')
    .select('*')
    .eq('pod_id', podId)
    .order('created_at', { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Attach response count and user's response status to each survey
  const surveysWithCounts = await Promise.all(
    (surveys || []).map(async (survey: any) => {
      const { count } = await supabaseAdmin
        .from('survey_responses')
        .select('id', { count: 'exact', head: true })
        .eq('survey_id', survey.id);

      const { data: userResponse } = await supabaseAdmin
        .from('survey_responses')
        .select('id')
        .eq('survey_id', survey.id)
        .eq('respondent_wallet', wallet.toLowerCase())
        .single();

      return { ...survey, response_count: count || 0, has_responded: !!userResponse };
    }),
  );

  return NextResponse.json({ surveys: surveysWithCounts });
}

// POST /api/pods/[id]/surveys — Create a new survey
export async function POST(req: NextRequest): Promise<NextResponse> {
  const podId = podIdFromRequest(req);
  if (!podId) return NextResponse.json({ error: 'Missing pod ID' }, { status: 400 });

  // Granular gate: a pod leader OR any member whose role grants surveyManage.
  const walletOrDenied = await requirePodPermissionOrLeader(req, podId, 'surveyManage');
  if (walletOrDenied instanceof NextResponse) return walletOrDenied;
  const wallet = walletOrDenied;

  // Verify surveys module is enabled
  const { data: modules } = await supabaseAdmin
    .from('pod_modules')
    .select('surveys_enabled')
    .eq('pod_id', podId)
    .single();

  if (!modules?.surveys_enabled) {
    return NextResponse.json({ error: 'Surveys module is not enabled for this pod' }, { status: 400 });
  }

  // Creation is limited to pod leaders and holders of a role granting
  // surveyManage — enforced by requirePodPermissionOrLeader above.

  const body = await req.json();
  const { title, description, audience, questions, starts_at, ends_at } = body;

  if (!title?.trim()) {
    return NextResponse.json({ error: 'Title is required' }, { status: 400 });
  }
  if (!audience || !Array.isArray(audience) || audience.length === 0) {
    return NextResponse.json({ error: 'At least one audience target is required' }, { status: 400 });
  }
  if (!questions || !Array.isArray(questions) || questions.length === 0) {
    return NextResponse.json({ error: 'At least one question is required' }, { status: 400 });
  }

  // Insert survey
  const { data: survey, error: surveyError } = await supabaseAdmin
    .from('surveys')
    .insert({
      pod_id: podId,
      title: title.trim(),
      description: description?.trim() || null,
      status: 'draft',
      created_by: wallet.toLowerCase(),
      audience,
      starts_at: starts_at || null,
      ends_at: ends_at || null,
    })
    .select()
    .single();

  if (surveyError) return NextResponse.json({ error: surveyError.message }, { status: 500 });

  // Insert questions
  const questionRows = questions.map((q: any, index: number) => ({
    survey_id: survey.id,
    question_text: q.question_text,
    question_type: q.question_type,
    options: q.options || [],
    rating_max: q.rating_max || 5,
    sort_order: index,
    is_required: q.is_required !== false,
  }));

  const { data: insertedQuestions, error: questionsError } = await supabaseAdmin
    .from('survey_questions')
    .insert(questionRows)
    .select();

  if (questionsError) {
    // Clean up the survey if questions fail
    await supabaseAdmin.from('surveys').delete().eq('id', survey.id);
    return NextResponse.json({ error: questionsError.message }, { status: 500 });
  }

  return NextResponse.json({ survey, questions: insertedQuestions }, { status: 201 });
}
