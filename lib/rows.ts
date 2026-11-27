export type Interview = {
  id: string;
  status: 'pending' | 'active' | 'completed' | 'failed';
  profile: string;
  browser_hash: string | null;
  expires_at: Date | null;
  claimed_at: Date | null;
  scenario_id: string | null;
  stage: number;
  job_failures: number;
};
export type Turn = {
  interview_id: string;
  stage: number;
  question: string;
  messages: string[] | null;
  meeting_script: string | null;
  reference_source: string | null;
  reference_quote: string | null;
  deadline: Date | null;
  draft: string;
  draft_revision: string;
  submitted_at: Date | null;
  processed_at: Date | null;
  response: string | null;
};
