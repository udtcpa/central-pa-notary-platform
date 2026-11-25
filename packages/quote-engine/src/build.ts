import type {
  Category,
  Cents,
  PendingCode,
  PendingComponent,
  QuantityUnit,
  QuoteLineItem,
  StatutoryActCode,
  Subtotals,
} from './types.ts';

const CATEGORY_RANK: Record<Category, number> = { A: 0, B: 1, C: 2, D: 3, E: 4 };

export interface KnownLineInput {
  line_key: string;
  sort_order: number;
  category: Category;
  code: string;
  description: string;
  quantity: number;
  quantity_unit: QuantityUnit;
  unit_rate_cents: Cents;
  amount_cents: Cents;
  adjusts_line_key?: string;
  statutory_act_code?: StatutoryActCode;
  statutory_cap_cents?: Cents;
  reason?: string;
  is_no_charge?: boolean;
}

export interface PendingLineInput {
  line_key: string;
  sort_order: number;
  category: Category;
  code: string;
  description: string;
  quantity: number | null;
  quantity_unit: QuantityUnit;
  unit_rate_cents: Cents | null;
  message: string;
  statutory_act_code?: StatutoryActCode;
  statutory_cap_cents?: Cents;
  reason?: string;
}

export function knownLine(input: KnownLineInput): QuoteLineItem {
  const line: QuoteLineItem = {
    line_key: input.line_key,
    sort_order: input.sort_order,
    category: input.category,
    code: input.code,
    description: input.description,
    quantity: input.quantity,
    quantity_unit: input.quantity_unit,
    unit_rate_cents: input.unit_rate_cents,
    amount_cents: input.amount_cents,
    is_pending: false,
    is_no_charge: input.is_no_charge === true,
  };
  if (input.adjusts_line_key !== undefined) line.adjusts_line_key = input.adjusts_line_key;
  if (input.statutory_act_code !== undefined) line.statutory_act_code = input.statutory_act_code;
  if (input.statutory_cap_cents !== undefined) line.statutory_cap_cents = input.statutory_cap_cents;
  if (input.reason !== undefined) line.reason = input.reason;
  return line;
}

export function pendingLine(input: PendingLineInput): QuoteLineItem {
  const line: QuoteLineItem = {
    line_key: input.line_key,
    sort_order: input.sort_order,
    category: input.category,
    code: input.code,
    description: input.description,
    quantity: input.quantity,
    quantity_unit: input.quantity_unit,
    unit_rate_cents: input.unit_rate_cents,
    amount_cents: null,
    is_pending: true,
    is_no_charge: false,
    pending_reason: input.message,
  };
  if (input.statutory_act_code !== undefined) line.statutory_act_code = input.statutory_act_code;
  if (input.statutory_cap_cents !== undefined) line.statutory_cap_cents = input.statutory_cap_cents;
  if (input.reason !== undefined) line.reason = input.reason;
  return line;
}

export function component(
  code: PendingCode,
  category: Category,
  message: string,
  line_key?: string,
): PendingComponent {
  const pending: PendingComponent = { code, category, message };
  if (line_key !== undefined) pending.line_key = line_key;
  return pending;
}

export function assignSort(lines: QuoteLineItem[]): void {
  lines.sort((a, b) => {
    const byCategory = CATEGORY_RANK[a.category] - CATEGORY_RANK[b.category];
    if (byCategory !== 0) return byCategory;
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    if (a.line_key < b.line_key) return -1;
    if (a.line_key > b.line_key) return 1;
    return 0;
  });
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line) line.sort_order = i;
  }
}

export function summarize(lines: QuoteLineItem[]): { subtotals: Subtotals; total_cents: Cents } {
  const subtotals: Subtotals = {
    subtotal_statutory_cents: 0,
    subtotal_electronic_cents: 0,
    subtotal_travel_coordination_cents: 0,
    subtotal_optional_services_cents: 0,
    subtotal_discounts_cents: 0,
  };
  for (const line of lines) {
    if (line.is_pending || line.amount_cents === null) continue;
    switch (line.category) {
      case 'A':
        subtotals.subtotal_statutory_cents += line.amount_cents;
        break;
      case 'B':
        subtotals.subtotal_electronic_cents += line.amount_cents;
        break;
      case 'C':
        subtotals.subtotal_travel_coordination_cents += line.amount_cents;
        break;
      case 'D':
        subtotals.subtotal_optional_services_cents += line.amount_cents;
        break;
      case 'E':
        subtotals.subtotal_discounts_cents += line.amount_cents;
        break;
      default: {
        const unexpected: never = line.category;
        throw new Error(`Unhandled category ${String(unexpected)}`);
      }
    }
  }
  const total_cents =
    subtotals.subtotal_statutory_cents +
    subtotals.subtotal_electronic_cents +
    subtotals.subtotal_travel_coordination_cents +
    subtotals.subtotal_optional_services_cents +
    subtotals.subtotal_discounts_cents;
  return { subtotals, total_cents };
}

export function product(quantity: number, rate: Cents): Cents {
  return quantity * rate;
}
