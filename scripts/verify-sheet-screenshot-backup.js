// The shared harness supplies an isolated localhost PostgreSQL database only.
process.env.TZ = 'Asia/Shanghai';
require('../test/sheet-screenshot-backup-integration.test');
