export type MealCode = 'BREAKFAST' | 'LUNCH' | 'DINNER';
export type UnitType =
  | 'PIECES'
  | 'KILOGRAMS'
  | 'GRAMS'
  | 'LITRES'
  | 'MILLILITRES'
  | 'PORTIONS'
  | 'PLATES'
  | 'CUSTOM';
export type MealSessionStatus = 'DRAFT' | 'CLOSED';
export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'HALF_DAY' | 'LEAVE';
export type PaymentMethod = 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER';
export type AdvanceStatus = 'OPEN' | 'PARTIALLY_RECOVERED' | 'RECOVERED';
export type SalaryStatus = 'PENDING' | 'PARTIAL' | 'PAID';
export type FunctionEventType = 'WEDDING' | 'RECEPTION' | 'BIRTHDAY' | 'ENGAGEMENT' | 'OTHER';
export type FunctionOrderStatus = 'INQUIRY' | 'CONFIRMED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type FunctionPaymentType = 'ADVANCE' | 'INSTALLMENT' | 'FINAL_SETTLEMENT';
export type PurchaseBillStatus = 'UNPAID' | 'PARTIAL' | 'PAID';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface OwnerProfile {
  id: string;
  email: string;
  fullName: string;
}

export interface RestaurantProfile {
  id: string;
  name: string;
  tamilName: string | null;
  address?: string | null;
  phone?: string | null;
}

export interface FoodItem {
  id: string;
  tamilName: string;
  englishName: string | null;
  unitType: UnitType | null;
  customUnitName: string | null;
  isActive: boolean;
  mealAssignments?: Array<{
    id: string;
    sortOrder: number;
    isActive: boolean;
    mealType: { id: string; code: MealCode; name: string; tamilName: string };
  }>;
}

export interface MealTypeWithItems {
  id: string;
  code: MealCode;
  name: string;
  tamilName: string;
  sortOrder: number;
  foodAssignments: Array<{
    id: string;
    sortOrder: number;
    foodItem: FoodItem;
  }>;
}

export interface FoodEntry {
  id: string;
  mealSessionId: string;
  foodItemId: string;
  unitType: UnitType;
  customUnitName: string | null;
  cookedQty: string;
  remainingQty: string;
  wastageQty: string;
  soldQty: string;
  notes: string | null;
  foodItem: FoodItem;
}

export interface MealSession {
  id: string;
  businessDate: string;
  status: MealSessionStatus;
  notes: string | null;
  closedAt: string | null;
  reopenedAt: string | null;
  reopenReason: string | null;
  mealType: {
    id: string;
    code: MealCode;
    name: string;
    tamilName: string;
    foodAssignments?: Array<{ id: string; sortOrder: number; foodItem: FoodItem }>;
  };
  entries?: FoodEntry[];
  _count?: { entries: number };
}

export interface StaffMember {
  id: string;
  staffCode: string;
  fullName: string;
  phone: string;
  address: string | null;
  designation: string;
  joiningDate: string;
  monthlySalary: string;
  perDaySalary?: string;
  isActive: boolean;
  notes: string | null;
}

export interface AttendanceRecord {
  id: string;
  staffId: string;
  attendanceDate: string;
  status: AttendanceStatus;
  notes: string | null;
  staff: { id: string; staffCode: string; fullName: string; designation: string };
}

export interface StaffAdvance {
  id: string;
  staffId: string;
  amount: string;
  remainingAmount: string;
  advanceDate: string;
  paymentMethod: PaymentMethod;
  referenceNumber: string | null;
  status: AdvanceStatus;
  notes: string | null;
  staff?: { id: string; staffCode: string; fullName: string };
}

export interface SalaryRecord {
  id: string;
  staffId: string;
  salaryYear: number;
  salaryMonth: number;
  baseSalary: string;
  totalDeductions: string;
  totalAdvanceAllocated: string;
  netPayable: string;
  totalPaid: string;
  outstandingBalance: string;
  status: SalaryStatus;
  notes: string | null;
  staff: { id: string; staffCode: string; fullName: string; designation: string };
  deductions?: Array<{ id: string; amount: string; reason: string; deductionDate: string }>;
  advanceAllocations?: Array<{ id: string; allocatedAmount: string; staffAdvanceId: string }>;
  payments?: Array<{
    id: string;
    amount: string;
    paymentDate: string;
    paymentMethod: PaymentMethod;
    referenceNumber: string | null;
    notes: string | null;
  }>;
}

export interface FunctionOrder {
  id: string;
  customerName: string;
  customerPhone: string;
  eventType: FunctionEventType;
  customEventType: string | null;
  eventDate: string;
  eventLocation: string;
  guestCount: number;
  agreedTotal: string;
  totalPaid: string;
  outstandingBalance: string;
  status: FunctionOrderStatus;
  notes: string | null;
  items?: Array<{
    id: string;
    itemName: string;
    quantity: string;
    unitLabel: string;
    unitPrice: string | null;
    lineTotal: string | null;
  }>;
  payments?: Array<{
    id: string;
    amount: string;
    paymentType: FunctionPaymentType;
    paymentDate: string;
    paymentMethod: PaymentMethod;
    referenceNumber: string | null;
    notes: string | null;
  }>;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
}

export interface ExpenseRecord {
  id: string;
  categoryId: string;
  expenseDate: string;
  amount: string;
  paymentMethod: PaymentMethod;
  referenceNumber: string | null;
  paidTo: string | null;
  description: string;
  notes: string | null;
  category: ExpenseCategory;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  gstNumber: string | null;
  outstandingBalance: string;
  isActive: boolean;
  notes: string | null;
}

export interface IngredientSummary {
  id: string;
  name: string;
  tamilName: string | null;
  baseUnit: UnitType;
  customUnitName: string | null;
  currentStock: string;
  lastUnitCost: string;
}

export interface PurchaseBill {
  id: string;
  supplierId: string;
  billNumber: string;
  billDate: string;
  totalAmount: string;
  totalPaid: string;
  totalReturned: string;
  outstandingBalance: string;
  status: PurchaseBillStatus;
  notes: string | null;
  supplier: { id: string; name: string; outstandingBalance?: string };
  _count?: { items: number; payments: number; returns: number };
  items?: Array<{
    id: string;
    ingredientId: string | null;
    itemName: string;
    quantity: string;
    unitLabel: string;
    unitPrice: string;
    lineTotal: string;
  }>;
  payments?: Array<{
    id: string;
    amount: string;
    paymentDate: string;
    paymentMethod: PaymentMethod;
    referenceNumber: string | null;
  }>;
  returns?: Array<{
    id: string;
    ingredientId: string | null;
    returnDate: string;
    returnAmount: string;
    returnQuantity: string | null;
    reason: string;
  }>;
}
