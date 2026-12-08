-- Business managed AI was unlimited ("fair use"), which nothing enforced: one
-- seat could run unbounded spend on the operator's provider key. Cap it at a
-- high, enforced monthly allowance. Admins can still change it in /admin/billing.
UPDATE subscription_tiers
   SET limits = limits || '{"max_ai_tokens_per_month": 10000000}'::jsonb
 WHERE slug = 'business';
