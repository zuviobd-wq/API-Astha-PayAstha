# Backend Folder Structure

This NestJS project is organized as a feature-based modular monolith. Each
business domain owns its controller, service, DTOs, entities, and tests.

```text
Backend/
├── docs/
├── src/
│   ├── main.ts
│   ├── app.module.ts
│   ├── app.controller.ts
│   ├── app.service.ts
│   ├── common/
│   │   ├── filters/
│   │   ├── guards/
│   │   ├── interceptors/
│   │   └── decorators/
│   ├── config/
│   ├── database/
│   ├── auth/
│   └── <feature>/
│       ├── <feature>.module.ts
│       ├── <feature>.controller.ts
│       ├── <feature>.service.ts
│       ├── dto/
│       ├── entities/
│       └── <feature>.controller.spec.ts
├── test/
├── package.json
├── tsconfig.json
└── nest-cli.json
```

## Feature module pattern

- `*.module.ts`: registers controllers, services, providers, and imports.
- `*.controller.ts`: accepts HTTP requests and returns HTTP responses.
- `*.service.ts`: contains business logic and data-access orchestration.
- `dto/`: validates and types request payloads.
- `entities/`: contains the database model.
- `*.spec.ts`: contains unit tests.
- `guards/` and `decorators/`: contain feature-specific access control and
  metadata.
- `gateways/` or `*.gateway.ts`: contain WebSocket communication when needed.

Every feature does not need every file. For example, a read-only feature may
not need create or update DTOs.

## Request flow

```text
Client
  -> Controller
  -> DTO validation
  -> Service
  -> Repository / ORM
  -> Database
  -> Controller response
```

## Adding a feature

1. Create `src/<feature>/` and name it after the real business domain.
2. Add the controller, service, and module.
3. Import the feature module in `src/app.module.ts`.
4. Add validated DTOs for request payloads.
5. Add entities and repository registration when the feature needs storage.
6. Add focused unit tests and API-level end-to-end tests.
7. Update documentation when API contracts or setup change.

## Guidelines

- Keep private feature logic inside the feature folder.
- Put code in `common/` only when multiple features use it.
- Do not place large business logic in controllers.
- Validate input in DTOs or validation pipes.
- Use migration-based database changes in production.

## PostgreSQL and Neon

The project uses TypeORM with PostgreSQL. Set `DATABASE_URL` to the Neon
PostgreSQL connection string in `.env` or `.env.local`. An example is available
in `.env.example`.

Never enable `synchronize: true`. Create or change database tables through
TypeORM migrations:

```bash
npm run migration:generate -- src/database/migrations/<MigrationName>
npm run migration:run
npm run migration:revert
npm run migration:show
```

`DATABASE_SSL=true` enables SSL for the Neon connection.
`DATABASE_MIGRATIONS_RUN=true` may run pending migrations during application
startup; production deployments can instead run `npm run migration:run`
explicitly before starting the application.
