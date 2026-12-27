# akota-development-server

NestJS API with MongoDB (Prisma), JWT authentication, validation, health checks, and Swagger.

## Run locally

1. Run `npm install` and `npm run prisma:generate`.
2. Configure `.env` with `PORT=5069`, `DATABASE_URL`, and `JWT_ACCESS_SECRET` (at least 10 characters). Optional: `NODE_ENV=development` and `JWT_ACCESS_EXPIRES_IN=7d`.
3. Run `npm run start:dev`.

- API: http://localhost:5069/api/v1
- Swagger: http://localhost:5069/api/docs
- OpenAPI JSON: http://localhost:5069/api/docs-json
- Database health: http://localhost:5069/api/v1/health

Register and login under `/api/v1/auth`; use Swagger's Authorize button with the returned access token for protected routes.

## Checks

- `npm run build`
- `npm test -- --runInBand`
- `npm run lint` (applies fixes)
- `npm run test:e2e -- --runInBand` (requires the configured database and creates a test user)

For production, build first and run `npm run start:prod`.
