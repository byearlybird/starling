import type { Json, Tx } from "@byearlybird/starling-db";
import type { DatabaseDefinition } from "./database";
import { decryptField, encryptField } from "./encrypted-field";
import { dbError } from "./error";

type FieldNames = NonNullable<DatabaseDefinition["privateFields"]>;
type Values = Record<string, Json>;

/**
 * A transaction that encrypts private fields as they're written, and decrypts them as they're read.
 * Each field is encrypted by itself, so StarlingDB merges it as it would any other.
 *
 * Without a `fieldKey`, as when nobody is signed in, values stay as they are. A filter on a private
 * field is refused all the same, so that it doesn't first fail when someone signs in.
 */
export function withPrivateFields(
  tx: Tx,
  privateFields: FieldNames,
  fieldKey: string | undefined,
): Tx {
  function mapPrivate<V extends Partial<Values>>(
    collection: string,
    id: string,
    values: V,
    change: typeof encryptField | typeof decryptField,
  ): V {
    if (fieldKey === undefined) return values;
    const changed: Partial<Values> = { ...values };
    for (const field of privateFields[collection] ?? []) {
      const value = changed[field];
      // An update leaves out the fields it doesn't set.
      if (value === undefined) continue;
      changed[field] = change(value, fieldKey, { collection, id, field });
    }
    return changed as V;
  }

  function refusePrivate(
    collection: string,
    options: { where?: object; orderBy?: object } | undefined,
  ): void {
    const used = [
      ...fieldsInWhere(options?.where),
      ...[options?.orderBy ?? []].flat().flatMap(Object.keys),
    ];
    const field = privateFields[collection]?.find((name) =>
      used.includes(name),
    );
    if (field === undefined) return;
    throw dbError(
      "invalid",
      `${collection}.${field} is private, so a query can't filter or sort by it: do that with the records it returns`,
    );
  }

  return {
    insert: (collection, id, values) =>
      tx.insert(
        collection,
        id,
        mapPrivate(collection, id, values, encryptField),
      ),
    update: (collection, id, values) =>
      tx.update(
        collection,
        id,
        mapPrivate(collection, id, values, encryptField),
      ),
    delete: (collection, id) => tx.delete(collection, id),
    get(collection, id) {
      const values = tx.get(collection, id);
      return values && mapPrivate(collection, id, values, decryptField);
    },
    query(collection, options) {
      refusePrivate(collection, options);
      return tx.query(collection, options).map(({ id, values }) => ({
        id,
        values: mapPrivate(collection, id, values, decryptField),
      }));
    },
    count(collection, options) {
      refusePrivate(collection, options);
      return tx.count(collection, options);
    },
    collections: () => tx.collections(),
    stamps: (collection, id) => tx.stamps(collection, id),
    deletedIds: (collection, limit) => tx.deletedIds(collection, limit),
  };
}

/** `any` and `all` hold lists of `where`s. As a field's own name, they hold a condition, never a list. */
function fieldsInWhere(where: object = {}): string[] {
  return Object.entries(where).flatMap(([name, condition]) =>
    Array.isArray(condition)
      ? condition.flatMap((nested) => fieldsInWhere(nested))
      : [name],
  );
}
