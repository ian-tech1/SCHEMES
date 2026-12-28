-- School integration variables, and deputy as a real profile role.
--
-- Idempotent / drift-healing (2026-12-28 production fix): the production
-- `settings` table predates the 0002 shape, so `create table if not exists`
-- in 0002 was a no-op there and `settings.admin_pin` never existed; the
-- original version of this file failed with 42703 (column "admin_pin" does
-- not exist) after 0015 had already applied and been recorded. Every step
-- below is safe to re-run after that partial state, and on a fresh DB:
-- tables/columns are created only if missing, no row is deleted, and the
-- only value cleared is the old shared starter desk word.

-- Heal a missing/older profiles table (0002 shape) before touching roles.
create table if not exists profiles (
  user_id text primary key,
  role text not null default 'teacher',
  display_name text not null default '',
  email text not null default '',
  phone text not null default '',
  school_name text not null default '',
  created_at timestamptz not null default now()
);
alter table profiles add column if not exists role text not null default 'teacher';
alter table profiles add column if not exists display_name text not null default '';
alter table profiles add column if not exists email text not null default '';
alter table profiles add column if not exists phone text not null default '';
alter table profiles add column if not exists school_name text not null default '';
alter table profiles add column if not exists created_at timestamptz not null default now();

-- Heal a missing/older settings table (0002 shape), incl. admin_pin.
create table if not exists settings (
  id int primary key check (id = 1),
  till_number text not null default '',
  till_name text not null default 'IAN TECH',
  price_kes int not null default 50,
  whatsapp text not null default '254723278526',
  contact_name text not null default 'IAN TECH',
  welcome text not null default '',
  admin_pin text not null default '',
  free_for_all boolean not null default false,
  payment_mode text not null default 'instant',
  daily_gen_limit int not null default 8
);
alter table settings add column if not exists till_number text not null default '';
alter table settings add column if not exists till_name text not null default 'IAN TECH';
alter table settings add column if not exists price_kes int not null default 50;
alter table settings add column if not exists whatsapp text not null default '254723278526';
alter table settings add column if not exists contact_name text not null default 'IAN TECH';
alter table settings add column if not exists welcome text not null default '';
-- The column whose absence broke production (type matches 0002_cbe.sql).
alter table settings add column if not exists admin_pin text not null default '';
alter table settings add column if not exists free_for_all boolean not null default false;
alter table settings add column if not exists payment_mode text not null default 'instant';
alter table settings add column if not exists daily_gen_limit int not null default 8;
insert into settings (id) values (1) on conflict (id) do nothing;

-- Deputy as a real role. Normalise any legacy/unknown role first so adding
-- the constraint can never fail on existing rows; known roles are untouched.
update profiles set role = 'teacher'
 where role is null or role not in ('admin', 'deputy', 'teacher');
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check
  check (role in ('admin', 'deputy', 'teacher'));

-- Retire the old shared starter desk word (now safe: column exists above).
update settings set admin_pin = '' where admin_pin = 'IANTECH526';

create table if not exists integration_settings (
  id int primary key check (id = 1),
  daraja_env text not null default 'sandbox',
  daraja_consumer_key text not null default '',
  daraja_consumer_secret text not null default '',
  daraja_passkey text not null default '',
  daraja_shortcode text not null default '',
  daraja_party_b text not null default '',
  daraja_transaction_type text not null default 'CustomerBuyGoodsOnline',
  daraja_callback_url text not null default '',
  default_payment_phone text not null default '',
  school_code text not null default '',
  nemis_code text not null default '',
  county text not null default '',
  sub_county text not null default '',
  motto text not null default '',
  database_url_note text not null default '',
  updated_at timestamptz not null default now()
);
-- Heal a partially-created integration_settings from an interrupted run.
alter table integration_settings add column if not exists daraja_env text not null default 'sandbox';
alter table integration_settings add column if not exists daraja_consumer_key text not null default '';
alter table integration_settings add column if not exists daraja_consumer_secret text not null default '';
alter table integration_settings add column if not exists daraja_passkey text not null default '';
alter table integration_settings add column if not exists daraja_shortcode text not null default '';
alter table integration_settings add column if not exists daraja_party_b text not null default '';
alter table integration_settings add column if not exists daraja_transaction_type text not null default 'CustomerBuyGoodsOnline';
alter table integration_settings add column if not exists daraja_callback_url text not null default '';
alter table integration_settings add column if not exists default_payment_phone text not null default '';
alter table integration_settings add column if not exists school_code text not null default '';
alter table integration_settings add column if not exists nemis_code text not null default '';
alter table integration_settings add column if not exists county text not null default '';
alter table integration_settings add column if not exists sub_county text not null default '';
alter table integration_settings add column if not exists motto text not null default '';
alter table integration_settings add column if not exists database_url_note text not null default '';
alter table integration_settings add column if not exists updated_at timestamptz not null default now();

insert into integration_settings (id) values (1) on conflict (id) do nothing;
