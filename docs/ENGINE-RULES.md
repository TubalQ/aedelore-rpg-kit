# Engine rules

The rules the platform's code is written to. Comments in the code cite them by number
("rule 4", "rule 11"). Numbers 10, 12 and 13 are not used here.

## Rule 1: One source of truth

Every piece of data is defined once. The game data lives in `src/systems/<name>/` and in the
`system_data` table; the Zod schemas in `src/lib/schemas/` are the source of every type, and
the database schema, the API routes, the React Query hooks and the forms all derive from
them. Before writing a new type, constant or data structure, look for the one that exists.

## Rule 2: No magic strings

A value used in more than one place is a typed constant (`as const`). If the compiler does
not complain about a typo, a type is missing.

## Rule 3: Strict TypeScript

No `any`, no `@ts-ignore`, no `as unknown as X`. Exported functions and API routes have
explicit return types.

## Rule 4: Errors are always shown

Never swallow an error (`catch () {}`, or only a `console.log`). API routes return
structured errors, `{ error, details? }`. An error a player can meet carries a code,
`{ error, code, params? }` (`codedError()`, `CodedHttpError`, `src/lib/api/error-codes.ts`):
`error` is English for the MCP server and the AI, and the page shows the code in the
player's language (`apiError.<code>` in the dictionaries). The page shows a toast on
failure, never a silent one.

## Rule 5: Components

Components in `src/components/<area>/`, one job each; logic lives in hooks, stores or
`src/lib/`, not in components. Server Components by default.

## Rule 6: The API pattern

Every route uses the helpers in `src/lib/api/route-helpers.ts`: authentication first
(`requireApiUser`, or `requireSessionUser` for what only the person at the keyboard may do),
then validation with the shared Zod schema (`parseBody`), then the database call, whose
query carries the permission check. Routes always return JSON, and delete softly
(`deletedAt`).

## Rule 7: State

Server state (data from the API) is TanStack React Query, in `src/hooks/`. UI state is
Zustand, in `src/stores/`. Never mix them.

## Rule 8: Styling

Tailwind classes with the design tokens in `src/app/globals.css`; no separate CSS files
except for global tokens. Mobile first.

## Rule 9: One system at a time

The engine is generic and the game is data. No code chooses between systems at run time,
and no race, class or attribute names are written in the code: read them from the game
data. A new game is a new folder in `src/systems/` (see its README).

## Rule 11: JSONB updates

A partial update of a JSONB column is an atomic Postgres merge,
``sql`${table.data} || ${JSON.stringify(patch)}::jsonb` ``, never read-modify-write.
Never use `Schema.partial()` for a partial update: it fills in defaults and overwrites
stored values; validate the patch as `z.record(z.string(), z.unknown())`. A
`z.record(z.enum([...]), z.number())` whose data may be `{}` needs
`.optional().default(0)` on its values. Creation limits (points per field, free points)
apply only while a character is created, never as `.max()` in the character schema.

## Rule 14: The schema changes only through migrations

`src/lib/db/schema.ts` and `drizzle/` are the source. Change `schema.ts`, run
`npm run db:generate`, add any hand-written SQL to the generated file, and commit both;
`deploy/test.sh` fails when they disagree. A migration that has run never changes; a fix is
a new migration. Every migration works with the code version before it (expand first,
contract in a later release), and a step that can break that code (DROP, RENAME, a type
change, SET NOT NULL, a delete) carries a `-- contract: <why the previous code copes>`
comment.
