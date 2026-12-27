// The in-memory preview implements the small subset of D1 used by the production handler.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

export function database() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('../migrations/0001_quotes.sql', import.meta.url), 'utf8'));
  return {
    close() {
      sql.close();
    },
    prepare(statement) {
      const prepared = sql.prepare(statement);
      const bind = (...args) => ({
        async first() {
          return prepared.get(...args) ?? null;
        },
        async run() {
          return { meta: { changes: prepared.run(...args).changes } };
        },
      });
      return { bind, ...bind() };
    },
  };
}
