process.env.NODE_ENV = 'test';

if (!process.env.TEST_DATABASE_URL) {
  throw new Error(
    'TEST_DATABASE_URL must point to a dedicated test database before running backend tests.'
  );
}

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.STORAGE_DIR = process.env.TEST_STORAGE_DIR || require('path').join(__dirname, '..', '.test-storage');
process.env.ANALYTICS_URL = process.env.TEST_ANALYTICS_URL || 'http://127.0.0.1:1';
process.env.ANALYTICS_TIMEOUT_MS = '500';