# LearnSpace — Online Learning & Course Recommendation Platform

A full-stack learning portal with course discovery, enrollments, lesson progress, quizzes, certificates, ratings, skill-gap exploration, search, analytics and a hybrid recommendation service.

## Architecture

- **Web:** Next.js 14 App Router, TypeScript, Tailwind CSS (port 3000)
- **API:** NestJS, Prisma, PostgreSQL, JWT/bcrypt, Meilisearch integration (port 3001)
- **Recommendations:** FastAPI, TF-IDF content similarity, event-weighted item co-occurrence and cold-start popularity (port 8000)
- **Infrastructure:** Docker Compose, PostgreSQL 16, Redis 7, Meilisearch 1.11

## Quick start — Docker

1. Install Docker Desktop (Windows/macOS) or Docker Engine + Compose (Linux).
2. Copy environment settings:

   **PowerShell**
   ```powershell
   Copy-Item .env.example .env
   ```

   **macOS/Linux**
   ```bash
   cp .env.example .env
   ```
3. Start all services:
   ```bash
   docker compose up --build
   ```
   The API container waits for PostgreSQL, applies the Prisma schema with `prisma db push`, seeds the demo dataset and starts NestJS. FastAPI bootstraps its model from the API dataset endpoint; the API also refreshes the recommendation dataset periodically.
4. Open the application and sign in using one of the demo accounts below.

The Compose stack persists PostgreSQL, Redis and Meilisearch data in named volumes. To reset all demo data, run `docker compose down -v` and start again.

## Demo accounts

All demo accounts use `Password123!`.

| Role | Email |
|---|---|
| Student | `student@demo.com` |
| Instructor | `instructor@demo.com` |
| Admin | `admin@demo.com` |

## Service URLs

- Web app: http://localhost:3000
- NestJS Swagger: http://localhost:3001/docs
- API health: http://localhost:3001/health
- FastAPI docs: http://localhost:8000/docs
- FastAPI health: http://localhost:8000/health
- Meilisearch: http://localhost:7700

## Manual local setup

Prerequisites: Node.js 20+, npm 10+, Python 3.11+, PostgreSQL 16+, Redis 7+, and Meilisearch 1.11+.

1. Start PostgreSQL, Redis and Meilisearch locally. Copy `.env.example` to `.env`; change the `DATABASE_URL` host from `db` to `localhost`, and set `RECO_URL=http://localhost:8000`, `MEILI_URL=http://localhost:7700`, and `NEXT_PUBLIC_API_URL=http://localhost:3001`.
2. Install the Node workspace dependencies from the repository root:
   ```powershell
   npm install
   ```
3. Generate Prisma client, create tables and seed demo content:
   ```powershell
   cd apps/api
   npx prisma generate
   npx prisma db push
   npx prisma db seed
   npm run start:dev
   ```
   On macOS/Linux, use the same commands in a shell.
4. Start the recommender in another terminal:
   ```powershell
   cd apps/reco
   py -3.11 -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   uvicorn main:app --reload --host 0.0.0.0 --port 8000
   ```
   macOS/Linux:
   ```bash
   cd apps/reco
   python3.11 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   uvicorn main:app --reload --host 0.0.0.0 --port 8000
   ```
5. Start the web application:
   ```powershell
   cd apps/web
   npm run dev
   ```
   Then open http://localhost:3000.

## Main user flows

- Register or use a demo account; JWT is stored in browser local storage and sent as a bearer token.
- Browse and filter courses, inspect the syllabus, enroll and add courses to the wishlist.
- Watch lessons; progress updates are saved and a lesson is marked complete at 90% of its duration.
- Complete the course quiz; the API stores attempts and returns a certificate payload when all lessons and required quizzes are complete.
- Explore career paths and receive course recommendations for missing skills.
- Instructors/admins can create courses; admins can view aggregate analytics.

## API overview

- Auth: `POST /auth/register`, `POST /auth/login`, `GET /auth/me`
- Courses: `GET /courses`, `GET /courses/:id`, `POST /courses`, `PUT /courses/:id`, `DELETE /courses/:id`
- Learning: `POST /enrollments/:courseId`, `GET /enrollments/me`, `POST /progress/:enrollmentId`
- Quizzes: `POST /quizzes/:id/attempt`
- Discovery: `GET /search/courses`, `POST /search/reindex`, `GET /reco/user`, `GET /reco/similar`, `POST /reco/skillgap`
- Analytics: `GET /analytics/overview`

## QA

Run FastAPI tests:
```bash
cd apps/reco
pytest -q
```

Run NestJS tests:
```bash
cd apps/api
npm test
```

Run browser tests after starting the app:
```bash
cd apps/web
npx playwright install chromium
npm run test:e2e
```

## Security and deployment notes

This repository is a development-ready reference stack, not a substitute for a production security review. Before internet-facing deployment, use managed secrets, rotate JWT and Meilisearch keys, enforce HTTPS, configure strict CORS and rate limits, add refresh-token/session revocation, validate uploaded media, set database backups and observability, and run dependency/security scans. The demo JWT fallback secret exists only to keep local development convenient; always set `JWT_SECRET` in deployed environments.

## Recommendation model

The FastAPI service builds a TF-IDF matrix from course title, description, tags and skills. Event-weighted user histories feed an item-item co-occurrence matrix. User recommendations blend content similarity, collaborative scores and popularity; users without history receive a popularity/rating-based cold-start ranking. Skill-gap recommendations rank courses by missing-skill coverage and interaction popularity.
