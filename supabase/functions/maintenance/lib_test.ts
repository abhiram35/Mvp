import { groupByBucket, isSafeObject, purgeDays, purgeEnabled } from './lib.ts';

const uid = '0f8f2c1e-1111-4a2b-9c3d-123456789abc';
const ok = (c: boolean, msg: string) => {
  if (!c) throw new Error(msg);
};

Deno.test('only avatar files inside a user-id folder are ever deleted', () => {
  ok(isSafeObject({ id: '1', bucket_id: 'avatars', path: `${uid}/avatar.jpg` }), 'normal avatar');
  for (const path of ['', '/abs.jpg', `${uid}/../x.jpg`, `${uid}//x.jpg`, 'not-a-uid/x.jpg', `${uid}`]) {
    ok(!isSafeObject({ id: '1', bucket_id: 'avatars', path }), `unsafe path ${path}`);
  }
  ok(!isSafeObject({ id: '1', bucket_id: 'clips', path: `${uid}/a.jpg` }), 'other bucket');
});

Deno.test('groups safe rows by bucket and drops the rest', () => {
  const g = groupByBucket([
    { id: '1', bucket_id: 'avatars', path: `${uid}/a.jpg` },
    { id: '2', bucket_id: 'avatars', path: '../etc' },
    { id: '3', bucket_id: 'avatars', path: `${uid}/b.jpg` },
  ]);
  ok(g.get('avatars')?.length === 2, 'two safe rows');
});

Deno.test('purge is off unless switched on; days are clamped', () => {
  ok(!purgeEnabled(undefined) && !purgeEnabled('1') && purgeEnabled('true'), 'flag');
  ok(purgeDays(undefined) === 7 && purgeDays('30') === 30 && purgeDays('0') === 7 && purgeDays('365') === 7, 'days');
});
