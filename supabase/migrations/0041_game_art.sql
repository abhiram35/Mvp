-- ─────────────────────────────────────────────────────────────────────────────
-- 0041 – Artwork for the games that aren't on Steam. Contract: src/features/games/art.ts.
--
-- games.logo_url for VALORANT, BGMI, CODM, Clash of Clans, Fortnite, Free Fire MAX, Genshin
-- Impact, League of Legends and Minecraft: the publishers' own promotional images (official
-- site share images and store key art), sized down where the image service allows it.
-- The app shows them like Steam header art and falls back to the game's colour tile if one
-- ever stops loading. Only fills games that have no logo yet, so art set by hand is kept.
--
-- Data only. Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

update public.games g
set logo_url = a.url
from (values
  ('valorant',          'https://image.api.playstation.com/vulcan/ap/rnd/202609/0921/8b9042708110602ee93c3a28f4efee0aba91c4b9419fa128.png?w=640&thumb=false'),
  ('bgmi',              'https://wstatic-prod.battlegroundsmobileindia.com/web/live/static/og/og.jpg'),
  ('codm',              'https://www.callofduty.com/content/dam/atvi/callofduty/cod-touchui/store/games/mobile/bo6-season-3/store-codm-hero-carousel.webp'),
  ('clash_of_clans',    'https://supercell.com/images/4c0ab0c1fb2958e72103f81632fee096/og_clashofclans.f3149338.jpg'),
  ('fortnite',          'https://image.api.playstation.com/vulcan/ap/rnd/202612/1600/8daccda6a564a67707c9a4cec367d81eae04251eb6df4868.png?w=640&thumb=false'),
  ('free_fire_max',     'https://play-lh.googleusercontent.com/6lCwGJaXiio50LLcxtGqsD_iC0MhCFEhWSQ3RmVq_5eP5a8YwtOUXy8ux-E-2FgwDsJhLvqggTzehGnV1oFSOQ=w960-h540'),
  ('genshin_impact',    'https://image.api.playstation.com/vulcan/ap/rnd/202608/0109/4d4f67a277b41db5d4f78d7827784e80188086ee6c526161.png?w=640&thumb=false'),
  ('league_of_legends', 'https://cmsassets.rgpub.io/sanity/images/dsfx7636/content_organization_live/bdc123b2cae1ff76fea465b287240cab8f3208a7-1200x630.jpg?w=640&fm=jpg'),
  ('minecraft',         'https://image.api.playstation.com/vulcan/ap/rnd/202407/0401/670c294ded3baf4fa11068db2ec6758c63f7daeb266a35a1.png?w=640&thumb=false')
) as a(id, url)
where g.id = a.id and g.logo_url is null;
