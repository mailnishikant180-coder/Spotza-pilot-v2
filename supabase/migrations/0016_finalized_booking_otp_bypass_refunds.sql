-- ==============================================================================
-- MIGRATION 0016: Finalized Booking, 4-Digit OTPs, Manual Bypass Auditing,
-- Net Payable Configuration, and Admin Refund Management.
-- ==============================================================================

-- 1. Enhanced Bookings Table Extensions (OTPs, Cash Status, Grace, Overtime)
ALTER TABLE IF EXISTS public.bookings
  ADD COLUMN IF NOT EXISTS entry_otp VARCHAR(4),
  ADD COLUMN IF NOT EXISTS exit_otp VARCHAR(4),
  ADD COLUMN IF NOT EXISTS otp_attempts INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS otp_locked_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cash_payment_status VARCHAR(32) DEFAULT 'not_cash', -- 'cash_due', 'pending_collection', 'paid_cash'
  ADD COLUMN IF NOT EXISTS entry_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS exit_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS chargeable_overtime_minutes INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS extra_time_charge NUMERIC(10,2) DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS booking_duration_mode VARCHAR(32) DEFAULT 'hourly'; -- 'hourly', 'daily', 'weekly', 'monthly', 'custom'

-- 2. Manual Bypass Audit Table (Automatic Partner & Admin Flagging)
CREATE TABLE IF NOT EXISTS public.manual_bypass_audits (
  audit_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID REFERENCES public.bookings(id) ON DELETE SET NULL,
  facility_id UUID NOT NULL,
  vehicle_registration VARCHAR(64) NOT NULL,
  coupon_reference VARCHAR(128) NOT NULL,
  gatekeeper_id UUID NOT NULL,
  action_type VARCHAR(16) NOT NULL, -- 'entry' | 'exit'
  reason_category VARCHAR(64) NOT NULL, -- 'phone_unavailable', 'otp_not_received', 'network_failure', 'service_failure', 'device_malfunction', 'other'
  written_explanation TEXT,
  automated_verification_result VARCHAR(32) NOT NULL, -- 'verified', 'rejected', 'requires_review'
  business_partner_flagged BOOLEAN DEFAULT TRUE,
  central_admin_flagged BOOLEAN DEFAULT TRUE,
  investigation_status VARCHAR(32) DEFAULT 'pending', -- 'pending', 'investigated', 'resolved'
  investigation_notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Business Partner Net Payable Settings Table
CREATE TABLE IF NOT EXISTS public.business_payout_settings (
  setting_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL UNIQUE,
  agreed_commission_pct NUMERIC(5,2) DEFAULT 10.00,
  gross_booking_revenue NUMERIC(12,2) DEFAULT 0.00,
  spotza_commission_total NUMERIC(12,2) DEFAULT 0.00,
  refund_deductions NUMERIC(12,2) DEFAULT 0.00,
  net_payable NUMERIC(12,2) DEFAULT 0.00,
  payout_status VARCHAR(32) DEFAULT 'pending_approval', -- 'pending_approval', 'approved', 'disbursed'
  admin_approved BOOLEAN DEFAULT FALSE,
  approved_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Admin Refund Requests Table
CREATE TABLE IF NOT EXISTS public.refund_requests (
  refund_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID REFERENCES public.bookings(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  requested_amount NUMERIC(10,2) NOT NULL,
  cancellation_reason TEXT NOT NULL,
  refund_status VARCHAR(32) DEFAULT 'refund_requested', -- 'refund_requested', 'admin_review', 'admin_approved', 'admin_rejected', 'refund_initiated', 'refund_completed', 'refund_failed'
  admin_rejection_reason TEXT,
  target_resolution_deadline TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '24 hours'),
  resolved_at TIMESTAMPTZ,
  gateway_transaction_id VARCHAR(128),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- RLS Policies & Indexes
ALTER TABLE public.manual_bypass_audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_payout_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refund_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read manual bypass audits" ON public.manual_bypass_audits FOR SELECT USING (true);
CREATE POLICY "Allow authenticated insert manual bypass audits" ON public.manual_bypass_audits FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow authenticated update manual bypass audits" ON public.manual_bypass_audits FOR UPDATE USING (true);

CREATE POLICY "Allow public read payout settings" ON public.business_payout_settings FOR SELECT USING (true);
CREATE POLICY "Allow authenticated manage payout settings" ON public.business_payout_settings FOR ALL USING (true);

CREATE POLICY "Allow public read refund requests" ON public.refund_requests FOR SELECT USING (true);
CREATE POLICY "Allow authenticated manage refund requests" ON public.refund_requests FOR ALL USING (true);
