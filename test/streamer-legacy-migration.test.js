const test = require('node:test');
const assert = require('node:assert/strict');
const { STREAMER_LIFECYCLE_MIGRATIONS, STREAMER_LEGACY_IMPORT } = require('../src/db/streamer-lifecycle-migrations');

test('legacy compatibility runs after schema and does not rewrite source profiles or infer dates', () => {
  assert.equal(typeof STREAMER_LEGACY_IMPORT, 'string');
  assert.equal(STREAMER_LIFECYCLE_MIGRATIONS.at(-1), STREAMER_LEGACY_IMPORT);
  assert.doesNotMatch(STREAMER_LEGACY_IMPORT, /UPDATE\s+schedule_streamers|INSERT\s+INTO\s+schedule_streamer_products|CURRENT_DATE|MIN\s*\(/i);
  assert.match(STREAMER_LEGACY_IMPORT, /NOT EXISTS[\s\S]*schedule_streamer_cooperation_periods/);
  assert.match(STREAMER_LEGACY_IMPORT, /NOT EXISTS[\s\S]*schedule_streamer_lifecycle_operations/);
});
