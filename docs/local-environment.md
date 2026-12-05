# Local Environment

## SQLite

SQLite and local file storage are initialized automatically when the app starts.

```bash
npm install
cp .env.example .env.local
npm run dev
```

## Common Issues

### Node.js version mismatch

`better-sqlite3` ships a native binary compiled for a specific Node.js ABI
(`NODE_MODULE_VERSION`). If the active Node version at install/rebuild time
differs from the Node version actually running the app, every SQLite-backed
API call fails at runtime with `DATABASE_ERROR`, surfaced to users as a
generic "failed to load" message even though the app code is correct. See
[ADR-0009](./adr/0009-pin-node-runtime-for-native-module-compatibility.md).

Symptom in the API error response (`details.message`):

```text
The module '.../better-sqlite3/build/Release/better_sqlite3.node'
was compiled against a different Node.js version using
NODE_MODULE_VERSION <X>. This version of Node.js requires
NODE_MODULE_VERSION <Y>.
```

Fix — switch to the pinned version (`.nvmrc` = 20) and rebuild the native
module before restarting the dev server:

```bash
nvm use
npm rebuild better-sqlite3
npm run dev
```

If that doesn't resolve it, reinstall dependencies from scratch under the
correct Node version:

```bash
nvm use
rm -rf node_modules
npm install
```

### Database reset

Stop the development server and remove the local SQLite database and storage
directory when a clean local state is needed. The schema is recreated on the
next start.

### Missing env vars

Copy from `.env.example` and fill in your keys.

## Seed Data

The SQLite schema is initialized by `src/lib/db/sqlite-schema.ts`.

## Mock Providers

For local development without real AI/Stripe:

```text
AI_PROVIDER=mock
EMBEDDING_PROVIDER=mock
```
