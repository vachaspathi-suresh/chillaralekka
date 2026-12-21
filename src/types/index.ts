export interface Roommate {
  id: string;
  name: string;
  nickname: string;
  avatar: string;
  upi_id?: string;
  phone?: string;
  color?: string;
  role?: 'ADMIN' | 'MEMBER';
  status?: 'PENDING' | 'APPROVED';
}

export interface Group {
  id: string;
  name: string;
  invite_code: string;
  created_by: string;
  created_at: string;
}

export interface GroupMember {
  id: string;
  group_id: string;
  user_id: string;
  role: 'ADMIN' | 'MEMBER';
  status?: 'PENDING' | 'APPROVED';
  joined_at: string;
  profile?: Roommate;
}

export interface Category {
  id: string;
  name: string;
  sub: string;
  icon: string;
  color: string;
}

export type SplitType = 'EQUAL' | 'EXACT' | 'CUSTOM';

export interface ReceiptItem {
  id: string;
  name: string;
  price: number;
  quantity?: number;
  assignedTo: string[]; // User IDs who share this item
}

export interface Expense {
  id: string;
  groupId?: string;
  title: string;
  amount: number;
  category: string;
  paidBy: string; // User ID
  splitAmong: string[]; // User IDs
  splitType: SplitType;
  exactAmounts?: Record<string, number>;
  items?: ReceiptItem[];
  date: string; // YYYY-MM-DD
  note?: string;
  createdAt: string;
}

export interface Settlement {
  id: string;
  groupId?: string;
  payerId: string;
  receiverId: string;
  amount: number;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED';
  note?: string;
  createdAt: string;
  settledAt?: string;
}

export interface SimplifiedDebt {
  from: string; // Payer ID
  to: string; // Receiver ID
  amount: number;
}

export interface ActivityLog {
  id: string;
  groupId: string;
  actorId: string | null;
  action: string;
  entityType: string;
  summary: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface NotificationPreferences {
  paymentsEnabled: boolean;
  approvalsEnabled: boolean;
  expensesEnabled: boolean;
}
