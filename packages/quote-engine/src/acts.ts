import { component, knownLine, pendingLine, product } from './build.ts';
import type {
  ActEntry,
  ActsInput,
  Cents,
  PendingComponent,
  PricingSettingsVersion,
  QuantityUnit,
  QuoteLineItem,
  StatutoryActCode,
} from './types.ts';

export interface ActBuild {
  lines: QuoteLineItem[];
  pending: PendingComponent[];
}

/**
 * One electronic fee per qualifying act, in the same units as the statutory line.
 * Acknowledgment: 1 per certificate. Oath and verification: 1 per individual.
 * Witnessing: 1 per signature. Certified copy: 1 per copy.
 * Protest: 1 per protest, not per page (D-7, flagged for counsel).
 * Null when the act is not electronic, or when the count that fee needs is unknown.
 */
export function qualifyingElectronicActCount(act: ActEntry): number | null {
  if (act.electronic !== true) return null;
  switch (act.act_type) {
    case 'acknowledgment':
      if (act.certificates === null) return null;
      return act.certificates.length;
    case 'oath_affirmation':
    case 'verification_on_oath':
      return act.individuals;
    case 'witness_signature':
      return act.signatures;
    case 'certified_copy':
      return act.copies;
    case 'protest_negotiable_instrument':
      return 1;
    default: {
      const unexpected: never = act;
      throw new Error(`Unhandled act ${JSON.stringify(unexpected)}`);
    }
  }
}

function docPart(ref: string | undefined, index: number): string {
  if (!ref) return `d${index}`;
  const cleaned = ref.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned.length > 0 ? cleaned : `d${index}`;
}

interface PricedAct {
  line_key: string;
  code: string;
  description: string;
  quantity: number | null;
  quantity_unit: QuantityUnit;
  statutory_act_code: StatutoryActCode;
  cap_cents: Cents;
  no_charge_reason?: string;
  unknown_code: 'act_quantity_unknown' | 'acts_not_reliably_calculable';
  unknown_message: string;
}

function pushAct(
  order: number,
  spec: PricedAct,
  lines: QuoteLineItem[],
  pending: PendingComponent[],
): void {
  if (spec.no_charge_reason && spec.quantity !== null) {
    lines.push(
      knownLine({
        line_key: spec.line_key,
        sort_order: order,
        category: 'A',
        code: spec.code,
        description: `${spec.description} (no charge)`,
        quantity: spec.quantity,
        quantity_unit: spec.quantity_unit,
        unit_rate_cents: 0,
        amount_cents: 0,
        statutory_act_code: spec.statutory_act_code,
        statutory_cap_cents: spec.cap_cents,
        reason: spec.no_charge_reason,
        is_no_charge: true,
      }),
    );
    return;
  }
  if (spec.quantity === null) {
    const line = pendingLine({
      line_key: spec.line_key,
      sort_order: order,
      category: 'A',
      code: spec.code,
      description: `${spec.description} (quantity not yet known)`,
      quantity: null,
      quantity_unit: spec.quantity_unit,
      unit_rate_cents: spec.cap_cents,
      message: spec.unknown_message,
      statutory_act_code: spec.statutory_act_code,
      statutory_cap_cents: spec.cap_cents,
      reason: spec.no_charge_reason,
    });
    lines.push(line);
    pending.push(component(spec.unknown_code, 'A', spec.unknown_message, line.line_key));
    return;
  }
  lines.push(
    knownLine({
      line_key: spec.line_key,
      sort_order: order,
      category: 'A',
      code: spec.code,
      description: spec.description,
      quantity: spec.quantity,
      quantity_unit: spec.quantity_unit,
      unit_rate_cents: spec.cap_cents,
      amount_cents: product(spec.quantity, spec.cap_cents),
      statutory_act_code: spec.statutory_act_code,
      statutory_cap_cents: spec.cap_cents,
    }),
  );
}

export function statutoryLines(acts: ActsInput, s: PricingSettingsVersion): ActBuild {
  if (acts.kind === 'not_sure') {
    const detail = acts.description ? ` ${acts.description}` : '';
    const message = `The notarial act type is not yet known.${detail}`;
    const line = pendingLine({
      line_key: 'A:unknown',
      sort_order: 0,
      category: 'A',
      code: 'act_unknown',
      description: 'Notarial act (type not yet determined)',
      quantity: null,
      quantity_unit: 'each',
      unit_rate_cents: null,
      message,
    });
    return {
      lines: [line],
      pending: [component('act_type_unknown', 'A', message, line.line_key)],
    };
  }

  const caps = s.statutory_schedule.max_fee_cents;
  const lines: QuoteLineItem[] = [];
  const pending: PendingComponent[] = [];
  let order = 0;
  acts.acts.forEach((act, index) => {
    const doc = docPart(act.document_ref, index);
    const noCharge = act.no_charge_reason;
    if (act.act_type === 'acknowledgment') {
      if (act.certificates === null) {
        pushAct(
          order,
          {
            line_key: `A:${index}:${doc}:ack`,
            code: 'ack_first',
            description: 'Acknowledgment',
            quantity: null,
            quantity_unit: 'individual',
            statutory_act_code: 'acknowledgment_first_individual',
            cap_cents: caps.acknowledgment_first_individual,
            no_charge_reason: noCharge,
            unknown_code: 'acts_not_reliably_calculable',
            unknown_message:
              'The number of acknowledgment certificates is not known, so the act count was not estimated.',
          },
          lines,
          pending,
        );
        order += 1;
        return;
      }
      act.certificates.forEach((cert, certIndex) => {
        const individuals = cert.individuals;
        const unknown = individuals === null;
        pushAct(
          order,
          {
            line_key: `A:${index}:${doc}:c${certIndex}:first`,
            code: 'ack_first',
            description: 'Acknowledgment, first individual in the certificate',
            quantity: unknown ? null : 1,
            quantity_unit: 'individual',
            statutory_act_code: 'acknowledgment_first_individual',
            cap_cents: caps.acknowledgment_first_individual,
            no_charge_reason: noCharge,
            unknown_code: 'act_quantity_unknown',
            unknown_message:
              'The number of individuals on this acknowledgment is not known, so no count was assumed.',
          },
          lines,
          pending,
        );
        order += 1;
        if (individuals === null || individuals <= 1) return;
        pushAct(
          order,
          {
            line_key: `A:${index}:${doc}:c${certIndex}:additional`,
            code: 'ack_additional',
            description: 'Acknowledgment, each additional individual in the same certificate',
            quantity: individuals - 1,
            quantity_unit: 'individual',
            statutory_act_code: 'acknowledgment_additional_individual',
            cap_cents: caps.acknowledgment_additional_individual,
            no_charge_reason: noCharge,
            unknown_code: 'act_quantity_unknown',
            unknown_message: 'The number of additional individuals is not known.',
          },
          lines,
          pending,
        );
        order += 1;
      });
      return;
    }

    const common = {
      no_charge_reason: noCharge,
      unknown_code: 'act_quantity_unknown' as const,
    };
    if (act.act_type === 'oath_affirmation' || act.act_type === 'verification_on_oath') {
      const verification = act.act_type === 'verification_on_oath';
      pushAct(
        order,
        {
          ...common,
          line_key: `A:${index}:${doc}:${act.act_type}`,
          code: act.act_type,
          description: verification
            ? 'Verification on oath or affirmation'
            : 'Administering an oath or affirmation',
          quantity: act.individuals,
          quantity_unit: 'individual',
          statutory_act_code: act.act_type,
          cap_cents: caps[act.act_type],
          unknown_message: 'The number of individuals is not known, so no count was assumed.',
        },
        lines,
        pending,
      );
      order += 1;
      return;
    }
    if (act.act_type === 'witness_signature') {
      pushAct(
        order,
        {
          ...common,
          line_key: `A:${index}:${doc}:witness_signature`,
          code: 'witness_signature',
          description: 'Witnessing or attesting a signature',
          quantity: act.signatures,
          quantity_unit: 'signature',
          statutory_act_code: 'witness_signature',
          cap_cents: caps.witness_signature,
          unknown_message: 'The number of signatures is not known, so no count was assumed.',
        },
        lines,
        pending,
      );
      order += 1;
      return;
    }
    if (act.act_type === 'certified_copy') {
      pushAct(
        order,
        {
          ...common,
          line_key: `A:${index}:${doc}:certified_copy`,
          code: 'certified_copy',
          description: 'Certifying or attesting a copy',
          quantity: act.copies,
          quantity_unit: 'copy',
          statutory_act_code: 'certified_copy',
          cap_cents: caps.certified_copy,
          unknown_message: 'The number of copies is not known, so no count was assumed.',
        },
        lines,
        pending,
      );
      order += 1;
      return;
    }
    if (act.act_type === 'protest_negotiable_instrument') {
      pushAct(
        order,
        {
          ...common,
          line_key: `A:${index}:${doc}:protest`,
          code: 'protest',
          description: 'Protest of a negotiable instrument',
          quantity: act.pages,
          quantity_unit: 'page',
          statutory_act_code: 'protest_negotiable_instrument',
          cap_cents: caps.protest_negotiable_instrument,
          unknown_message: 'The number of protest pages is not known, so no count was assumed.',
        },
        lines,
        pending,
      );
      order += 1;
    }
  });
  return { lines, pending };
}

export function electronicFeeLines(acts: ActsInput, s: PricingSettingsVersion): ActBuild {
  if (acts.kind !== 'known') return { lines: [], pending: [] };
  let knownCount = 0;
  let unknown = false;
  for (const act of acts.acts) {
    if (act.electronic !== true) continue;
    const count = qualifyingElectronicActCount(act);
    if (count === null) unknown = true;
    else knownCount += count;
  }
  if (knownCount === 0 && !unknown) return { lines: [], pending: [] };

  const cap = s.statutory_schedule.max_fee_cents.electronic_notarial_additional;
  const rate = s.ron_electronic_fee_per_act_cents;
  const lines: QuoteLineItem[] = [];
  const pending: PendingComponent[] = [];

  if (unknown) {
    const message =
      'Electronic notarial act details are incomplete, so the additional electronic fee was not estimated.';
    const line = pendingLine({
      line_key: 'B:efee:pending',
      sort_order: 1,
      category: 'B',
      code: 'efee',
      description: 'Additional electronic notarial fee (act count not yet known)',
      quantity: null,
      quantity_unit: 'act',
      unit_rate_cents: rate,
      message,
      statutory_act_code: 'electronic_notarial_additional',
      statutory_cap_cents: cap,
    });
    lines.push(line);
    pending.push(component('ron_act_details_unknown', 'B', message, line.line_key));
  }

  if (knownCount > 0) {
    if (rate === null) {
      const message = 'The electronic notarial fee is not configured on this pricing version.';
      const line = pendingLine({
        line_key: 'B:efee',
        sort_order: 0,
        category: 'B',
        code: 'efee',
        description: `Additional electronic notarial fee, ${knownCount} qualifying act${knownCount === 1 ? '' : 's'} (rate not configured)`,
        quantity: knownCount,
        quantity_unit: 'act',
        unit_rate_cents: null,
        message,
        statutory_act_code: 'electronic_notarial_additional',
        statutory_cap_cents: cap,
      });
      lines.push(line);
      pending.push(component('rate_not_configured', 'B', message, line.line_key));
    } else {
      lines.push(
        knownLine({
          line_key: 'B:efee',
          sort_order: 0,
          category: 'B',
          code: 'efee',
          description: `Additional electronic notarial fee, ${knownCount} qualifying act${knownCount === 1 ? '' : 's'}`,
          quantity: knownCount,
          quantity_unit: 'act',
          unit_rate_cents: rate,
          amount_cents: product(knownCount, rate),
          statutory_act_code: 'electronic_notarial_additional',
          statutory_cap_cents: cap,
        }),
      );
    }
  }
  return { lines, pending };
}
