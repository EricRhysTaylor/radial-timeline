// Agent reminders only. Prepare the translation bundle without recording or publishing.
export const deepAuditCommand = 'CI=true RT_RELEASE_BUILD=1 node esbuild.config.mjs production && CI=true npm run auditDeep -- --no-record';
