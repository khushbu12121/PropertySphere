process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgres://propertysphere_test:PS_TestOnly_2026!@127.0.0.1:5444/propertysphere_test';
process.env.STORAGE_DIR = process.env.TEST_STORAGE_DIR || require('path').join(__dirname, '..', '.test-storage');
process.env.ANALYTICS_URL = process.env.TEST_ANALYTICS_URL || 'http://127.0.0.1:1'; // unreachable unless mocked
process.env.ANALYTICS_TIMEOUT_MS = '500';
