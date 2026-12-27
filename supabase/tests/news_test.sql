-- Tests for 0045_news.sql (Vinq News). Own fixtures: ids …45NN.

\ir helpers.sql

create function t.u(n integer) returns text language sql immutable as $$
  select '00000000-0000-0000-0000-00000000' || (4500 + n)::text
$$;

do $$
declare
  born date := (date_trunc('month', public.gg_today()) - make_interval(years => 25))::date;
begin
  -- a player
  insert into auth.users (id, email) values (t.u(2)::uuid, 'reader@news.invalid');
  insert into public.profiles (id, username, display_name, region) values (t.u(2)::uuid, 'reader45', 'Reader', 'india_south');
  perform t.exec(t.u(2), format('select public.complete_age_and_terms(%s, %s, %L)', extract(year from born)::int, extract(month from born)::int, 'v1'));
  delete from public.gg_rate_events;
end $$;

do $$
declare
  v text;
  n integer;
begin
  perform t.check('the migration made the Vinq News account, as a finished adult sign-up',
    (select age_band = 'adult' and birth_month is not null and display_name = 'Vinq News' from public.profiles where username = 'vinqnews'));
  perform t.check('… and its sign-in uses an address that can''t receive mail',
    (select email = 'news-bot@vinq.invalid' from auth.users u join public.profiles p on p.id = u.id where p.username = 'vinqnews'));

  -- Players can't post news.
  perform t.expect_fail('a player can''t post a news post', t.u(2),
    format($q$insert into public.community_posts (author_id, kind, title, body) values (%L, 'news', 'Patch 13.02 is live', 'Fake')$q$, t.u(2)), '42501');
  perform t.expect_ok('a player can still post a take', t.u(2),
    format($q$insert into public.community_posts (author_id, kind, title, body) values (%L, 'take', 'Vandal is still king', 'Fight me')$q$, t.u(2)));
  perform t.expect_fail('players can''t set a news link on their posts', t.u(2),
    format($q$insert into public.community_posts (author_id, kind, title, body, link_url) values (%L, 'take', 'Look at this link', 'x', 'https://example.com')$q$, t.u(2)), '42501');

  -- The bot posts (service role).
  v := t.val('service', $q$select public.gg_post_news('steam:730:1', 'cs2', 'Counter-Strike 2 update: new map pool', 'Valve swapped Anubis for Train.', 'https://store.steampowered.com/news/app/730/view/1', 'Steam')$q$);
  perform t.check('the bot posts a story', v is not null);
  perform t.check('… as a news post by Vinq News, with its link and source',
    (select kind = 'news' and author_id = (select id from public.profiles where username = 'vinqnews') and game_id = 'cs2' and link_url like 'https://store.steampowered.com/%' and source_name = 'Steam'
     from public.community_posts where id = v::uuid));
  perform t.check('players can read the link and source',
    t.val(t.u(2), format($q$select link_url from public.community_posts where id = %L$q$, v)) like 'https://%');
  perform t.check('the feed returns it with its link',
    t.val(t.u(2), $q$select (public.list_community_posts_page('new', null, 'cs2', null, 20, null) -> 'items' -> 0 -> 'post' ->> 'link_url')$q$) like 'https://store.steampowered.com/%');
  perform t.check('the same story isn''t posted twice (same id)',
    t.val('service', $q$select public.gg_post_news('steam:730:1', 'cs2', 'Counter-Strike 2 update: new map pool', 'x', 'https://store.steampowered.com/news/app/730/view/1b', 'Steam')$q$) is null);
  perform t.check('… or under another id with the same link',
    t.val('service', $q$select public.gg_post_news('other:1', 'cs2', 'Same story elsewhere', 'x', 'https://store.steampowered.com/news/app/730/view/1', 'Elsewhere')$q$) is null);

  -- Long headlines are cut, empty bodies get the headline.
  v := t.val('service', format($q$select public.gg_post_news('feed:long', 'valorant', %L, '', 'https://example.com/long', 'Inven Global')$q$, repeat('VALORANT ', 20)));
  perform t.check('a long headline is cut to 120 with …',
    (select char_length(title) <= 120 and title like '%…' and body = title from public.community_posts where id = v::uuid));

  -- Caps: 3 per game in 24 hours.
  perform t.exec('service', $q$select public.gg_post_news('feed:v2', 'valorant', 'VCT Pacific kicks off', 'x', 'https://example.com/v2', 'Inven Global')$q$);
  perform t.exec('service', $q$select public.gg_post_news('feed:v3', 'valorant', 'Patch 13.02 notes', 'x', 'https://example.com/v3', 'Inven Global')$q$);
  perform t.check('a 4th VALORANT story in a day waits',
    t.val('service', $q$select public.gg_post_news('feed:v4', 'valorant', 'One more VALORANT story', 'x', 'https://example.com/v4', 'Inven Global')$q$) is null);
  perform t.check('… while other games still get theirs',
    t.val('service', $q$select public.gg_post_news('feed:b1', 'bgmi', 'BGMI Series qualifiers begin', 'x', 'https://example.com/b1', 'Outlook Respawn')$q$) is not null);
  -- … and 12 in all.
  for n in 1..10 loop
    perform t.exec('service', format($q$select public.gg_post_news('feed:g%s', null, 'General gaming story %s', 'x', 'https://example.com/g%s', 'Inven Global')$q$, n, n, n));
  end loop;
  perform t.check('at most 12 stories a day in all', (select count(*) from public.news_items) = 12, (select count(*) from public.news_items)::text);

  perform t.expect_fail('bad links are refused', 'service',
    $q$select public.gg_post_news('feed:bad', 'cs2', 'Bad link story', 'x', 'javascript:alert(1)', 'X')$q$, '22023');

  -- Run gate: once per 20 minutes.
  perform t.check('the first run goes ahead', t.val('service', 'select public.gg_news_run_gate(1200)')::boolean);
  perform t.check('a second run right after is refused', not t.val('service', 'select public.gg_news_run_gate(1200)')::boolean);
  update public.news_runs set last_run_at = now() - interval '30 minutes';
  perform t.check('30 minutes later it runs again', t.val('service', 'select public.gg_news_run_gate(1200)')::boolean);

  -- Locked down.
  perform t.expect_fail('players can''t call the bot functions', t.u(2),
    $q$select public.gg_post_news('x', null, 'Sneaky story', 'x', 'https://example.com/x', 'X')$q$, '42501');
  perform t.expect_fail('… nor the run gate', t.u(2), 'select public.gg_news_run_gate(60)', '42501');
  perform t.expect_fail('players can''t read what the bot posted', t.u(2), 'select count(*) from public.news_items', '42501');
  perform t.check('anon can''t call them either',
    not has_function_privilege('anon', 'public.gg_post_news(text, text, text, text, text, text)', 'execute'));
end $$;

select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'news tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'news tests failed: % of %', v_failed, v_total;
  end if;
end $$;
