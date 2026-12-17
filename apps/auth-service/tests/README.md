# Tests

Everything test-related lives here, so `src/` contains only application code.

```
tests/
├── setup.ts          runs before every test (WIPES the local database and Redis)
├── helpers/          shared test functions: http.ts (requests, cookies), session.ts (sign-in)
├── unit/             pure logic, no database or Redis needed
└── integration/      real Postgres + Redis
    ├── models/       database queries
    ├── service/      services that use Redis
    ├── middleware/   middleware run through the real app
    └── api/          full request flows (login, org management, ...)
```

Run with `npm test`. Type-checking (`npm run typecheck`) covers `src/` and `tests/`;
`npm run build` compiles only `src/`.
