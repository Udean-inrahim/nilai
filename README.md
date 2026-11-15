# EduGrade

EduGrade uses React, TypeScript, and Vite for its web app. API uses Express, Prisma, and PostgreSQL.

## Run the demo UI

```sh
npm install
npm run dev
```

The demo UI keeps sample data in browser storage. Configure the API to use accounts and PostgreSQL data.

## Enable API and PostgreSQL

1. Copy `.env.example` to `.env`.
2. Set `DATABASE_URL` to a reachable PostgreSQL database.
3. Replace `JWT_SECRET` with a random secret of at least 32 characters.
4. Set `REGISTRATION_INVITE_CODE` to a private code and share it only with authorized teachers.
5. Set `VITE_API_ENABLED=true` in `.env`.
6. Generate Prisma Client and create tables:

```sh
npm run db:generate
npm run db:push
```

7. Start API and web app in separate terminals:

```sh
npm run dev:api
npm run dev
```

Vite proxies `/api` requests to `http://localhost:4000`. API defaults to port `4000` and allows browser requests from `http://localhost:5173`.

Register authorized teacher accounts from login screen using the invite code. New account starts with no classes. Create class, then subject, then add students and scores. Assessment period is stored per grade record (`2025/2026-Ganjil`, for example), so semesters stay separate.

Generate a new teacher invite code when needed with `node scripts/set-invite-code.cjs`, then restart the API. The code stays in `.env` and is not printed. Run API integration checks while the API is running with `npm run test:api`.

## API routes

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- `/api/classes`, `/api/students`, `/api/subjects`
- `GET /api/grades`, `POST /api/grades`, `PUT /api/grades/:id`, `DELETE /api/grades/:id`
- `GET /api/grades/statistics`, `GET /api/grades/report`
- `GET /api/weights/:subjectId`, `PUT /api/weights/:subjectId`

All data routes require `Authorization: Bearer <token>`. API validates ownership and score/weight ranges. Passwords use bcrypt hashing. JWT lifetime is eight hours.
