/**
 * Allowlists for public booking and customer-portal JSON.
 *
 * Dispatch origins (kind = 'dispatch_origin', always is_private = 1) are never
 * serialized. The registered business address can share a street with the
 * home-base origin, so callers must drop origin rows, not search for an address
 * string. Customers see the computed travel line item only.
 */

export const PUBLIC_LOCATION_FIELDS = [
  'id',
  'name',
  'address',
  'public_description',
  'qr_slug',
] as const;

/** Property names that must not appear on any public or portal response. */
export const DISPATCH_ORIGIN_FORBIDDEN_FIELDS = [
  'dispatch_origin_type',
  'is_private',
  'is_default_origin',
  'departure_location_id',
  'departure_temp_address',
  'route_round_trip_miles_x100',
  'route_one_way_duration_seconds',
  'route_computed_at',
  'route_maps_request_id',
  'route_source',
  'route_snapshot',
  'private_value_target_cents',
  'origin_location_id',
] as const;

export const PUBLIC_TRAVEL_LINE_FIELDS = [
  'line_key',
  'category',
  'code',
  'description',
  'quantity',
  'quantity_unit',
  'unit_rate_cents',
  'amount_cents',
  'is_pending',
  'sort_order',
] as const;

export interface LocationRow {
  id: string;
  kind: 'registered_business' | 'office_of_record' | 'special_meeting' | 'dispatch_origin';
  name: string;
  address_line1: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  is_private: 0 | 1;
  public_description: string | null;
  qr_slug: string | null;
}

export interface PublicLocation {
  id: string;
  name: string;
  address: string;
  public_description: string | null;
  qr_slug: string | null;
}

export function isDispatchOrigin(row: { kind: string; is_private: number }): boolean {
  return row.kind === 'dispatch_origin' || row.is_private === 1;
}

/** Keeps registered, office-of-record, and special-meeting rows. Drops every private origin. */
export function toPublicLocations(rows: readonly LocationRow[]): PublicLocation[] {
  return rows
    .filter((row) => !isDispatchOrigin(row))
    .map((row) => {
      const address = [row.address_line1, row.city, row.state, row.postal_code]
        .filter((part) => part !== null && part !== '')
        .join(', ');
      return {
        id: row.id,
        name: row.name,
        address,
        public_description: row.public_description,
        qr_slug: row.qr_slug,
      };
    });
}
