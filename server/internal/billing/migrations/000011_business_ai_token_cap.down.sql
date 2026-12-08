UPDATE subscription_tiers
   SET limits = limits || '{"max_ai_tokens_per_month": -1}'::jsonb
 WHERE slug = 'business';
