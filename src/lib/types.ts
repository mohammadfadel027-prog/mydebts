export type Currency = "USD" | "LBP";
export type DebtDirection = "receivable" | "payable";
export type DebtStatus = "pending" | "paid";
export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type TelecomProvider = "alfa" | "touch";
export type CreditKind = "owed" | "stored";

export interface UserSettings {
  user_id: string;
  lbp_per_usd: number;
  telecom_rate: number;
  display_name: string | null;
  is_admin?: boolean;
}

export interface Contact {
  id: string;
  user_id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  /** Counted in the Jarde totals? Defaults to true. */
  include_in_jarde: boolean;
  created_at: string;
}

export interface DebtTransaction {
  id: string;
  user_id: string;
  contact_id: string;
  direction: DebtDirection;
  amount: number;
  currency: Currency;
  description: string | null;
  occurred_at: string;
  status: DebtStatus;
  paid_at: string | null;
  created_at: string;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  color: string;
}

export interface RecurringExpense {
  id: string;
  category_id: string | null;
  title: string;
  amount: number;
  currency: Currency;
  day_of_month: number;
  active: boolean;
}

export interface Expense {
  id: string;
  category_id: string | null;
  recurring_id: string | null;
  title: string;
  amount: number;
  currency: Currency;
  spent_on: string; // YYYY-MM-DD
  notes: string | null;
  created_at: string;
}

export interface Task {
  id: string;
  title: string;
  notes: string | null;
  category: string | null;
  tags: string[];
  priority: TaskPriority;
  due_date: string | null;
  completed: boolean;
  completed_at: string | null;
  created_at: string;
}

export interface VaultDocument {
  id: string;
  title: string;
  category: string;
  tags: string[];
  storage_path: string;
  folder_id: string | null;
  mime_type: string;
  size_bytes: number;
  notes: string | null;
  created_at: string;
}

export interface Note {
  id: string;
  title: string;
  body: string;
  tags: string[];
  color: string;
  pinned: boolean;
  created_at: string;
  updated_at: string;
}

export interface VaultFolder {
  id: string;
  parent_id: string | null;
  name: string;
  created_at: string;
}

export interface SnapshotDebtRow {
  name: string;
  usd: number;
  lbp: number;
}

export interface SnapshotCreditRow {
  name: string;
  provider: string;
  credit: number;
}

export interface JardeSnapshot {
  id: string;
  taken_at: string;
  lbp_per_usd: number;
  telecom_rate: number;
  balances: Record<string, number>;
  custom_rows?: unknown;
  debt_rows?: SnapshotDebtRow[];
  credit_rows?: SnapshotCreditRow[];
  liquid_total_usd: number;
  net_worth_usd: number;
  note: string | null;
}

export interface TelecomCredit {
  id: string;
  person_name: string;
  provider: TelecomProvider;
  kind: CreditKind;
  credit_amount: number;
  notes: string | null;
  include_in_jarde: boolean;
  last_updated: string;
  created_at: string;
}
