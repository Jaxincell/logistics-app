-- STEP 2: make your own account the admin.
-- 1) In Supabase: Authentication -> Users -> Add user -> Create new user
--    (use your real email and a strong password; tick "Auto Confirm User").
-- 2) Replace the email below with that same email, then run this in the SQL Editor.
update profiles
   set role = 'admin', full_name = 'Your Name'
 where email = 'your-email@example.com';

-- Check it worked: this should show one row with role = admin.
select id, email, role from profiles where email = 'your-email@example.com';
