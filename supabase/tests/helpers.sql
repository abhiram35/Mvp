-- Shared test helpers (schema t): identity switching, expect_ok / expect_fail / check. Recreates schema t.
set client_min_messages = warning;
drop schema if exists t cascade;
reset client_min_messages;

create schema t;
grant usage on schema t to public;
create table t.results (n serial primary key, name text not null, ok boolean not null, info text);

create function t.record(p_name text, p_ok boolean, p_info text default null) returns void
language sql as $$ insert into t.results (name, ok, info) values (p_name, coalesce(p_ok, false), p_info) $$;

-- Switch identity for the rest of the transaction. 'super' | 'anon' | 'service' | <user uuid>
create function t.set_who(p_who text) returns void language plpgsql as $$
begin
  if p_who = 'super' then
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.jwt.claim.role', '', true);
    execute 'reset role';
  elsif p_who = 'anon' then
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.jwt.claim.role', 'anon', true);
    execute 'set local role anon';
  elsif p_who = 'service' then
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.jwt.claim.role', 'service_role', true);
    execute 'set local role service_role';
  else
    perform set_config('request.jwt.claim.sub', p_who, true);
    perform set_config('request.jwt.claim.role', 'authenticated', true);
    execute 'set local role authenticated';
  end if;
end $$;

-- Run a statement as someone; any error propagates (the test run fails).
create function t.exec(p_who text, p_stmt text) returns void language plpgsql as $$
begin
  perform t.set_who(p_who);
  execute p_stmt;
  perform t.set_who('super');
end $$;

-- Run a statement that returns one value (as text).
create function t.val(p_who text, p_stmt text) returns text language plpgsql as $$
declare v text;
begin
  perform t.set_who(p_who);
  execute p_stmt into v;
  perform t.set_who('super');
  return v;
end $$;

create function t.expect_ok(p_name text, p_who text, p_stmt text) returns void language plpgsql as $$
begin
  perform t.set_who(p_who);
  begin
    execute p_stmt;
    perform t.set_who('super');
    perform t.record(p_name, true);
  exception when others then
    perform t.set_who('super');
    perform t.record(p_name, false, 'unexpected ' || sqlstate || ': ' || sqlerrm);
  end;
end $$;

-- The statement must fail with this SQLSTATE and (optionally) a message that matches the LIKE pattern.
create function t.expect_fail(p_name text, p_who text, p_stmt text, p_state text, p_msg text default null)
returns void language plpgsql as $$
begin
  perform t.set_who(p_who);
  begin
    execute p_stmt;
    perform t.set_who('super');
    perform t.record(p_name, false, 'expected ' || p_state || ', but it succeeded');
  exception when others then
    perform t.set_who('super');
    perform t.record(p_name, sqlstate = p_state and (p_msg is null or sqlerrm like p_msg),
                     sqlstate || ': ' || sqlerrm);
  end;
end $$;

create function t.check(p_name text, p_cond boolean, p_info text default null) returns void
language sql as $$ select t.record(p_name, p_cond, p_info) $$;

