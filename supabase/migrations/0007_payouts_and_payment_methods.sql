-- =============================================================================
-- SPOTZA — Structure 13: Customer Payment Selection & Owner/Partner Earnings, Payouts & Cash Collection
-- Run AFTER 0006_marketplace_and_booking_schema.sql.
--
-- Why this migration is needed:
-- 1. Adds `payment_method` and `cash_collected_at` tracking to `bookings`.
-- 2. Creates `payout_accounts` for owners & business partners to securely manage bank/UPI destinations.
-- 3. Creates `payout_requests` for withdrawal requests and status lifecycle tracking.
-- 4. Creates `cash_collection_ledger` for auditable operator cash collections and SPOTZA commissions.
-- =============================================================================

-- 1. Upgrade `public.bookings` with payment method and cash collection references
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'upi'
    CHECK (payment_method IN ('upi', 'credit_card', 'debit_card', 'net_banking', 'wallet', 'cash')),
  ADD COLUMN IF NOT EXISTS payment_sub_status TEXT DEFAULT 'pending'
    CHECK (payment_sub_status IN ('pending', 'processing', 'verified', 'failed', 'pending_collection', 'collected')),
  ADD COLUMN IF NOT EXISTS cash_collected_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cash_collector_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

-- 2. Payout Accounts (Bank accounts & UPI IDs for Owners / Business Partners)
CREATE TABLE IF NOT EXISTS public.payout_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  business_profile_id UUID REFERENCES public.business_profiles(id) ON DELETE SET NULL,
  account_type TEXT NOT NULL DEFAULT 'bank_account'
    CHECK (account_type IN ('bank_account', 'upi_id')),
  account_holder_name TEXT NOT NULL,
  account_number_masked TEXT NOT NULL, -- e.g. "•••• 4589" or "user@okhdfcbank"
  ifsc_or_routing TEXT,
  bank_name TEXT,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_payout_accounts_one_default_per_user
  ON public.payout_accounts (user_id)
  WHERE is_default = TRUE;

CREATE INDEX IF NOT EXISTS idx_payout_accounts_user_id
  ON public.payout_accounts (user_id);

ALTER TABLE public.payout_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payout_accounts_select_own_or_admin" ON public.payout_accounts;
CREATE POLICY "payout_accounts_select_own_or_admin"
  ON public.payout_accounts FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "payout_accounts_insert_own" ON public.payout_accounts;
CREATE POLICY "payout_accounts_insert_own"
  ON public.payout_accounts FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "payout_accounts_update_own_or_admin" ON public.payout_accounts;
CREATE POLICY "payout_accounts_update_own_or_admin"
  ON public.payout_accounts FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "payout_accounts_delete_own_or_admin" ON public.payout_accounts;
CREATE POLICY "payout_accounts_delete_own_or_admin"
  ON public.payout_accounts FOR DELETE
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP TRIGGER IF EXISTS trg_payout_accounts_updated_at ON public.payout_accounts;
CREATE TRIGGER trg_payout_accounts_updated_at
  BEFORE UPDATE ON public.payout_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 3. Payout Requests (Owner Withdrawals)
CREATE TABLE IF NOT EXISTS public.payout_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  business_profile_id UUID REFERENCES public.business_profiles(id) ON DELETE SET NULL,
  payout_account_id UUID NOT NULL REFERENCES public.payout_accounts(id) ON DELETE RESTRICT,
  reference_id TEXT NOT NULL UNIQUE,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  payout_status TEXT NOT NULL DEFAULT 'requested'
    CHECK (payout_status IN ('requested', 'processing', 'successful', 'failed', 'reversed')),
  failure_reason TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payout_requests_user_id
  ON public.payout_requests (user_id);

CREATE INDEX IF NOT EXISTS idx_payout_requests_status
  ON public.payout_requests (payout_status);

ALTER TABLE public.payout_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payout_requests_select_own_or_admin" ON public.payout_requests;
CREATE POLICY "payout_requests_select_own_or_admin"
  ON public.payout_requests FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "payout_requests_insert_own" ON public.payout_requests;
CREATE POLICY "payout_requests_insert_own"
  ON public.payout_requests FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "payout_requests_update_admin_only" ON public.payout_requests;
CREATE POLICY "payout_requests_update_admin_only"
  ON public.payout_requests FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP TRIGGER IF EXISTS trg_payout_requests_updated_at ON public.payout_requests;
CREATE TRIGGER trg_payout_requests_updated_at
  BEFORE UPDATE ON public.payout_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 4. Cash Collection Ledger (Cash on Arrival Reconciliation)
CREATE TABLE IF NOT EXISTS public.cash_collection_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  listing_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE RESTRICT,
  owner_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  collected_amount NUMERIC(10, 2) NOT NULL CHECK (collected_amount > 0),
  commission_due_amount NUMERIC(10, 2) NOT NULL CHECK (commission_due_amount >= 0),
  net_owner_cash NUMERIC(10, 2) NOT NULL CHECK (net_owner_cash >= 0),
  collection_status TEXT NOT NULL DEFAULT 'pending_collection'
    CHECK (collection_status IN ('pending_collection', 'collected', 'disputed', 'settled')),
  collector_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  collected_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_cash_ledger_booking UNIQUE (booking_id)
);

CREATE INDEX IF NOT EXISTS idx_cash_ledger_owner
  ON public.cash_collection_ledger (owner_user_id);

CREATE INDEX IF NOT EXISTS idx_cash_ledger_status
  ON public.cash_collection_ledger (collection_status);

ALTER TABLE public.cash_collection_ledger ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cash_ledger_select_owner_or_admin" ON public.cash_collection_ledger;
CREATE POLICY "cash_ledger_select_owner_or_admin"
  ON public.cash_collection_ledger FOR SELECT
  TO authenticated
  USING (owner_user_id = auth.uid() OR public.owns_listing(listing_id) OR public.is_admin());

DROP POLICY IF EXISTS "cash_ledger_manage_owner_or_admin" ON public.cash_collection_ledger;
CREATE POLICY "cash_ledger_manage_owner_or_admin"
  ON public.cash_collection_ledger FOR ALL
  TO authenticated
  USING (owner_user_id = auth.uid() OR public.owns_listing(listing_id) OR public.is_admin())
  WITH CHECK (owner_user_id = auth.uid() OR public.owns_listing(listing_id) OR public.is_admin());

DROP TRIGGER IF EXISTS trg_cash_ledger_updated_at ON public.cash_collection_ledger;
CREATE TRIGGER trg_cash_ledger_updated_at
  BEFORE UPDATE ON public.cash_collection_ledger
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();
