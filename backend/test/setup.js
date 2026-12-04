// Runs before every test file (see bunfig.toml): point the database layer at the test database
// before any module reads its settings. With no TEST_DATABASE_URL the database tests skip.
const url = process.env.TEST_DATABASE_URL || ''
if (url) {
  process.env.POSTGRES_URL = url
  delete process.env.DATABASE_URL
} else {
  // Lets the modules that open a client at load time import without a gateway key.
  process.env.SURF_API_KEY ||= 'test-key-not-used'
}
