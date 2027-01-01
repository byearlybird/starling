import type { Database } from "../api/database";

export function toDatabase(storage: DurableObjectStorage): Database {
  return {
    query: <Row extends Record<string, SqlStorageValue>>(
      statement: string,
      ...parameters: SqlStorageValue[]
    ) => storage.sql.exec<Row>(statement, ...parameters).toArray(),
    transaction: (act) => storage.transactionSync(act),
  };
}
