CREATE TABLE IF NOT EXISTS public.smart_cane_vision (
  device_id text PRIMARY KEY CHECK (device_id = 'smart-cane-pi-01'),
  image text NOT NULL CHECK (length(image) <= 350000),
  objects jsonb NOT NULL CHECK (jsonb_typeof(objects) = 'array'),
  received_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.smart_cane_vision ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.smart_cane_vision FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.smart_cane_vision TO service_role;
