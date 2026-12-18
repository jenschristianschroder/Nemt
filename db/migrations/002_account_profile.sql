-- Each login may choose a person in its own household independently of the shared plan.
alter table accounts add column person_id text;
