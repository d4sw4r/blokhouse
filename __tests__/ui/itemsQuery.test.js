import { describe, it, expect } from "vitest";
import {
    DEFAULT_ITEMS_QUERY,
    PAGE_SIZES,
    defaultOrder,
    parseItemsQuery,
    serializeItemsQuery,
    toApiParams,
} from "../../lib/ui/itemsQuery.ts";

const full = {
    search: "web server",
    typeId: "t1",
    status: "MAINTENANCE",
    tagId: "tag9",
    sort: "name",
    order: "desc",
    page: 3,
    limit: 50,
    incomplete: true,
};

describe("itemsQuery", () => {
    it("defaults", () => {
        expect(DEFAULT_ITEMS_QUERY).toEqual({
            search: "", typeId: "", status: "ALL", tagId: "", sort: "created", order: "desc", page: 1, limit: 10,
            incomplete: false,
        });
        expect(PAGE_SIZES).toEqual([10, 25, 50, 100]);
        expect(serializeItemsQuery(DEFAULT_ITEMS_QUERY)).toBe("");
        expect(parseItemsQuery(new URLSearchParams(""))).toEqual(DEFAULT_ITEMS_QUERY);
    });

    it("round-trips a full query", () => {
        const s = serializeItemsQuery(full);
        expect(parseItemsQuery(new URLSearchParams(s))).toEqual(full);
    });

    it("omits default values when serializing", () => {
        expect(serializeItemsQuery({ ...DEFAULT_ITEMS_QUERY, page: 2 })).toBe("page=2");
    });

    it.each([
        ["page=0", "page"],
        ["page=abc", "page"],
        ["page=-3", "page"],
        ["limit=7", "limit"],
        ["limit=abc", "limit"],
        ["sort=x", "sort"],
        ["order=y", "order"],
        ["status=FOO", "status"],
    ])("falls back to default for %s", (qs, key) => {
        expect(parseItemsQuery(new URLSearchParams(qs))[key]).toBe(DEFAULT_ITEMS_QUERY[key]);
    });

    it.each([
        ["sort=name", "asc"],
        ["sort=ip", "asc"],
        ["sort=lastSeen", "desc"],
        ["sort=updated", "desc"],
        ["sort=name&order=bogus", "asc"],
        ["sort=bogus", "desc"],
    ])("a missing or invalid order means the sort's default order (%s -> %s)", (qs, order) => {
        expect(parseItemsQuery(new URLSearchParams(qs)).order).toBe(order);
    });

    it("omits order only when it is the sort's default order", () => {
        expect(serializeItemsQuery({ ...DEFAULT_ITEMS_QUERY, sort: "name", order: "asc" })).toBe("sort=name");
        expect(serializeItemsQuery({ ...DEFAULT_ITEMS_QUERY, sort: "name", order: "desc" })).toBe("sort=name&order=desc");
        expect(serializeItemsQuery({ ...DEFAULT_ITEMS_QUERY, sort: "lastSeen", order: "desc" })).toBe("sort=lastSeen");
        expect(serializeItemsQuery({ ...DEFAULT_ITEMS_QUERY, order: "asc" })).toBe("order=asc");
    });

    it("round-trips name descending with an explicit order=desc", () => {
        const q = { ...DEFAULT_ITEMS_QUERY, sort: "name", order: "desc" };
        const s = serializeItemsQuery(q);
        expect(s).toBe("sort=name&order=desc");
        expect(parseItemsQuery(new URLSearchParams(s))).toEqual(q);
    });

    it("toApiParams always sends page and limit and omits status for ALL", () => {
        const p = toApiParams(DEFAULT_ITEMS_QUERY);
        expect(p.get("page")).toBe("1");
        expect(p.get("limit")).toBe("10");
        expect(p.has("status")).toBe(false);
        expect(p.has("search")).toBe(false);
        expect(p.has("typeId")).toBe(false);
        expect(p.has("tagId")).toBe(false);
    });

    it("toApiParams emits sort with explicit order and set filters", () => {
        const p = toApiParams({ ...full, sort: "name", order: "asc" });
        expect(p.get("search")).toBe("web server");
        expect(p.get("typeId")).toBe("t1");
        expect(p.get("status")).toBe("MAINTENANCE");
        expect(p.get("tagId")).toBe("tag9");
        expect(p.get("sort")).toBe("name");
        expect(p.get("order")).toBe("asc");
        expect(p.get("page")).toBe("3");
        expect(p.get("limit")).toBe("50");
    });

    it("toApiParams sends order explicitly with sort", () => {
        const p = toApiParams(DEFAULT_ITEMS_QUERY);
        expect(p.get("sort")).toBe("created");
        expect(p.get("order")).toBe("desc");
    });

    it.each([
        ["incomplete=1", true],
        ["incomplete=true", true],
        ["incomplete=0", false],
        ["incomplete=false", false],
        ["incomplete=yes", false],
        ["incomplete=", false],
        ["", false],
    ])("parses %s as incomplete=%s", (qs, value) => {
        expect(parseItemsQuery(new URLSearchParams(qs)).incomplete).toBe(value);
    });

    it("serializes incomplete as 1 and omits it when false", () => {
        expect(serializeItemsQuery({ ...DEFAULT_ITEMS_QUERY, incomplete: true })).toBe("incomplete=1");
        expect(serializeItemsQuery({ ...DEFAULT_ITEMS_QUERY, incomplete: false })).toBe("");
    });

    it("toApiParams sends incomplete=true only when set", () => {
        expect(toApiParams({ ...DEFAULT_ITEMS_QUERY, incomplete: true }).get("incomplete")).toBe("true");
        expect(toApiParams(DEFAULT_ITEMS_QUERY).has("incomplete")).toBe(false);
    });

    it("defaultOrder", () => {
        for (const s of ["created", "updated", "lastSeen"]) expect(defaultOrder(s)).toBe("desc");
        for (const s of ["name", "ip", "status", "type"]) expect(defaultOrder(s)).toBe("asc");
    });
});
