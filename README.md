# Todo app

Small Todo app: users (register/login), per-user todos, plain HTML page, JSON API.

## Run
```sh
npm install
npm start            # http://localhost:3000
```

## Database
- `DATABASE_URL` set → Postgres.
- Otherwise SQLite at `/tmp/todo.db` (override with `SQLITE_PATH`). Needs Node 22.5+ (`node:sqlite`).

## API
`POST /api/register`, `POST /api/login` → `{token}`; send `Authorization: Bearer <token>` to
`GET|POST /api/todos`, `PATCH|DELETE /api/todos/:id`. `GET /health` is public.
Todos carry an optional `due` date (`YYYY-MM-DD` or `null`); `GET` lists dated todos soonest first, undated last.

## Test
```sh
npm test
```
