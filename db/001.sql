begin;
create table if not exists households (
 id uuid primary key default gen_random_uuid(), version integer not null default 1,
 data jsonb not null check(jsonb_typeof(data)='object'), updated_at timestamptz not null default now()
);
-- One active household per account. Guest profiles live exclusively in data.people.
create table if not exists accounts (
 id uuid primary key default gen_random_uuid(),handle text not null unique, hash text not null,
 household uuid references households not null
);
create table if not exists sessions (
 digest text primary key,account uuid not null references accounts on delete cascade,expires timestamptz not null
);
create table if not exists invitations (
 digest text primary key, household uuid not null references households on delete cascade,expires timestamptz not null
);
create table if not exists recipe_catalog(id int primary key,recipe jsonb not null);
create table if not exists limits (bucket text primary key,count int not null,expires timestamptz not null);
create table if not exists ai_usage (
 id bigint generated always as identity primary key, household uuid not null references households, action text not null,model text not null,
 created timestamptz default now(),status text not null default 'started',input_tokens int,output_tokens int
);
create table if not exists price_history (
 household uuid not null references households,item text not null,snapshot jsonb not null,recorded timestamptz default now()
);
create table if not exists connections(
 account uuid primary key references accounts on delete cascade, state_hash text, verifier text, client_id text, token text, expires timestamptz not null
);
commit;
