# BTW Operations

Keep every operation moving. A multi-location restaurant operations issue-management app built with Next.js, TypeScript and Supabase.

The interface uses the BTW Operations name and supplied BTW logo with a warm cream, charcoal and red theme based on the provided brand reference.

## What's included

- Responsive operations dashboard with issue KPIs and sample SLA visualisation.
- Issue register with search, status and department filters.
- New issue submission flow and ticket detail/status interaction (local demo state).
- IT and Maintenance queue views.
- In-app alerts for both the IT and Maintenance teams, plus Admin, when a manager raises an issue.
- Shared tickets and real-time notifications through Supabase when Supabase Auth is configured.
- Admin tools for renaming outlets and managing demo manager accounts.
- Resolution controls for IT and Maintenance teams, with resolved state visible to managers and admins.
- Resolution date and time is recorded and displayed in each relevant issue view.
- Supabase PostgreSQL schema for restaurants, profiles, SLA policies, tickets, comments, attachments, activity and notifications.
- Row Level Security (RLS) policies for restaurant managers, department teams and administrators.
- Ticket numbering, SLA deadline calculation and audit logging triggers.

## Authentication and storage modes

When Supabase environment variables are configured, sign-in uses Supabase Auth, profiles determine each user's role and outlet/department, and tickets and notifications are stored in the shared Supabase database. Row Level Security controls which tickets each account can read or update.

Without Supabase configuration, local development uses the browser-only demo mode. Demo issues, roles, outlets and accounts stay in that browser and are not shared across devices. A production deployment without Supabase configuration blocks sign-in rather than silently using local demo data.

## Requirements

- Node.js 20.9+

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000 and choose a role:

- Outlet manager: `/login/manager` — choose one of 24 outlets, raise issues for it and track those issues.
- IT team: `/login/it` — see IT issues from all outlets, assign them and update status.
- Maintenance team: `/login/maintenance` — see maintenance issues from all outlets, assign them and update status.
- Admin: `/login/admin` — see all issues across all outlets and both departments.

No Supabase project or environment variables are needed to try the local demo. In demo mode, any valid email and non-empty password works on the sign-in pages. The first three outlet names are examples from the starter; `Outlet 04` through `Outlet 24` are placeholders to replace with your actual outlet names.

In demo mode, Admin can open **Outlet Settings** to edit outlet names and manage browser-local manager accounts. Those settings are not used in Supabase mode.

## Demo in-app notifications

When Supabase is configured, a database trigger creates an unread notification for active Admin, IT, and Maintenance accounts whenever a manager submits a ticket. This alerts both teams, while the ticket remains in the selected department's queue. Notifications and ticket changes are delivered to signed-in dashboards through Supabase Realtime. In demo mode, alerts remain in browser local storage and only sync across tabs in that browser.

## WhatsApp alerts for IT and Maintenance

When a manager raises any issue, the app sends a WhatsApp template alert to the configured IT and Maintenance recipients. This is separate from the in-app notifications and does not change which department owns the ticket.

1. In Meta's WhatsApp Business Platform, configure the sender and use an approved template with exactly four body placeholders, in this order: ticket ID, issue title, outlet, priority.
2. Set `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_GRAPH_API_VERSION`, `WHATSAPP_TEMPLATE_NAME`, and `WHATSAPP_TEMPLATE_LANGUAGE` on the server. Set `WHATSAPP_IT_RECIPIENTS` and `WHATSAPP_MAINTENANCE_RECIPIENTS` to comma-separated phone numbers in international format as digits only (country code included).
3. For Supabase deployments, set `WHATSAPP_ALERTS_ENABLED=true` and configure these variables in the server environment. The endpoint verifies the signed-in manager and loads the newly created ticket from Supabase before sending.
4. For local browser-only demo mode, set `WHATSAPP_DEMO_ALERTS_ENABLED=true` instead, then restart the Next.js server. Demo tickets are not authenticated or stored on a server, so this mode is only for local testing and must not be enabled on a public or production deployment.

The access token and recipient lists are server-only settings; never use `NEXT_PUBLIC_` for them. If WhatsApp is unavailable, the issue remains submitted and the dashboard reports the alert failure.

## Set up shared Supabase data

1. Create a Supabase project and open its **SQL Editor**.
2. Run `supabase/schema.sql`, then run `supabase/shared-data-migration.sql` and `supabase/notify-both-departments-migration.sql` in that order.

If your Supabase project is already set up, run `supabase/ticket-attachments-storage-migration.sql` once to create the private image bucket and Storage policies. Run `supabase/notify-both-departments-migration.sql` once to enable alerts for both teams.

3. In **Project Settings → API**, copy the project URL and public anon/publishable key. Do not use the service-role key in the browser.
4. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` to `.env.local` for local development and to Vercel's environment variables for every deployment environment.
5. To let the Admin create manager accounts from **Manager Accounts**, also add `SUPABASE_SERVICE_ROLE_KEY` to `.env.local` and Vercel. Find it under Supabase **Project Settings → API Keys**. This is a secret: do not prefix it with `NEXT_PUBLIC_`, put it in client code, or share it. The app uses it only in the server-side, Admin-protected account creation endpoint.
6. In **Authentication → Users**, create the first Admin account and add its matching `public.profiles` row with `role='admin'`. The Admin then creates manager sign-ins in the app under **Manager Accounts**; the app automatically assigns each new manager to the selected restaurant. The first IT and Maintenance team accounts still need to be created in Auth and assigned matching profiles with their department.

For an existing manager Auth user, open `supabase/create-manager-profile.sql`, replace `manager@example.com`, `Restaurant Manager`, and `NOI-018` with the manager's email, name, and restaurant code, then run the full script in SQL Editor. It checks that both the Auth user and active restaurant exist and refuses to overwrite an existing profile.

Example profile inserts (replace the UUID, name, email and outlet code with real values):

```sql
-- Admin
insert into public.profiles(id, full_name, email, role)
values ('AUTH_USER_UUID', 'Operations Admin', 'admin@example.com', 'admin');

-- Manager assigned to an existing restaurant
insert into public.profiles(id, full_name, email, role, restaurant_id)
select 'AUTH_USER_UUID', 'Outlet Manager', 'manager@example.com', 'restaurant_manager', id
from public.restaurants where code = 'NOI-018';

-- IT team member; use 'Maintenance' for the Maintenance team
insert into public.profiles(id, full_name, email, role, department)
values ('AUTH_USER_UUID', 'IT Team Member', 'it@example.com', 'department_head', 'IT');
```

If `SUPABASE_SERVICE_ROLE_KEY` is not configured, the Admin account-creation form reports that setup is missing. Existing issues saved in browser local storage are not automatically imported into Supabase.

The app only needs the public anon/publishable key in `NEXT_PUBLIC_` variables. Keep any Supabase service-role key server-side and out of client code.

## Remaining production setup

The ticket and notification flow uses Supabase Auth, Postgres, RLS and Realtime. Managers can attach up to five JPG, PNG or WebP images (5 MB each) to a ticket. Images are stored in the private `ticket-attachments` bucket and displayed through signed URLs that expire after one hour. Configure email delivery and scheduled SLA escalation separately using a trusted server/Edge Function.

### Department workflow
- Department executive/head: see their department's tickets, enter an assignee name and update status.
- Restaurant manager: create tickets for their assigned restaurant and track their status.
- Admin: see tickets across restaurants and departments. Create Auth users and assign profiles in Supabase.

### SLA and escalation
The schema calculates response and resolution deadlines at ticket creation using `sla_policies`. For a reliable production scheduler:
1. Create a Supabase Edge Function or trusted server endpoint that queries open tickets whose `response_due_at` or `resolution_due_at` has passed.
2. Increment `escalation_level`, set `escalated_at`, create notification rows and email the department head / operations admin.
3. Invoke it on a schedule (for example every 5 minutes) using Supabase Cron / pg_cron or an external scheduler.
4. Make the job idempotent so the same breach does not send duplicate emails.
5. Define business hours, holidays, pause rules for `on_hold`, and escalation recipients with operations before launch. The starter SLA values are calendar minutes, not business-hours calculations.

### Email notifications
In-app notifications are created by the database trigger and delivered through Supabase Realtime. Email delivery and scheduled SLA escalation are not implemented; add them through a trusted server/Edge Function and configure SMTP/domain authentication and delivery logs.

### Reporting
Use SQL views or server-side aggregate queries for:
- Tickets opened/closed by date, restaurant and department.
- First response and resolution time.
- SLA compliance and breach rate.
- Reopened and recurring issues.
- Workload and technician performance.

Do not expose internal comments to restaurant managers; enforce `is_internal` filtering in the query and RLS.

## Suggested production acceptance tests

- A manager at Restaurant A cannot read Restaurant B tickets.
- An IT executive cannot read Maintenance tickets.
- A department executive cannot change a ticket's restaurant or department.
- A manager cannot assign tickets or mark them resolved.
- A manager can reopen a resolved ticket with a reason.
- A ticket cannot be closed before it is resolved.
- SLA deadlines and escalation notifications are correct across timezone and business-hour boundaries.
- Attachment URLs expire and are only available to authorized users.
- All status, priority and assignee changes create audit records.

## Suggested next build milestone

Implement private ticket attachments, then email/SLA escalation and operational reporting.
