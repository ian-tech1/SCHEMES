// Regression: production 0016 failed 42703 column "admin_pin" does not exist
// (settings predated 0002) after 0015 had applied. 0016 must heal drift and
// be safe to re-run. Uses PGlite (already a dependency), no network/DB.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const mig = (name) =>
  readFile(new URL(`../migrations/${name}`, import.meta.url), "utf8");

test("0016 heals partial production state and re-runs", async () => {
  const db = new PGlite();
  await db.exec(`
    create table profiles (user_id text primary key,
      role text not null default 'teacher' check (role in ('admin','teacher')),
      display_name text not null default '', email text not null default '',
      phone text not null default '', school_name text not null default '',
      created_at timestamptz not null default now());
    insert into profiles (user_id, role) values ('u1','admin'), ('u2','teacher');
    create table settings (id int primary key check (id = 1),
      till_number text not null default '',
      desk_lock_minutes integer not null default 30);
    insert into settings (id) values (1);`);
  const sql0016 = await mig("0016_integration_and_roles.sql");
  await db.exec(sql0016);
  await db.exec(sql0016); // re-run after partial deploy must succeed
  const { rows } = await db.query(
    `select (select admin_pin from settings where id = 1) as pin,
            (select count(*)::int from integration_settings) as integ,
            (select string_agg(role, ',' order by user_id) from profiles) as roles`,
  );
  assert.equal(rows[0].pin, "");
  assert.equal(rows[0].integ, 1);
  assert.equal(rows[0].roles, "admin,teacher"); // no data loss
  await db.query(`insert into profiles (user_id, role) values ('u3','deputy')`);
});

test("0016 clears starter desk word, normalises unknown role", async () => {
  const db = new PGlite();
  await db.exec(`
    create table settings (id int primary key, admin_pin text not null default '');
    insert into settings values (1, 'IANTECH526');
    create table profiles (user_id text primary key, role text);
    insert into profiles values ('x', 'superuser');`);
  await db.exec(await mig("0016_integration_and_roles.sql"));
  const { rows } = await db.query(
    `select (select admin_pin from settings) as pin,
            (select role from profiles) as role`,
  );
  assert.equal(rows[0].pin, "");
  assert.equal(rows[0].role, "teacher");
});
