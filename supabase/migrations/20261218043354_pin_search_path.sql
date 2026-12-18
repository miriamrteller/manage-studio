-- Pin search_path on the four functions the Supabase security advisor flags
-- (lint 0011 function_search_path_mutable, issue #653). Their bodies use only
-- built-ins (pg_catalog is always searched), so an empty search_path changes
-- nothing they do. supabase/tests/security/run.sh now fails CI for any
-- function in public/private without a pinned search_path.
ALTER FUNCTION private.class_discount_amount(INT, TEXT, INT) SET search_path = '';
ALTER FUNCTION private.keep_class_discount() SET search_path = '';
ALTER FUNCTION private.keep_request_discount() SET search_path = '';
ALTER FUNCTION private.skip_client_line_with_own_price() SET search_path = '';
