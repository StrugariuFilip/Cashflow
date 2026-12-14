export type SavingsGoal = {
  id: number;
  title: string;
  target_amount: string;
  current_amount: string;
  target_date: string | null;
  created_at: string;
  progress_percentage: number;
  contributions: SavingsContribution[];
};

export type SavingsContribution = {
  id: number;
  amount: string;
  description: string | null;
  created_at: string;
};

export type CategoryBudget = {
  id: number;
  category: string;
  monthly_limit: string;
  spent_amount: string;
  remaining_amount: string;
  progress_percentage: number;
  month: string;
  is_shared?: boolean;
  group_id?: number | null;
  group_name?: string | null;
  created_by?: string | null;
  member_names?: string[];
};
