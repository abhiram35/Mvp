// Telemetry: crash reports (app_errors) and product events (app_events). No third-party services.
export { reportError, appVersion, type ReportErrorOptions } from './reportError';
export { installGlobalErrorHandlers } from './globalHandlers';
export { GGErrorBoundary } from './GGErrorBoundary';
export {
  logEvent,
  logEventOnce,
  logFirstClipPosted,
  logFirstDuoQueue,
  logFirstScrimJoined,
  logOnboardingCompleted,
  logPartyCreated,
  logSignUpCompleted,
  logStartHereActionTapped,
  logThemeChanged,
  useAppOpenTracking,
} from './events';
