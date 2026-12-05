# Local Setup

## Requirements

- Node.js 20.x (see `.nvmrc`)
- npm
- Git

## Setup

```bash
npm install
cp .env.example .env.local
npm run dev
```

## Test

```bash
npm run typecheck
npm run lint
npm run test
npm run test:e2e
```
