export type Id = string;
/** Mois au format AAAA-MM-01 */
export type Month = string;

export interface Household { id: Id; name: string; invite_code: string; categories: string[]; aisles: string[]; stores: string[]; /** Le foyer utilise un compte bancaire commun */ joint_account: boolean }
export interface Member { id: Id; household_id: Id; user_id: Id | null; name: string; color: string; left_month: Month | null; created_at: string }
export interface Income { household_id: Id; member_id: Id; month: Month; amount: number }
export interface Budget { household_id: Id; month: Month; amount: number }
export interface Expense {
  id: Id; household_id: Id; date: string; category: string; description: string; amount: number;
  kind: 'common' | 'personal';
  /** null = compte commun */
  paid_by: Id | null;
  for_member: Id | null;
  created_at: string;
}
export interface Deposit { id: Id; household_id: Id; member_id: Id; month: Month; date: string; amount: number; created_at: string }
export interface Settlement { id: Id; household_id: Id; from_member: Id; to_member: Id; month: Month; date: string; amount: number; note: string; created_at: string }
export interface ShoppingItem { id: Id; household_id: Id; name: string; aisle: string; store: string; checked: boolean; archived: boolean; created_at: string }
export type CardFormat = 'EAN13' | 'EAN8' | 'CODE128' | 'QR';
export interface LoyaltyCard { id: Id; household_id: Id; store: string; number: string; format: CardFormat; color: string; holder: Id | null; created_at: string }
export interface Message { id: Id; household_id: Id; author: Id; body: string; /** réponse à une dépense */ expense_id: Id | null; created_at: string }
export interface Recurring {
  id: Id; household_id: Id; description: string; category: string; amount: number;
  kind: 'common' | 'personal'; paid_by: Id | null; for_member: Id | null;
  day: number; next_month: Month; created_at: string;
}
export interface Closing { household_id: Id; month: Month; closed_at: string }

export interface Tables {
  households: Household; members: Member; incomes: Income; budgets: Budget; expenses: Expense;
  deposits: Deposit; settlements: Settlement; shopping_items: ShoppingItem; loyalty_cards: LoyaltyCard; closings: Closing;
  messages: Message; recurring: Recurring;
}
export type TableName = keyof Tables;
export type Data = { [K in TableName]: Tables[K][] };

export const KEYS: { [K in TableName]: (keyof Tables[K] & string)[] } = {
  households: ['id'], members: ['id'], incomes: ['member_id', 'month'], budgets: ['household_id', 'month'],
  expenses: ['id'], deposits: ['id'], settlements: ['id'], shopping_items: ['id'], loyalty_cards: ['id'],
  closings: ['household_id', 'month'], messages: ['id'], recurring: ['id'],
};
export const TABLES = Object.keys(KEYS) as TableName[];
export const emptyData = (): Data => ({
  households: [], members: [], incomes: [], budgets: [], expenses: [], deposits: [], settlements: [],
  shopping_items: [], loyalty_cards: [], closings: [], messages: [], recurring: [],
});
