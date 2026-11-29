// Run with the absolute path to the locally installed PGlite entry point.
import {pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';

if (!process.argv[2]) throw new Error('Indica la ruta al dist/index.js de @electric-sql/pglite.');
const {PGlite} = await import(pathToFileURL(process.argv[2]).href);
const db = await PGlite.create();

try {
  // Minimal shape of Supabase auth and Storage for policy tests in PostgreSQL.
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create schema storage;
    create table auth.users (id uuid primary key, email text, aud text, role text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth, storage to authenticated, anon;
    create table storage.buckets (id text primary key, name text, public boolean,
      file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid default gen_random_uuid(), bucket_id text references storage.buckets, name text);
    alter table storage.objects enable row level security;
    grant select on storage.objects to anon;
    grant select, insert, update, delete on storage.objects to authenticated;
    create function storage.foldername(name text) returns text[] language sql immutable as
      $$ select (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/'))-1] $$;
  `);
  const migration = await readFile(new URL('../supabase/migrations/20261129000100_initial.sql', import.meta.url), 'utf8');
  const tests = await readFile(new URL('./rls.sql', import.meta.url), 'utf8');
  await db.exec(migration);
  const results = await db.exec(tests);
  console.log(results.at(-1).rows[0].resultado);
} finally {
  await db.close();
}
