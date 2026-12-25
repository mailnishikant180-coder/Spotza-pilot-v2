import type { BusinessEnquiryInsert } from '@/src/types/database';
import {
  createValidationError,
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

export interface BusinessEnquiryInput {
  contactName: string;
  organizationName: string;
  workEmail: string;
  phone?: string;
  propertyType: string;
  city: string;
  approximateCapacity?: number;
  message?: string;
}

export interface EnquirySubmissionReceipt {
  submitted: true;
  city: string;
  organizationName: string;
}

/**
 * Submits a write-only business partnership enquiry to `business_enquiries`.
 * Does not call `.select()` after insert because enquiry records are private
 * and non-readable to public or non-admin users via RLS.
 */
export async function submitBusinessEnquiry(
  input: BusinessEnquiryInput
): Promise<ServiceResult<EnquirySubmissionReceipt>> {
  if (
    !input.contactName.trim() ||
    !input.organizationName.trim() ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.workEmail.trim()) ||
    !input.propertyType.trim() ||
    !input.city.trim()
  ) {
    return createValidationError(
      'Contact name, organization name, valid work email, property type, and city are required.'
    );
  }

  if (
    input.approximateCapacity !== undefined &&
    (!Number.isFinite(input.approximateCapacity) ||
      input.approximateCapacity < 1)
  ) {
    return createValidationError(
      'Approximate parking capacity must be at least 1.'
    );
  }

  const resolved = resolveConfiguredClient<EnquirySubmissionReceipt>();
  if (!resolved.ready) return resolved.failure;

  const row: BusinessEnquiryInsert = {
    contact_name: input.contactName.trim(),
    organization_name: input.organizationName.trim(),
    work_email: input.workEmail.trim().toLowerCase(),
    phone: input.phone?.trim() || null,
    property_type: input.propertyType.trim(),
    city: input.city.trim(),
    approximate_capacity: input.approximateCapacity ?? null,
    message: input.message?.trim() || null,
    enquiry_status: 'new',
  };

  const { error } = await resolved.client
    .from('business_enquiries')
    .insert(row);

  if (error) {
    return mapSupabaseError(error, 'Failed to submit business enquiry.');
  }

  return okResult({
    submitted: true,
    city: row.city,
    organizationName: row.organization_name,
  });
}
