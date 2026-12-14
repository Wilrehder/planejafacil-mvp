-- Migration 46: Colunas extras, constraints de store_purchasing e tabela factory_purchase_orders
ALTER TABLE public.store_commercial_settings
  ADD COLUMN IF NOT EXISTS manager_commission_tiers JSONB;

ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS secondary_phone TEXT,
  ADD COLUMN IF NOT EXISTS profession TEXT,
  ADD COLUMN IF NOT EXISTS spouse_name TEXT,
  ADD COLUMN IF NOT EXISTS spouse_birth_date DATE,
  ADD COLUMN IF NOT EXISTS address_reference TEXT,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_leads_deleted_at ON public.leads (deleted_at) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_orders_deleted_at ON public.orders (tenant_id, deleted_at) WHERE deleted_at IS NULL;

ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE public.users ADD CONSTRAINT users_role_check CHECK (
  (role)::text = ANY (ARRAY[
    'platform_admin'::text,
    'store_owner'::text,
    'store_manager'::text,
    'store_operator'::text,
    'store_after_sales'::text,
    'store_hr'::text,
    'store_projects'::text,
    'store_purchasing'::text,
    'store_assembler'::text,
    'consumer'::text
  ])
);

ALTER TABLE public.store_members DROP CONSTRAINT IF EXISTS store_members_role_check;
ALTER TABLE public.store_members ADD CONSTRAINT store_members_role_check CHECK (
  (role)::text = ANY (ARRAY[
    'platform_admin'::text,
    'store_owner'::text,
    'store_manager'::text,
    'store_operator'::text,
    'store_after_sales'::text,
    'store_hr'::text,
    'store_projects'::text,
    'store_purchasing'::text,
    'store_assembler'::text
  ])
);

CREATE TABLE IF NOT EXISTS public.factory_purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  order_number TEXT,
  environment_name TEXT NOT NULL,
  supplier_name TEXT NOT NULL,
  factory_order_number TEXT NOT NULL,
  sub_orders JSONB NOT NULL DEFAULT '[]'::jsonb,
  factory_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
  payment_method TEXT,
  payment_institution TEXT,
  payment_term_days INTEGER NOT NULL DEFAULT 0,
  expected_delivery_date DATE,
  delivery_term_days INTEGER NOT NULL DEFAULT 30,
  delivery_address TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'implantado' CHECK (status IN ('implantado', 'faturado', 'recebido', 'cancelado')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_factory_purchase_orders_tenant_order
  ON public.factory_purchase_orders (tenant_id, order_id);

CREATE INDEX IF NOT EXISTS idx_factory_purchase_orders_factory_num
  ON public.factory_purchase_orders (tenant_id, factory_order_number);

ALTER TABLE public.factory_purchase_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "factory_purchase_orders_tenant_isolation" ON public.factory_purchase_orders;
CREATE POLICY "factory_purchase_orders_tenant_isolation"
  ON public.factory_purchase_orders
  FOR ALL
  USING (
    public.is_platform_admin()
    OR tenant_id = public.current_tenant_id()
    OR tenant_id IN (
      SELECT sm.tenant_id FROM public.store_members sm
      WHERE sm.user_id = auth.uid() AND sm.is_active = true
    )
    OR tenant_id IN (
      SELECT u.tenant_id FROM public.users u
      WHERE u.id = auth.uid() AND u.is_active = true AND u.tenant_id IS NOT NULL
    )
    OR tenant_id IN (
      SELECT t.id FROM public.tenants t
      WHERE t.owner_id = auth.uid()
         OR lower(COALESCE(t.owner_email, '')) = lower(COALESCE(auth.jwt()->>'email', ''))
         OR lower(COALESCE(t.email, '')) = lower(COALESCE(auth.jwt()->>'email', ''))
    )
  )
  WITH CHECK (
    public.is_platform_admin()
    OR tenant_id IN (
      SELECT sm.tenant_id FROM public.store_members sm
      WHERE sm.user_id = auth.uid() AND sm.is_active = true AND sm.role IN ('store_owner', 'store_purchasing')
    )
    OR tenant_id IN (
      SELECT u.tenant_id FROM public.users u
      WHERE u.id = auth.uid() AND u.is_active = true AND u.role IN ('store_owner', 'store_purchasing')
    )
    OR tenant_id IN (
      SELECT t.id FROM public.tenants t
      WHERE t.owner_id = auth.uid()
         OR lower(COALESCE(t.owner_email, '')) = lower(COALESCE(auth.jwt()->>'email', ''))
    )
  );

