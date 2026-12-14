// Crash reporting (Sentry). A strict no-op unless EXPO_PUBLIC_SENTRY_DSN is set, so dev builds,
// Jest and web previews never load the native SDK. Personal data is stripped before anything leaves
// the device: sendDefaultPii is off and `scrubEvent` removes emails, tokens, auth headers and user text.
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import type { ComponentType } from 'react';

const DSN = process.env.EXPO_PUBLIC_SENTRY_DSN ?? '';

type SentryModule = typeof import('@sentry/react-native');
let sentry: SentryModule | null = null;
let started = false;

const REDACTED = '[redacted]';
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const BEARER_RE = /\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g;
const KEYED_SECRET_RE = /\b(access_token|refresh_token|id_token|token|apikey|api_key|key|password|secret|code)=([^&\s"']+)/gi;
const SECRET_KEY_RE = /^(authorization|cookie|set-cookie|apikey|x-api-key|x-supabase-.*|proxy-authorization)$/i;
const USER_TEXT_KEY_RE = /^(body|content|message_text|text|caption|bio|description|title|comment|query_string|cookies|data)$/i;

/** Strips emails, JWTs, bearer tokens and `token=…` style query values from a string. */
export function scrubString(value: string): string {
  return value
    .replace(BEARER_RE, '$1 ' + REDACTED)
    .replace(JWT_RE, REDACTED)
    .replace(KEYED_SECRET_RE, (_m, k: string) => `${k}=${REDACTED}`)
    .replace(EMAIL_RE, REDACTED);
}

function scrubHeaders(headers: unknown): Record<string, unknown> | undefined {
  if (!headers || typeof headers !== 'object') return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
    if (SECRET_KEY_RE.test(k)) continue;
    out[k] = typeof v === 'string' ? scrubString(v) : v;
  }
  return out;
}

function scrubValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return scrubString(value);
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_KEY_RE.test(k) || /token|password|secret|email/i.test(k)) out[k] = REDACTED;
    else if (USER_TEXT_KEY_RE.test(k)) out[k] = REDACTED;
    else out[k] = scrubValue(v, depth + 1);
  }
  return out;
}

/** Minimal structural shape of the Sentry event/breadcrumb fields we touch (keeps this testable without the SDK). */
export interface ScrubbableEvent {
  user?: unknown;
  request?: { headers?: unknown; cookies?: unknown; data?: unknown; query_string?: unknown; url?: string; [k: string]: unknown };
  message?: string;
  exception?: { values?: { value?: string; stacktrace?: { frames?: { vars?: unknown; [k: string]: unknown }[] }; [k: string]: unknown }[] };
  breadcrumbs?: { category?: string; message?: string; data?: unknown; [k: string]: unknown }[];
  extra?: unknown;
  contexts?: unknown;
  tags?: unknown;
  [k: string]: unknown;
}

/** Removes personal data from an event. Exported for tests; used as Sentry's `beforeSend`. */
export function scrubEvent<T extends ScrubbableEvent>(event: T): T {
  const e = event;
  delete e.user;
  if (e.request) {
    const r = e.request;
    r.headers = scrubHeaders(r.headers);
    delete r.cookies;
    delete r.data;
    delete r.query_string;
    if (typeof r.url === 'string') r.url = scrubString(r.url.split('?')[0] ?? '');
  }
  if (typeof e.message === 'string') e.message = scrubString(e.message);
  for (const ex of e.exception?.values ?? []) {
    if (typeof ex.value === 'string') ex.value = scrubString(ex.value);
  }
  if (e.breadcrumbs) {
    e.breadcrumbs = e.breadcrumbs
      // User input and console output can contain whatever the player typed.
      .filter((b) => b.category !== 'ui.input' && b.category !== 'console')
      .map((b) => ({
        ...b,
        message: typeof b.message === 'string' ? scrubString(b.message) : b.message,
        data: scrubValue(b.data),
      }));
  }
  if (e.extra) e.extra = scrubValue(e.extra);
  if (e.contexts) e.contexts = scrubValue(e.contexts);
  if (e.tags) e.tags = scrubValue(e.tags);
  for (const ex of e.exception?.values ?? []) {
    for (const f of ex.stacktrace?.frames ?? []) delete f.vars; // local variables can hold tokens or user text
  }
  return e;
}

/** "vinq@1.1.0" - tags the release with the app version (build number goes in `dist`). */
export function releaseName(): string {
  const version = Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '0.0.0';
  return `vinq@${version}`;
}

export function isSentryEnabled(): boolean {
  return started;
}

/** Initialise Sentry once. Does nothing without EXPO_PUBLIC_SENTRY_DSN. */
export function initSentry(): void {
  if (started || !DSN) return;
  try {
    // Required lazily so builds/tests without a DSN never touch the native module.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const S = require('@sentry/react-native') as SentryModule;
    S.init({
      dsn: DSN,
      release: releaseName(),
      dist: Application.nativeBuildVersion ?? undefined,
      environment: __DEV__ ? 'development' : 'production',
      sendDefaultPii: false,
      enableAutoSessionTracking: true,
      tracesSampleRate: 0,
      beforeSend: (event) => scrubEvent(event as unknown as ScrubbableEvent) as unknown as typeof event,
      beforeBreadcrumb: (crumb) => (crumb.category === 'console' || crumb.category === 'ui.input' ? null : crumb),
    });
    sentry = S;
    started = true;
  } catch {
    // Crash reporting must never crash the app.
  }
}

/** Wraps the root component with Sentry's profiler/touch tracking; returns it untouched when disabled. */
export function wrapRoot<P extends object>(Component: ComponentType<P>): ComponentType<P> {
  if (!started || !sentry) return Component;
  return sentry.wrap(Component as ComponentType<Record<string, unknown>>) as unknown as ComponentType<P>;
}

/** Report a handled error (no-op when disabled). Pass only non-personal context. */
export function captureException(error: unknown): void {
  if (!started || !sentry) return;
  try {
    sentry.captureException(error);
  } catch {
    // ignore
  }
}
