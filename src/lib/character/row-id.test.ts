import { describe, expect, it } from "vitest";
import { PACK_ROW_ID_PATTERN } from "@/lib/schemas/character";
import { isPackRowId, newRowId, packRowIds, withRowIds, withStoredRowIds } from "./row-id";

const ANY_ID = expect.stringMatching(PACK_ROW_ID_PATTERN);
const A = "aaaaaaaaaaaa";
const B = "bbbbbbbbbbbb";

describe("newRowId", () => {
  it("is 12 lowercase hex characters, and different each time", () => {
    const ids = Array.from({ length: 200 }, () => newRowId());
    for (const id of ids) expect(id).toMatch(PACK_ROW_ID_PATTERN);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("draws again while the value is taken", () => {
    const real = globalThis.crypto.getRandomValues.bind(globalThis.crypto);
    const draws = [0xaa, 0xbb];
    const spy = (bytes: Uint8Array): Uint8Array => {
      bytes.fill(draws.shift() ?? 0xcc);
      return bytes;
    };
    Object.defineProperty(globalThis.crypto, "getRandomValues", { value: spy, configurable: true });
    try {
      expect(newRowId(new Set([A, B]))).toBe("cccccccccccc");
    } finally {
      Object.defineProperty(globalThis.crypto, "getRandomValues", { value: real, configurable: true });
    }
  });
});

describe("isPackRowId and packRowIds", () => {
  it("know a well-formed id only", () => {
    expect(isPackRowId(A)).toBe(true);
    for (const bad of ["AAAAAAAAAAAA", "aaaa", `${A}0`, 5, null, undefined]) expect(isPackRowId(bad)).toBe(false);
    expect(packRowIds([{ id: A }, { id: "XYZ" }, "x", { id: B }, { id: A }])).toEqual(new Set([A, B]));
  });
});

describe("withRowIds", () => {
  it("fills missing and malformed ids, keeps valid ones, and leaves non-objects and the order alone", () => {
    const rows = [{ name: "Rope" }, { name: "Torch", id: A }, 5, { name: "Chalk", id: "XYZ" }, { name: "Lamp", id: 7 }];
    const out = withRowIds(rows);
    expect(out).toEqual([{ name: "Rope", id: ANY_ID }, rows[1], 5, { name: "Chalk", id: ANY_ID }, { name: "Lamp", id: ANY_ID }]);
    if (!Array.isArray(out)) throw new Error("not a list");
    expect(out[1]).toBe(rows[1]);
    const ids = out.flatMap((r: unknown) => (typeof r === "object" && r !== null && "id" in r ? [r.id] : []));
    expect(new Set(ids).size).toBe(4);
  });

  it("replaces the second of two duplicates, never the first, and never with an id a later row keeps", () => {
    const rows = [{ name: "Rope", id: A }, { name: "Torch", id: A }, { name: "Chalk", id: B }];
    const out = withRowIds(rows);
    if (!Array.isArray(out)) throw new Error("not a list");
    expect(out[0]).toBe(rows[0]);
    expect(out[2]).toBe(rows[2]);
    expect(out[1]).toEqual({ name: "Torch", id: ANY_ID });
    expect([A, B]).not.toContain(out[1].id);
  });

  it("returns the same list when every row already has a unique id, and a non-list as it is", () => {
    const rows = [{ name: "Rope", id: A }, "x", { name: "Torch", id: B }];
    expect(withRowIds(rows)).toBe(rows);
    expect(withRowIds([])).toEqual([]);
    expect(withRowIds("not a list")).toBe("not a list");
    expect(withRowIds(null)).toBeNull();
  });
});

describe("withStoredRowIds", () => {
  const stored = [
    { name: "Rope", quantity: 1, id: A },
    { name: "Torch", quantity: 2, id: B },
  ];

  it("gives a row without an id the stored id at its index when it is otherwise the same row", () => {
    expect(withStoredRowIds([{ name: "Rope", quantity: 1 }, { name: "Torch", quantity: 2, id: "XYZ" }], stored)).toEqual(stored);
  });

  it("leaves a changed row, a row with an id, a moved row and an id another row keeps alone", () => {
    const changed = { name: "Rope", quantity: 3 };
    const own = { name: "Torch", quantity: 2, id: "cccccccccccc" };
    const rows = [changed, own];
    expect(withStoredRowIds(rows, stored)).toBe(rows);
    // Torch moved to the front: no row equals the stored row at its index.
    const moved = [{ name: "Torch", quantity: 2 }, { name: "Rope", quantity: 1 }];
    expect(withStoredRowIds(moved, stored)).toBe(moved);
    // The second row has Rope's stored id already: the first does not take it too.
    const kept = [{ name: "Rope", quantity: 1 }, { name: "Rope", quantity: 1, id: A }];
    expect(withStoredRowIds(kept, stored)).toBe(kept);
  });

  it("takes no id from a stored row that has none, and leaves non-lists as they are", () => {
    const rows = [{ name: "Rope", quantity: 1 }];
    expect(withStoredRowIds(rows, [{ name: "Rope", quantity: 1 }])).toBe(rows);
    expect(withStoredRowIds(rows, null)).toBe(rows);
    expect(withStoredRowIds("x", stored)).toBe("x");
  });
});
