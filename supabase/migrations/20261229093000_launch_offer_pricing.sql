-- January launch offer (owner, approved for launch 31 Dec 2026): trials started by 31 January
-- 2027 pay ₪149 a month for 3 months then ₪229, or founding annual ₪1,788 for year 1 renewing
-- at ₪2,388. The prices live in packages/shared/src/platformPlan.ts. Comments only: the columns
-- stay, and nobody is paying yet so no row is rewritten.

COMMENT ON COLUMN studio_subscriptions.joining_price_until IS
  'Launch offer: monthly_amount_agorot is the launch monthly price or founding annual amount until this day (first payment + 3 months, or + 12 months for founding annual), then the normal price. NULL = no launch offer.';

COMMENT ON COLUMN platform_payments.joining_price_agorot IS
  'The launch-offer amount this first payment was taken at (monthly ₪149, or founding annual ₪1,788); when it is paid, the plan keeps it until joining_price_until.';
