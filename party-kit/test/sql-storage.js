// A Durable Object's storage with its SQL API (ctx.storage.sql.exec) over an in-memory SQLite
// database (node:sqlite), so the real PinDirectory class runs in the unit tests.
import { DatabaseSync } from "node:sqlite";

export function sqlStorage() {
  const db = new DatabaseSync(":memory:");
  const sql = {
    exec(query, ...params) {
      if (params.length === 0 && query.split(";").filter((s) => s.trim()).length > 1) {
        db.exec(query);
        return { toArray: () => [], one: () => undefined, rowsWritten: 0 };
      }
      const statement = db.prepare(query);
      if (/^\s*select/i.test(query)) {
        const rows = statement.all(...params).map((row) => ({ ...row }));
        return { toArray: () => rows, one: () => rows[0], rowsWritten: 0 };
      }
      const { changes } = statement.run(...params);
      return { toArray: () => [], one: () => undefined, rowsWritten: Number(changes) };
    },
  };
  return { sql, setAlarm: async () => {}, deleteAlarm: async () => {} };
}
