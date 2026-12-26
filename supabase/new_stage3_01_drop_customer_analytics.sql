-- Removal of the Customer "My Insights" feature.
-- Dedicated object (only caller was the removed app/customer/newCustomerAnalytics.tsx screen; no view, trigger, policy,
-- cron job, other function or table depends on it; verified via pg_proc/pg_views/pg_policies/cron.job/pg_depend):
drop function if exists public.new_customer_analytics(date, date);
-- Shared objects intentionally kept: customer_orders, order_items, customer_wishlist, customer_products, customer_profiles,
-- customer_complaints, new_taste_feedback (all used by Orders, Wishlist, Taste Matcher, Support), and the supplier /
-- manufacturer / admin analytics functions.
