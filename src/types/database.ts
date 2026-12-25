/**
 * SPOTZA PostgreSQL & Supabase Typed Schema Definitions.
 * Matches `supabase/migrations/0001_initial_schema.sql` through `0014_remediation_parity_ev_and_webhook_guards.sql`.
 *
 * All table row/insert/update definitions use TypeScript `type` aliases so they
 * structurally satisfy `@supabase/supabase-js` `GenericTable` without `any`.
 */

export type DbAccountStatus =
  | 'pending_verification'
  | 'active'
  | 'suspended'
  | 'deactivated';

export type DbUserRole =
  | 'driver'
  | 'individual_owner'
  | 'business_partner'
  | 'admin';

export type DbVehicleType = 'two_wheeler' | 'car' | 'suv' | 'commercial';

export type DbBusinessStatus =
  | 'pending_verification'
  | 'active'
  | 'suspended'
  | 'inactive';

export type DbLocationSource = 'manual' | 'gps' | 'map_pin';

export type DbListingStatus =
  | 'draft'
  | 'pending_approval'
  | 'active'
  | 'rejected'
  | 'paused'
  | 'unavailable';

export type DbSpaceStatus =
  | 'available'
  | 'occupied'
  | 'maintenance'
  | 'inactive';

export type DbFacilityType =
  | 'cctv'
  | 'security_guard'
  | 'covered_parking'
  | 'lighting'
  | 'ev_charging'
  | 'twenty_four_hour_access'
  | 'accessible_parking'
  | 'controlled_entry';

export type DbPricingUnit =
  | 'hourly'
  | 'daily'
  | 'overnight'
  | 'weekly'
  | 'monthly';

export type DbOperatorStaffStatus =
  | 'invited'
  | 'active'
  | 'suspended'
  | 'revoked';

export type DbFacilityPermission =
  | 'view_facility'
  | 'edit_facility'
  | 'view_bookings'
  | 'manage_bookings'
  | 'view_pricing'
  | 'edit_pricing'
  | 'manage_availability'
  | 'view_complaints'
  | 'respond_complaints'
  | 'view_performance';

export type DbComplaintCategory =
  | 'access_issue'
  | 'billing_dispute'
  | 'facility_condition'
  | 'damage_claim'
  | 'overstay_dispute'
  | 'staff_conduct'
  | 'other';

export type DbComplaintStatus =
  | 'submitted'
  | 'under_review'
  | 'response_submitted'
  | 'escalated'
  | 'resolved'
  | 'rejected'
  | 'closed';

export type DbComplaintActorRole =
  | 'driver'
  | 'owner'
  | 'operator'
  | 'staff'
  | 'admin';

export type DbDurationMode = 'hourly' | 'daily' | 'weekly' | 'monthly' | 'custom';

export type DbBookingStatus =
  | 'pending'
  | 'awaiting_payment'
  | 'confirmed'
  | 'active'
  | 'completed'
  | 'cancelled'
  | 'expired'
  | 'payment_failed';

export type DbEnquiryStatus = 'new' | 'reviewing' | 'contacted' | 'archived';

export type DbPaymentStatus =
  | 'pending'
  | 'processing'
  | 'succeeded'
  | 'captured'
  | 'failed'
  | 'expired'
  | 'refund_pending'
  | 'refunded'
  | 'cash_pending'
  | 'cash_collected'
  | 'unpaid'
  | 'authorized';

export type DbPaymentSubStatus =
  | 'pending'
  | 'processing'
  | 'verified'
  | 'failed'
  | 'pending_collection'
  | 'collected'
  | 'cash_pending'
  | 'cash_collected';

export type DbGatewayProvider =
  | 'provider_pending'
  | 'razorpay'
  | 'stripe'
  | 'custom_partner'
  | 'demo_test_gateway';

export type DbCommissionPayer =
  | 'driver'
  | 'owner'
  | 'split'
  | 'unassigned_config';

export type DbSettlementModel =
  | 'platform_managed'
  | 'partner_gateway_direct'
  | 'hybrid_split';

export type DbHoldStatus = 'active' | 'converted' | 'released' | 'expired';

export type DbEvChargerType = 'ac' | 'dc';

export type DbEvConnectorType =
  | 'type_2'
  | 'ccs2'
  | 'chademo'
  | 'bharat_ac_001'
  | 'bharat_dc_001'
  | 'wall_socket_15a'
  | 'gb_t';

export type DbEvOperationalStatus =
  | 'operational'
  | 'maintenance'
  | 'offline'
  | 'inactive';

export type DbEvAvailabilityStatus =
  | 'available'
  | 'reserved'
  | 'in_use'
  | 'unavailable';

export type DbEvHardwareIntegrationStatus =
  | 'unconnected_manual'
  | 'ocpp_planned'
  | 'ocpp_connected';

export type DbEvBillingMode =
  | 'per_kwh'
  | 'per_hour'
  | 'flat_session'
  | 'included_in_parking';

export type DbEvSessionStatus =
  | 'reserved'
  | 'awaiting_plug_in'
  | 'charging'
  | 'completed'
  | 'cancelled'
  | 'unavailable';

export type ProfileRow = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  profile_photo_url: string | null;
  account_status: DbAccountStatus;
  created_at: string;
  updated_at: string;
};

export type ProfileInsert = {
  id: string;
  full_name?: string;
  email?: string | null;
  phone?: string | null;
  profile_photo_url?: string | null;
  account_status?: DbAccountStatus;
};

export type ProfileUpdate = {
  full_name?: string;
  email?: string | null;
  phone?: string | null;
  profile_photo_url?: string | null;
};

export type UserRoleRow = {
  id: string;
  user_id: string;
  role: DbUserRole;
  created_at: string;
};

export type UserRoleInsert = {
  id?: string;
  user_id: string;
  role: Exclude<DbUserRole, 'admin'>;
};

export type VehicleRow = {
  id: string;
  user_id: string;
  vehicle_type: DbVehicleType;
  registration_number: string;
  nickname: string | null;
  is_default: boolean;
  created_at: string;
  updated_at: string;
};

export type VehicleInsert = {
  id?: string;
  user_id: string;
  vehicle_type: DbVehicleType;
  registration_number: string;
  nickname?: string | null;
  is_default?: boolean;
};

export type VehicleUpdate = {
  vehicle_type?: DbVehicleType;
  registration_number?: string;
  nickname?: string | null;
  is_default?: boolean;
};

export type BusinessProfileRow = {
  id: string;
  owner_user_id: string;
  business_name: string;
  business_type: string;
  contact_email: string;
  contact_phone: string;
  business_status: DbBusinessStatus;
  created_at: string;
  updated_at: string;
};

export type BusinessProfileInsert = {
  id?: string;
  owner_user_id: string;
  business_name: string;
  business_type: string;
  contact_email: string;
  contact_phone: string;
  business_status?: DbBusinessStatus;
};

export type BusinessProfileUpdate = {
  business_name?: string;
  business_type?: string;
  contact_email?: string;
  contact_phone?: string;
};

export type ParkingPropertyRow = {
  id: string;
  owner_user_id: string;
  business_profile_id: string | null;
  property_name: string;
  property_type: string;
  description: string;
  country: string;
  state: string;
  city: string;
  locality: string;
  street_address: string;
  building_name: string | null;
  landmark: string | null;
  pincode: string;
  parking_entrance_description: string | null;
  latitude: number | null;
  longitude: number | null;
  location_accuracy_meters: number | null;
  location_source: DbLocationSource;
  location_confirmed: boolean;
  location_point: unknown;
  created_at: string;
  updated_at: string;
};

export type ParkingPropertyInsert = {
  id?: string;
  owner_user_id: string;
  business_profile_id?: string | null;
  property_name: string;
  property_type: string;
  description?: string;
  country?: string;
  state: string;
  city: string;
  locality: string;
  street_address: string;
  building_name?: string | null;
  landmark?: string | null;
  pincode: string;
  parking_entrance_description?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  location_accuracy_meters?: number | null;
  location_source?: DbLocationSource;
  location_confirmed?: boolean;
};

export type ParkingPropertyUpdate = Partial<
  Omit<ParkingPropertyInsert, 'id' | 'owner_user_id'>
>;

export type ParkingListingRow = {
  id: string;
  property_id: string;
  owner_user_id: string;
  title: string;
  description: string;
  parking_category: string;
  covered: boolean;
  total_capacity: number;
  status: DbListingStatus;
  approved_at: string | null;
  approved_by: string | null;
  submitted_for_approval_at: string | null;
  rejected_reason: string | null;
  self_parking_available: boolean;
  valet_available: boolean;
  booking_conditions: string;
  supported_vehicle_categories: DbVehicleType[];
  created_at: string;
  updated_at: string;
};

export type ParkingListingInsert = {
  id?: string;
  property_id: string;
  owner_user_id: string;
  title: string;
  description?: string;
  parking_category: string;
  covered?: boolean;
  total_capacity: number;
  status?: DbListingStatus;
  self_parking_available?: boolean;
  valet_available?: boolean;
  booking_conditions?: string;
  supported_vehicle_categories?: DbVehicleType[];
};

export type ParkingListingUpdate = {
  property_id?: string;
  title?: string;
  description?: string;
  parking_category?: string;
  covered?: boolean;
  total_capacity?: number;
  status?: DbListingStatus;
  self_parking_available?: boolean;
  valet_available?: boolean;
  booking_conditions?: string;
  supported_vehicle_categories?: DbVehicleType[];
};

export type ParkingSpaceRow = {
  id: string;
  listing_id: string;
  space_identifier: string;
  vehicle_category: DbVehicleType;
  status: DbSpaceStatus;
  created_at: string;
  updated_at: string;
};

export type ParkingSpaceInsert = {
  id?: string;
  listing_id: string;
  space_identifier: string;
  vehicle_category: DbVehicleType;
  status?: DbSpaceStatus;
};

export type ParkingSpaceUpdate = {
  space_identifier?: string;
  vehicle_category?: DbVehicleType;
  status?: DbSpaceStatus;
};

export type ParkingFacilityRow = {
  id: string;
  listing_id: string;
  facility_type: DbFacilityType;
  created_at: string;
};

export type ParkingFacilityInsert = {
  id?: string;
  listing_id: string;
  facility_type: DbFacilityType;
};

export type ParkingPricingRow = {
  id: string;
  listing_id: string;
  vehicle_category: DbVehicleType;
  pricing_unit: DbPricingUnit;
  amount: number;
  currency: string;
  minimum_duration: number;
  maximum_duration: number | null;
  effective_from: string;
  effective_until: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type ParkingPricingInsert = {
  id?: string;
  listing_id: string;
  vehicle_category: DbVehicleType;
  pricing_unit: DbPricingUnit;
  amount: number;
  currency?: string;
  minimum_duration?: number;
  maximum_duration?: number | null;
  effective_from?: string;
  effective_until?: string | null;
  is_active?: boolean;
};

export type ParkingPricingUpdate = {
  amount?: number;
  currency?: string;
  minimum_duration?: number;
  maximum_duration?: number | null;
  effective_from?: string;
  effective_until?: string | null;
  is_active?: boolean;
};

export type ParkingImageRow = {
  id: string;
  listing_id: string;
  storage_path: string;
  image_url: string | null;
  display_order: number;
  created_at: string;
};

export type ParkingImageInsert = {
  id?: string;
  listing_id: string;
  storage_path: string;
  image_url?: string | null;
  display_order?: number;
};

export type ParkingAvailabilityRow = {
  id: string;
  listing_id: string;
  day_of_week: number;
  opening_time: string;
  closing_time: string;
  available_capacity: number;
  is_available: boolean;
  created_at: string;
  updated_at: string;
};

export type ParkingAvailabilityInsert = {
  id?: string;
  listing_id: string;
  day_of_week: number;
  opening_time: string;
  closing_time: string;
  available_capacity: number;
  is_available?: boolean;
};

export type ParkingAvailabilityUpdate = {
  opening_time?: string;
  closing_time?: string;
  available_capacity?: number;
  is_available?: boolean;
};

export type ParkingBlockedDateRow = {
  id: string;
  listing_id: string;
  start_datetime: string;
  end_datetime: string;
  reason: string | null;
  created_at: string;
};

export type ParkingBlockedDateInsert = {
  id?: string;
  listing_id: string;
  start_datetime: string;
  end_datetime: string;
  reason?: string | null;
};

export type SavedParkingRow = {
  id: string;
  user_id: string;
  listing_id: string;
  created_at: string;
};

export type SavedParkingInsert = {
  id?: string;
  user_id: string;
  listing_id: string;
};

export type BookingHoldRow = {
  id: string;
  listing_id: string;
  parking_space_id: string | null;
  driver_user_id: string;
  booking_id: string | null;
  start_datetime: string;
  end_datetime: string;
  hold_status: DbHoldStatus;
  expires_at: string;
  created_at: string;
};

export type BookingRow = {
  id: string;
  booking_reference: string;
  driver_user_id: string;
  listing_id: string;
  parking_space_id: string | null;
  vehicle_id: string | null;
  ev_charger_id: string | null;
  requires_ev_charging: boolean;
  start_datetime: string;
  end_datetime: string;
  vehicle_category: DbVehicleType;
  booking_duration_mode: DbDurationMode;
  base_amount: number;
  ev_charging_amount: number;
  service_fee_amount: number;
  tax_amount: number;
  total_amount: number;
  currency: string;
  booking_status: DbBookingStatus;
  payment_status: DbPaymentStatus;
  payment_sub_status: DbPaymentSubStatus;
  refund_status: string;
  payment_method: string | null;
  cancellation_reason: string | null;
  expires_at: string | null;
  entry_otp?: string | null;
  exit_otp?: string | null;
  otp_attempts?: number;
  otp_locked_until?: string | null;
  cash_payment_status?: 'not_cash' | 'cash_due' | 'pending_collection' | 'paid_cash';
  entry_verified_at?: string | null;
  exit_verified_at?: string | null;
  chargeable_overtime_minutes?: number;
  extra_time_charge?: number;
  billing_mode?: 'prepaid' | 'postpaid';
  exit_settlement_status?:
    | 'not_started'
    | 'EXIT_OTP_VERIFIED'
    | 'EXIT_CHARGE_CALCULATED'
    | 'PAYMENT_PENDING'
    | 'PAYMENT_SUCCESSFUL'
    | 'CASH_SETTLED'
    | 'EXIT_COMPLETED';
  amount_already_paid?: number;
  final_parking_amount?: number;
  amount_due?: number;
  exit_settled_at?: string | null;
  exit_settlement_reference?: string | null;
  exit_settlement_method?: 'prepaid_covered' | 'online' | 'cash' | 'mixed' | null;
  created_at: string;
  updated_at: string;
};

export type BookingInsert = {
  id?: string;
  booking_reference: string;
  driver_user_id: string;
  listing_id: string;
  parking_space_id?: string | null;
  vehicle_id?: string | null;
  ev_charger_id?: string | null;
  requires_ev_charging?: boolean;
  start_datetime: string;
  end_datetime: string;
  vehicle_category: DbVehicleType;
  booking_duration_mode?: DbDurationMode;
  base_amount: number;
  ev_charging_amount?: number;
  service_fee_amount?: number;
  tax_amount?: number;
  total_amount: number;
  currency?: string;
  booking_status?: DbBookingStatus;
  payment_status?: DbPaymentStatus;
  payment_sub_status?: DbPaymentSubStatus;
  payment_method?: string | null;
  expires_at?: string | null;
};

export type BookingUpdate = {
  booking_status?: DbBookingStatus;
  payment_status?: DbPaymentStatus;
  payment_sub_status?: DbPaymentSubStatus;
  payment_method?: string | null;
  cancellation_reason?: string | null;
  expires_at?: string | null;
};

export type PaymentRow = {
  id: string;
  booking_id: string;
  driver_user_id: string;
  gateway_provider: DbGatewayProvider;
  order_id: string;
  payment_id: string | null;
  amount: number;
  currency: string;
  status: DbPaymentStatus;
  payment_method: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type PaymentTransactionRow = {
  id: string;
  payment_id: string;
  booking_id: string;
  webhook_event_id: string | null;
  provider: string;
  provider_reference: string | null;
  previous_status: string | null;
  new_status: string;
  amount: number;
  currency: string;
  notes: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};

export type PaymentWebhookEventRow = {
  id: string;
  provider: 'razorpay' | 'stripe' | 'custom_partner';
  event_id: string;
  event_type: string;
  order_id: string | null;
  provider_payment_id: string | null;
  signature_verified: boolean;
  payload_sha256: string;
  processing_status:
    | 'received'
    | 'processed'
    | 'ignored_duplicate'
    | 'rejected_signature'
    | 'rejected_mismatch'
    | 'failed';
  error_reason: string | null;
  raw_payload: Record<string, unknown>;
  processed_at: string | null;
  created_at: string;
};

export type RefundRow = {
  id: string;
  booking_id: string;
  payment_id: string | null;
  amount: number;
  currency: string;
  reason: string | null;
  refund_status: 'requested' | 'processing' | 'completed' | 'failed';
  gateway_refund_id: string | null;
  created_at: string;
  updated_at: string;
};

export type CommissionRuleRow = {
  id: string;
  rule_name: string;
  description: string;
  is_active: boolean;
  priority: number;
  city: string | null;
  locality: string | null;
  facility_type: DbFacilityType | null;
  vehicle_category: DbVehicleType | null;
  listing_id: string | null;
  business_profile_id: string | null;
  commission_percent: number;
  flat_fee: number;
  commission_payer: DbCommissionPayer;
  driver_share_percent: number;
  owner_share_percent: number;
  demand_multiplier: number;
  tax_percent: number;
  discount_percent: number;
  currency: string;
  effective_from: string;
  effective_until: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type OperatorCommissionAgreementRow = {
  id: string;
  owner_user_id: string;
  business_profile_id: string | null;
  settlement_model: DbSettlementModel;
  external_payment_partner: string | null;
  agreed_commission_percent: number | null;
  commission_payer: DbCommissionPayer | null;
  contract_reference: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type BookingFinancialBreakdownRow = {
  id: string;
  booking_id: string;
  commission_rule_id: string | null;
  operator_agreement_id: string | null;
  settlement_model: DbSettlementModel;
  commission_payer: DbCommissionPayer;
  commission_percent: number;
  demand_multiplier: number;
  base_parking_amount: number;
  ev_charging_amount: number;
  discount_amount: number;
  commission_pool_amount: number;
  driver_fee_amount: number;
  owner_commission_amount: number;
  tax_amount: number;
  gross_total_amount: number;
  net_owner_payout_amount: number;
  currency: string;
  created_at: string;
};

export type PayoutAccountRow = {
  id: string;
  user_id: string;
  business_profile_id: string | null;
  account_type: 'bank_account' | 'upi_id';
  account_holder_name: string;
  account_number_masked: string;
  ifsc_or_routing: string | null;
  bank_name: string | null;
  is_default: boolean;
  is_verified: boolean;
  created_at: string;
  updated_at: string;
};

export type PayoutAccountInsert = {
  id?: string;
  user_id: string;
  business_profile_id?: string | null;
  account_type?: 'bank_account' | 'upi_id';
  account_holder_name: string;
  account_number_masked: string;
  ifsc_or_routing?: string | null;
  bank_name?: string | null;
  is_default?: boolean;
  is_verified?: false;
};

export type PayoutAccountUpdate = {
  account_holder_name?: string;
  account_number_masked?: string;
  ifsc_or_routing?: string | null;
  bank_name?: string | null;
  is_default?: boolean;
};

export type PayoutRequestRow = {
  id: string;
  user_id: string;
  business_profile_id: string | null;
  payout_account_id: string;
  reference_id: string;
  amount: number;
  currency: string;
  payout_status: 'requested' | 'processing' | 'successful' | 'failed' | 'reversed';
  failure_reason: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type PayoutRequestInsert = {
  id?: string;
  user_id: string;
  business_profile_id?: string | null;
  payout_account_id: string;
  reference_id: string;
  amount: number;
  currency?: string;
  payout_status?: 'requested';
  failure_reason?: null;
  completed_at?: null;
};

export type CashCollectionLedgerRow = {
  id: string;
  booking_id: string;
  listing_id: string;
  owner_user_id: string;
  collected_amount: number;
  commission_due_amount: number;
  net_owner_cash: number;
  collection_status: 'pending_collection' | 'collected' | 'disputed' | 'settled';
  collector_user_id: string | null;
  collected_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type EvChargerRow = {
  id: string;
  listing_id: string;
  parking_space_id: string | null;
  charger_identifier: string;
  charger_type: DbEvChargerType;
  connector_type: DbEvConnectorType;
  max_power_kw: number;
  connector_count: number;
  operational_status: DbEvOperationalStatus;
  availability_status: DbEvAvailabilityStatus;
  hardware_integration_status: DbEvHardwareIntegrationStatus;
  last_status_updated_at: string;
  created_at: string;
  updated_at: string;
};

export type EvChargerInsert = {
  id?: string;
  listing_id: string;
  parking_space_id?: string | null;
  charger_identifier: string;
  charger_type: DbEvChargerType;
  connector_type: DbEvConnectorType;
  max_power_kw: number;
  connector_count?: number;
  operational_status?: DbEvOperationalStatus;
  availability_status?: DbEvAvailabilityStatus;
  hardware_integration_status?: DbEvHardwareIntegrationStatus;
};

export type EvChargerUpdate = {
  parking_space_id?: string | null;
  charger_identifier?: string;
  charger_type?: DbEvChargerType;
  connector_type?: DbEvConnectorType;
  max_power_kw?: number;
  connector_count?: number;
  operational_status?: DbEvOperationalStatus;
  availability_status?: DbEvAvailabilityStatus;
};

export type EvChargingTariffRow = {
  id: string;
  listing_id: string;
  ev_charger_id: string | null;
  billing_mode: DbEvBillingMode;
  rate_amount: number;
  currency: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type EvChargingSessionRow = {
  id: string;
  booking_id: string;
  listing_id: string;
  ev_charger_id: string;
  session_status: DbEvSessionStatus;
  reserved_start: string;
  reserved_end: string;
  estimated_kwh: number | null;
  meter_delivered_kwh: number | null;
  charging_amount: number;
  currency: string;
  external_session_ref: string | null;
  created_at: string;
  updated_at: string;
};

export type CreateAtomicBookingResultRow = {
  booking_id: string | null;
  booking_reference: string | null;
  booking_status: string;
  error_code: string | null;
  error_message: string | null;
};

export type CalculateBookingQuoteResultRow = {
  ok: boolean;
  error_code: string | null;
  error_message: string | null;
  currency: string;
  duration_hours: number;
  base_amount: number;
  ev_charging_amount: number;
  discount_amount: number;
  commission_pool_amount: number;
  driver_fee_amount: number;
  owner_commission_amount: number;
  tax_amount: number;
  total_amount: number;
  net_owner_payout_amount: number;
  commission_percent: number;
  commission_payer: DbCommissionPayer;
  settlement_model: DbSettlementModel;
  commission_rule_id: string | null;
  operator_agreement_id: string | null;
};

export type CancelUserBookingResultRow = {
  ok: boolean;
  booking_status: string | null;
  payment_status: string | null;
  error_code: string | null;
  error_message: string | null;
};

export type AttachEvChargerResultRow = {
  ok: boolean;
  ev_session_id: string | null;
  ev_charging_amount: number;
  total_amount: number;
  currency: string;
  error_code: string | null;
  error_message: string | null;
};

export type BusinessEnquiryRow = {
  id: string;
  contact_name: string;
  organization_name: string;
  work_email: string;
  phone: string | null;
  property_type: string;
  city: string;
  approximate_capacity: number | null;
  message: string | null;
  enquiry_status: DbEnquiryStatus;
  created_at: string;
};

export type BusinessEnquiryInsert = {
  id?: string;
  contact_name: string;
  organization_name: string;
  work_email: string;
  phone?: string | null;
  property_type: string;
  city: string;
  approximate_capacity?: number | null;
  message?: string | null;
  enquiry_status?: 'new';
};

export type PlatformSettingRow = {
  id: string;
  setting_key: string;
  setting_value: Record<string, unknown>;
  description: string | null;
  is_public: boolean;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type FeatureFlagRow = {
  feature_key: string;
  feature_name: string;
  description: string;
  is_enabled: boolean;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type FeatureFlagInsert = {
  feature_key: string;
  feature_name: string;
  description?: string;
  is_enabled?: boolean;
  updated_by?: string | null;
};

export type FeatureFlagUpdate = {
  feature_name?: string;
  description?: string;
  is_enabled?: boolean;
  updated_by?: string | null;
};

export type PublicParkingDiscoveryRow = {
  listing_id: string;
  property_id: string;
  title: string;
  description: string;
  parking_category: string;
  covered: boolean;
  total_capacity: number;
  property_type: string;
  country: string;
  state: string;
  city: string;
  locality: string;
  landmark: string | null;
  parking_entrance_description: string | null;
  latitude: number | null;
  longitude: number | null;
  location_confirmed: boolean;
  created_at: string;
  facilities: string[];
  has_ev_charging: boolean;
  ev_charger_count: number;
  available_ev_charger_count: number;
  max_ev_power_kw: number | null;
  ev_connector_types: string[];
  hourly_base_rate: number | null;
  daily_base_rate: number | null;
  currency: string;
};

export type NearbyListingResultRow = {
  listing_id: string;
  property_id: string;
  title: string;
  description: string;
  parking_category: string;
  covered: boolean;
  total_capacity: number;
  property_type: string;
  country: string;
  state: string;
  city: string;
  locality: string;
  landmark: string | null;
  parking_entrance_description: string | null;
  latitude: number | null;
  longitude: number | null;
  location_confirmed: boolean;
  distance_km: number | null;
  facilities: string[];
  has_ev_charging: boolean;
  ev_charger_count: number;
  available_ev_charger_count: number;
  max_ev_power_kw: number | null;
  ev_connector_types: string[];
  hourly_base_rate: number | null;
  daily_base_rate: number | null;
  currency: string;
};

export type OperatorStaffMembershipRow = {
  id: string;
  business_profile_id: string;
  owner_user_id: string;
  staff_user_id: string | null;
  invited_email: string;
  staff_name: string;
  role_label: string;
  status: DbOperatorStaffStatus;
  created_by: string | null;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
};

export type OperatorStaffMembershipInsert = {
  id?: string;
  business_profile_id: string;
  owner_user_id: string;
  staff_user_id?: string | null;
  invited_email: string;
  staff_name?: string;
  role_label?: string;
  status?: 'invited' | 'active' | 'suspended' | 'revoked';
  created_by?: string | null;
};

export type OperatorStaffMembershipUpdate = {
  staff_name?: string;
  role_label?: string;
  status?: DbOperatorStaffStatus;
  revoked_at?: string | null;
};

export type OperatorStaffFacilityPermissionRow = {
  id: string;
  membership_id: string;
  listing_id: string;
  permissions: DbFacilityPermission[];
  granted_by: string | null;
  created_at: string;
  updated_at: string;
};

export type OperatorStaffFacilityPermissionInsert = {
  id?: string;
  membership_id: string;
  listing_id: string;
  permissions: DbFacilityPermission[];
  granted_by?: string | null;
};

export type OperatorStaffFacilityPermissionUpdate = {
  permissions?: DbFacilityPermission[];
  granted_by?: string | null;
};

export type FacilityComplaintRow = {
  id: string;
  complaint_reference: string;
  listing_id: string;
  booking_id: string | null;
  submitted_by_user_id: string | null;
  submitted_by_role: DbComplaintActorRole;
  category: DbComplaintCategory;
  subject: string;
  description: string;
  evidence_paths: string[];
  status: DbComplaintStatus;
  resolution_notes: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
};

export type FacilityComplaintInsert = {
  id?: string;
  complaint_reference: string;
  listing_id: string;
  booking_id?: string | null;
  submitted_by_user_id?: string | null;
  submitted_by_role?: DbComplaintActorRole;
  category: DbComplaintCategory;
  subject: string;
  description: string;
  evidence_paths?: string[];
  status?: 'submitted';
};

export type FacilityComplaintUpdate = {
  status?: DbComplaintStatus;
  evidence_paths?: string[];
  resolution_notes?: string | null;
};

export type FacilityComplaintResponseRow = {
  id: string;
  complaint_id: string;
  responder_user_id: string;
  responder_role: DbComplaintActorRole;
  message: string;
  attachment_paths: string[];
  created_at: string;
};

export type FacilityComplaintResponseInsert = {
  id?: string;
  complaint_id: string;
  responder_user_id: string;
  responder_role: DbComplaintActorRole;
  message: string;
  attachment_paths?: string[];
};

export type ManualBypassAuditRow = {
  audit_id: string;
  booking_id: string | null;
  facility_id: string;
  vehicle_registration: string;
  coupon_reference: string;
  staff_user_id: string;
  gatekeeper_id?: string | null;
  action_type: 'entry' | 'exit';
  reason_category:
    | 'phone_unavailable'
    | 'otp_not_received'
    | 'network_failure'
    | 'service_failure'
    | 'device_malfunction'
    | 'other';
  written_explanation: string | null;
  automated_verification_result: 'verified' | 'rejected' | 'requires_review';
  business_partner_flagged: boolean;
  central_admin_flagged: boolean;
  investigation_status: 'pending' | 'investigated' | 'resolved';
  investigation_notes: string | null;
  created_at: string;
};

export type BusinessPayoutSettingRow = {
  setting_id: string;
  partner_id: string;
  agreed_commission_pct: number;
  gross_booking_revenue: number;
  spotza_commission_total: number;
  refund_deductions: number;
  net_payable: number;
  payout_status: 'pending_approval' | 'approved' | 'disbursed';
  admin_approved: boolean;
  approved_at: string | null;
  updated_at: string;
};

export type RefundRequestRow = {
  refund_id: string;
  booking_id: string;
  user_id: string;
  requested_amount: number;
  cancellation_reason: string;
  refund_status:
    | 'refund_requested'
    | 'admin_review'
    | 'admin_approved'
    | 'admin_rejected'
    | 'refund_initiated'
    | 'refund_completed'
    | 'refund_failed';
  admin_rejection_reason: string | null;
  target_resolution_deadline: string;
  resolved_at: string | null;
  gateway_transaction_id: string | null;
  created_at: string;
};

export type AdminAccountRow = {
  id: string;
  user_id: string;
  admin_email: string;
  full_name: string;
  tier: string;
  status: 'invited' | 'active' | 'suspended' | 'revoked';
  is_bootstrap_founder: boolean;
  department: string | null;
  notes: string | null;
  session_version: number;
  can_delegate: boolean;
  max_delegable_tier: string | null;
  delegation_scope_limit: Record<string, unknown>;
  invited_by: string | null;
  created_by: string | null;
  approved_by: string | null;
  suspended_by: string | null;
  suspended_at: string | null;
  suspension_reason: string | null;
  revoked_by: string | null;
  revoked_at: string | null;
  revocation_reason: string | null;
  last_activated_at: string | null;
  created_at: string;
  updated_at: string;
};

export type AdminPermissionAssignmentRow = {
  id: string;
  admin_account_id: string;
  module_key: string;
  allowed_actions: string[];
  scope_type: string;
  scope_values: string[];
  can_delegate: boolean;
  delegatable_actions: string[];
  granted_by: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type AdminBootstrapStateRow = {
  id: number;
  is_completed: boolean;
  principal_admin_account_id: string | null;
  principal_admin_user_id: string | null;
  completed_at: string | null;
  bootstrap_method: string | null;
  created_at: string;
};

export type AdminAuditLogRow = {
  id: string;
  actor_admin_id: string | null;
  actor_user_id: string | null;
  actor_email: string | null;
  actor_tier: string | null;
  action_type: string;
  target_admin_id: string | null;
  target_user_id: string | null;
  target_email: string | null;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  reason: string | null;
  request_context: Record<string, unknown>;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: ProfileInsert;
        Update: ProfileUpdate;
        Relationships: [];
      };
      user_roles: {
        Row: UserRoleRow;
        Insert: UserRoleInsert;
        Update: Record<string, never>;
        Relationships: [];
      };
      vehicles: {
        Row: VehicleRow;
        Insert: VehicleInsert;
        Update: VehicleUpdate;
        Relationships: [];
      };
      business_profiles: {
        Row: BusinessProfileRow;
        Insert: BusinessProfileInsert;
        Update: BusinessProfileUpdate;
        Relationships: [];
      };
      parking_properties: {
        Row: ParkingPropertyRow;
        Insert: ParkingPropertyInsert;
        Update: ParkingPropertyUpdate;
        Relationships: [];
      };
      parking_listings: {
        Row: ParkingListingRow;
        Insert: ParkingListingInsert;
        Update: ParkingListingUpdate;
        Relationships: [];
      };
      parking_spaces: {
        Row: ParkingSpaceRow;
        Insert: ParkingSpaceInsert;
        Update: ParkingSpaceUpdate;
        Relationships: [];
      };
      parking_facilities: {
        Row: ParkingFacilityRow;
        Insert: ParkingFacilityInsert;
        Update: Record<string, never>;
        Relationships: [];
      };
      parking_pricing: {
        Row: ParkingPricingRow;
        Insert: ParkingPricingInsert;
        Update: ParkingPricingUpdate;
        Relationships: [];
      };
      parking_images: {
        Row: ParkingImageRow;
        Insert: ParkingImageInsert;
        Update: {
          image_url?: string | null;
          display_order?: number;
        };
        Relationships: [];
      };
      parking_availability: {
        Row: ParkingAvailabilityRow;
        Insert: ParkingAvailabilityInsert;
        Update: ParkingAvailabilityUpdate;
        Relationships: [];
      };
      parking_blocked_dates: {
        Row: ParkingBlockedDateRow;
        Insert: ParkingBlockedDateInsert;
        Update: Record<string, never>;
        Relationships: [];
      };
      saved_parking: {
        Row: SavedParkingRow;
        Insert: SavedParkingInsert;
        Update: Record<string, never>;
        Relationships: [];
      };
      booking_holds: {
        Row: BookingHoldRow;
        Insert: Partial<BookingHoldRow>;
        Update: Partial<BookingHoldRow>;
        Relationships: [];
      };
      bookings: {
        Row: BookingRow;
        Insert: BookingInsert;
        Update: BookingUpdate;
        Relationships: [];
      };
      payments: {
        Row: PaymentRow;
        Insert: Partial<PaymentRow>;
        Update: Partial<PaymentRow>;
        Relationships: [];
      };
      payment_webhook_events: {
        Row: PaymentWebhookEventRow;
        Insert: Partial<PaymentWebhookEventRow>;
        Update: Partial<PaymentWebhookEventRow>;
        Relationships: [];
      };
      payment_transactions: {
        Row: PaymentTransactionRow;
        Insert: Partial<PaymentTransactionRow>;
        Update: Record<string, never>;
        Relationships: [];
      };
      refunds: {
        Row: RefundRow;
        Insert: Partial<RefundRow>;
        Update: Partial<RefundRow>;
        Relationships: [];
      };
      commission_rules: {
        Row: CommissionRuleRow;
        Insert: Partial<CommissionRuleRow>;
        Update: Partial<CommissionRuleRow>;
        Relationships: [];
      };
      operator_commission_agreements: {
        Row: OperatorCommissionAgreementRow;
        Insert: Partial<OperatorCommissionAgreementRow>;
        Update: Partial<OperatorCommissionAgreementRow>;
        Relationships: [];
      };
      booking_financial_breakdowns: {
        Row: BookingFinancialBreakdownRow;
        Insert: Partial<BookingFinancialBreakdownRow>;
        Update: Record<string, never>;
        Relationships: [];
      };
      payout_accounts: {
        Row: PayoutAccountRow;
        Insert: PayoutAccountInsert;
        Update: PayoutAccountUpdate;
        Relationships: [];
      };
      payout_requests: {
        Row: PayoutRequestRow;
        Insert: PayoutRequestInsert;
        Update: Partial<PayoutRequestRow>;
        Relationships: [];
      };
      cash_collection_ledger: {
        Row: CashCollectionLedgerRow;
        Insert: Partial<CashCollectionLedgerRow>;
        Update: Partial<CashCollectionLedgerRow>;
        Relationships: [];
      };
      ev_chargers: {
        Row: EvChargerRow;
        Insert: EvChargerInsert;
        Update: EvChargerUpdate;
        Relationships: [];
      };
      ev_charging_tariffs: {
        Row: EvChargingTariffRow;
        Insert: Partial<EvChargingTariffRow>;
        Update: Partial<EvChargingTariffRow>;
        Relationships: [];
      };
      ev_charging_sessions: {
        Row: EvChargingSessionRow;
        Insert: Partial<EvChargingSessionRow>;
        Update: Partial<EvChargingSessionRow>;
        Relationships: [];
      };
      business_enquiries: {
        Row: BusinessEnquiryRow;
        Insert: BusinessEnquiryInsert;
        Update: Record<string, never>;
        Relationships: [];
      };
      platform_settings: {
        Row: PlatformSettingRow;
        Insert: {
          setting_key: string;
          setting_value: Record<string, unknown>;
          description?: string | null;
          is_public?: boolean;
          updated_by?: string | null;
        };
        Update: {
          setting_value?: Record<string, unknown>;
          description?: string | null;
          is_public?: boolean;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      feature_flags: {
        Row: FeatureFlagRow;
        Insert: FeatureFlagInsert;
        Update: FeatureFlagUpdate;
        Relationships: [];
      };
      operator_staff_memberships: {
        Row: OperatorStaffMembershipRow;
        Insert: OperatorStaffMembershipInsert;
        Update: OperatorStaffMembershipUpdate;
        Relationships: [];
      };
      operator_staff_facility_permissions: {
        Row: OperatorStaffFacilityPermissionRow;
        Insert: OperatorStaffFacilityPermissionInsert;
        Update: OperatorStaffFacilityPermissionUpdate;
        Relationships: [];
      };
      facility_complaints: {
        Row: FacilityComplaintRow;
        Insert: FacilityComplaintInsert;
        Update: FacilityComplaintUpdate;
        Relationships: [];
      };
      facility_complaint_responses: {
        Row: FacilityComplaintResponseRow;
        Insert: FacilityComplaintResponseInsert;
        Update: Record<string, never>;
        Relationships: [];
      };
      admin_accounts: {
        Row: AdminAccountRow;
        Insert: Partial<AdminAccountRow>;
        Update: Partial<AdminAccountRow>;
        Relationships: [];
      };
      admin_permission_assignments: {
        Row: AdminPermissionAssignmentRow;
        Insert: Partial<AdminPermissionAssignmentRow>;
        Update: Partial<AdminPermissionAssignmentRow>;
        Relationships: [];
      };
      admin_bootstrap_state: {
        Row: AdminBootstrapStateRow;
        Insert: Partial<AdminBootstrapStateRow>;
        Update: Partial<AdminBootstrapStateRow>;
        Relationships: [];
      };
      admin_audit_logs: {
        Row: AdminAuditLogRow;
        Insert: Partial<AdminAuditLogRow>;
        Update: Record<string, never>;
        Relationships: [];
      };
      manual_bypass_audits: {
        Row: ManualBypassAuditRow;
        Insert: Partial<ManualBypassAuditRow>;
        Update: Partial<ManualBypassAuditRow>;
        Relationships: [];
      };
      business_payout_settings: {
        Row: BusinessPayoutSettingRow;
        Insert: Partial<BusinessPayoutSettingRow>;
        Update: Partial<BusinessPayoutSettingRow>;
        Relationships: [];
      };
      refund_requests: {
        Row: RefundRequestRow;
        Insert: Partial<RefundRequestRow>;
        Update: Partial<RefundRequestRow>;
        Relationships: [];
      };
    };
    Views: {
      public_parking_discovery: {
        Row: PublicParkingDiscoveryRow;
        Relationships: [];
      };
    };
    Functions: {
      calculate_distance_km: {
        Args: {
          lat1: number | null;
          lon1: number | null;
          lat2: number | null;
          lon2: number | null;
        };
        Returns: number | null;
      };
      search_nearby_listings: {
        Args: {
          search_lat?: number | null;
          search_lng?: number | null;
          radius_km?: number;
          target_city?: string | null;
          target_locality?: string | null;
          limit_count?: number;
          require_ev_charging?: boolean;
          require_available_ev_charger?: boolean;
        };
        Returns: NearbyListingResultRow[];
      };
      is_feature_enabled: {
        Args: {
          target_feature_key: string;
        };
        Returns: boolean;
      };
      get_peak_simultaneous_occupancy: {
        Args: {
          p_listing_id: string;
          p_start_datetime: string;
          p_end_datetime: string;
          p_exclude_booking_id?: string | null;
        };
        Returns: number;
      };
      calculate_booking_quote: {
        Args: {
          p_listing_id: string;
          p_vehicle_category: string;
          p_duration_mode: string;
          p_start_datetime: string;
          p_end_datetime: string;
          p_ev_charging_amount?: number;
        };
        Returns: CalculateBookingQuoteResultRow[];
      };
      create_atomic_booking: {
        Args: {
          p_driver_user_id: string;
          p_listing_id: string;
          p_parking_space_id: string | null;
          p_vehicle_id: string | null;
          p_start_datetime: string;
          p_end_datetime: string;
          p_vehicle_category: string;
          p_duration_mode: string;
          p_base_amount: number;
          p_service_fee_amount: number;
          p_tax_amount: number;
          p_total_amount: number;
          p_booking_reference: string;
        };
        Returns: CreateAtomicBookingResultRow[];
      };
      cancel_user_booking: {
        Args: {
          p_booking_id: string;
          p_reason?: string | null;
        };
        Returns: CancelUserBookingResultRow[];
      };
      attach_ev_charger_to_booking: {
        Args: {
          p_booking_id: string;
          p_ev_charger_id: string;
          p_estimated_kwh?: number | null;
        };
        Returns: AttachEvChargerResultRow[];
      };
      has_facility_permission: {
        Args: {
          target_listing_id: string;
          required_permission?: string;
        };
        Returns: boolean;
      };
      has_any_facility_permission: {
        Args: {
          target_listing_id: string;
        };
        Returns: boolean;
      };
      upsert_listing_pricing_rate: {
        Args: {
          p_listing_id: string;
          p_vehicle_category: string;
          p_pricing_unit: string;
          p_amount: number;
          p_currency?: string;
          p_minimum_duration?: number;
          p_maximum_duration?: number | null;
          p_effective_from?: string;
          p_effective_until?: string | null;
        };
        Returns: ParkingPricingRow;
      };
      accept_staff_invitation: {
        Args: {
          p_membership_id: string;
        };
        Returns: OperatorStaffMembershipRow;
      };
      get_my_admin_iam_context: {
        Args: Record<string, never>;
        Returns: Record<string, unknown>;
      };
      set_admin_account_status: {
        Args: {
          p_target_admin_id: string;
          p_new_status: string;
          p_reason: string;
        };
        Returns: AdminAccountRow;
      };
      update_admin_permissions_and_delegation: {
        Args: {
          p_target_admin_id: string;
          p_new_tier?: string | null;
          p_can_delegate?: boolean | null;
          p_max_delegable_tier?: string | null;
          p_assignments?: unknown;
          p_reason?: string;
        };
        Returns: AdminAccountRow;
      };
      confirm_pay_at_facility: {
        Args: {
          p_booking_id: string;
        };
        Returns: {
          ok: boolean;
          booking_status: string | null;
          payment_status: string | null;
          cash_payment_status: string | null;
          entry_otp: string | null;
          exit_otp: string | null;
          error_code: string | null;
          error_message: string | null;
        }[];
      };
      verify_gate_otp: {
        Args: {
          p_booking_id: string;
          p_action_type: 'entry' | 'exit';
          p_otp: string;
        };
        Returns: {
          ok: boolean;
          booking_status: string | null;
          chargeable_overtime_minutes: number;
          extra_time_charge: number;
          verified_at: string | null;
          error_code: string | null;
          error_message: string | null;
        }[];
      };
      perform_manual_gate_bypass: {
        Args: {
          p_booking_id: string;
          p_action_type: 'entry' | 'exit';
          p_vehicle_registration: string;
          p_coupon_reference: string;
          p_reason_category: string;
          p_written_explanation?: string | null;
        };
        Returns: {
          ok: boolean;
          audit_id: string | null;
          automated_verification_result: string;
          booking_status: string | null;
          extra_time_charge: number;
          error_code: string | null;
          error_message: string | null;
        }[];
      };
      mark_cash_payment_collected: {
        Args: {
          p_booking_id: string;
        };
        Returns: {
          ok: boolean;
          payment_status: string | null;
          cash_payment_status: string | null;
          error_code: string | null;
          error_message: string | null;
        }[];
      };
      admin_review_listing: {
        Args: {
          p_listing_id: string;
          p_decision: 'approve' | 'reject' | 'suspend';
          p_notes?: string | null;
        };
        Returns: {
          ok: boolean;
          status: string | null;
          error_code: string | null;
          error_message: string | null;
        }[];
      };
      admin_review_refund_request: {
        Args: {
          p_refund_id: string;
          p_decision: 'approve' | 'reject' | 'complete';
          p_rejection_reason?: string | null;
        };
        Returns: {
          ok: boolean;
          refund_status: string | null;
          error_code: string | null;
          error_message: string | null;
        }[];
      };
      process_payment_webhook_event: {
        Args: {
          p_provider: string;
          p_event_id: string;
          p_event_type: string;
          p_order_id: string;
          p_provider_payment_id: string | null;
          p_target_payment_status: string;
          p_amount: number;
          p_currency: string;
          p_signature_verified: boolean;
          p_payload_sha256: string;
          p_raw_payload: Record<string, unknown>;
        };
        Returns: {
          ok: boolean;
          processing_status: string;
          booking_id: string | null;
          error_code: string | null;
          error_message: string | null;
        }[];
      };
      assign_booking_gate_otps: {
        Args: {
          p_booking_id: string;
        };
        Returns: {
          entry_otp: string;
          exit_otp: string;
        }[];
      };
    };
  };
};
