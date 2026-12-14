// Community (takes + questions) data access, barrel over the per-topic modules:
//   shared.ts   RPC normalisers, error mapping, ids
//   gg.ts       optimistic GG state + toggle
//   posts.ts    feed + single post
//   replies.ts  replies (read + realtime)
//   writes.ts   create / edit / delete / solution
// Counters (gg_count, reply_count), solved_reply_id and last_activity_at are maintained
// by the server: these files never write them directly, only through the RPCs.
export {
  FEED_PAGE_SIZE,
  communityErrorMessage,
  isNotFoundError,
  isOwnGgError,
  normalisePostSummaries,
  normaliseReplyItems,
  wasEdited,
} from './shared';
export * from './gg';
export * from './posts';
export * from './replies';
export * from './writes';
