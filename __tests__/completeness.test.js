import { describe, it, expect, vi } from "vitest";
import { missingFields, incompleteWhere, loadCompletenessRules, COMPLETENESS_INCLUDE } from "../lib/completeness";

const NO_RULES = { byType: {}, global: [] };

function item(overrides = {}) {
    return {
        itemTypeId: null,
        ip: "10.0.0.1",
        mac: "aa:bb:cc:dd:ee:ff",
        description: "a box",
        tags: [{ id: "t1" }],
        customFieldValues: [],
        ...overrides,
    };
}

function typeRules(overrides = {}) {
    return { ip: false, mac: false, description: false, tag: false, fields: [], ...overrides };
}

describe("missingFields", () => {
    it("returns nothing without rules", () => {
        expect(missingFields(item({ ip: null, tags: [] }), NO_RULES)).toEqual([]);
    });

    it("reports empty IP and missing tags for a type with ip+tag rules", () => {
        const rules = { byType: { T: typeRules({ ip: true, tag: true }) }, global: [] };
        expect(missingFields(item({ itemTypeId: "T", ip: "", tags: [] }), rules)).toEqual(["IP", "Tag"]);
    });

    it("treats null like an empty string and does not trim whitespace", () => {
        const rules = { byType: { T: typeRules({ mac: true, description: true }) }, global: [] };
        expect(missingFields(item({ itemTypeId: "T", mac: null, description: " " }), rules)).toEqual(["MAC"]);
    });

    it("counts a custom field value of \"\" as missing and \"0\" / \"false\" as present", () => {
        const rules = { byType: { T: typeRules({ fields: [{ id: "f1", label: "Owner" }] }) }, global: [] };
        expect(missingFields(item({ itemTypeId: "T", customFieldValues: [{ customFieldId: "f1", value: "" }] }), rules)).toEqual(["Owner"]);
        expect(missingFields(item({ itemTypeId: "T", customFieldValues: [] }), rules)).toEqual(["Owner"]);
        expect(missingFields(item({ itemTypeId: "T", customFieldValues: [{ customFieldId: "f1", value: "0" }] }), rules)).toEqual([]);
        expect(missingFields(item({ itemTypeId: "T", customFieldValues: [{ customFieldId: "f1", value: "false" }] }), rules)).toEqual([]);
    });

    it("applies only global fields to an item without a type", () => {
        const rules = {
            byType: { T: typeRules({ ip: true, fields: [{ id: "f1", label: "Owner" }] }) },
            global: [{ id: "g1", label: "Cost center" }],
        };
        expect(missingFields(item({ itemTypeId: null, ip: null }), rules)).toEqual(["Cost center"]);
    });

    it("applies only global fields to an item whose type has no rules", () => {
        const rules = { byType: {}, global: [{ id: "g1", label: "Cost center" }] };
        expect(missingFields(item({ itemTypeId: "other", ip: null }), rules)).toEqual(["Cost center"]);
    });

    it("orders standard fields first, then custom fields by label with globals merged", () => {
        const rules = {
            byType: {
                T: typeRules({
                    ip: true, mac: true, description: true, tag: true,
                    fields: [{ id: "f2", label: "Zone" }, { id: "f1", label: "Backup" }],
                }),
            },
            global: [{ id: "g1", label: "Owner" }, { id: "g2", label: "Asset tag" }],
        };
        const it_ = item({ itemTypeId: "T", ip: null, mac: "", description: null, tags: [] });
        expect(missingFields(it_, rules)).toEqual(["IP", "MAC", "Description", "Tag", "Asset tag", "Backup", "Owner", "Zone"]);
    });

    it("sorts custom field labels alphabetically regardless of case, ties by id", () => {
        const rules = {
            byType: {},
            global: [{ id: "g3", label: "Zone" }, { id: "g2", label: "owner" }, { id: "g1", label: "Owner" }, { id: "g0", label: "asset tag" }],
        };
        const labels = missingFields(item({ itemTypeId: null }), rules);
        expect(labels.slice(0, 1)).toEqual(["asset tag"]);
        expect(labels.at(-1)).toEqual("Zone");
        expect(labels).toHaveLength(4);
    });
});

describe("incompleteWhere", () => {
    it("matches nothing without rules", () => {
        expect(incompleteWhere(NO_RULES)).toEqual({ id: { in: [] } });
    });

    it("matches nothing when the only types have no rule", () => {
        expect(incompleteWhere({ byType: { T: typeRules() }, global: [] })).toEqual({ id: { in: [] } });
    });

    it("builds an OR of type conditions and global conditions", () => {
        const rules = {
            byType: { T: typeRules({ ip: true, tag: true, fields: [{ id: "f1", label: "Owner" }] }) },
            global: [{ id: "g1", label: "Cost center" }],
        };
        expect(incompleteWhere(rules)).toEqual({
            OR: [
                {
                    itemTypeId: "T",
                    OR: [
                        { OR: [{ ip: null }, { ip: "" }] },
                        { tags: { none: {} } },
                        { customFieldValues: { none: { customFieldId: "f1", value: { not: "" } } } },
                    ],
                },
                { OR: [{ customFieldValues: { none: { customFieldId: "g1", value: { not: "" } } } }] },
            ],
        });
    });

    it("uses mac and description conditions", () => {
        const rules = { byType: { T: typeRules({ mac: true, description: true }) }, global: [] };
        expect(incompleteWhere(rules)).toEqual({
            OR: [{
                itemTypeId: "T",
                OR: [
                    { OR: [{ mac: null }, { mac: "" }] },
                    { OR: [{ description: null }, { description: "" }] },
                ],
            }],
        });
    });
});

describe("loadCompletenessRules", () => {
    it("builds rules from two queries", async () => {
        const db = {
            itemType: {
                findMany: vi.fn().mockResolvedValue([
                    { id: "T", requireIp: true, requireMac: false, requireDescription: false, requireTag: false },
                    { id: "U", requireIp: false, requireMac: false, requireDescription: false, requireTag: false },
                ]),
            },
            customField: {
                findMany: vi.fn().mockResolvedValue([
                    { id: "f1", label: "Owner", itemTypeId: "T" },
                    { id: "f2", label: "Rack", itemTypeId: "V" },
                    { id: "g1", label: "Cost center", itemTypeId: null },
                ]),
            },
        };
        const rules = await loadCompletenessRules(db);
        expect(db.itemType.findMany).toHaveBeenCalledTimes(1);
        expect(db.customField.findMany).toHaveBeenCalledTimes(1);
        expect(db.customField.findMany.mock.calls[0][0].where).toEqual({ required: true });
        expect(rules.global).toEqual([{ id: "g1", label: "Cost center" }]);
        expect(rules.byType.T).toEqual({ ip: true, mac: false, description: false, tag: false, fields: [{ id: "f1", label: "Owner" }] });
        expect(rules.byType.V).toEqual({ ip: false, mac: false, description: false, tag: false, fields: [{ id: "f2", label: "Rack" }] });
        expect(rules.byType.U).toBeUndefined();
    });
});

describe("COMPLETENESS_INCLUDE", () => {
    it("loads tag ids and custom field values", () => {
        expect(COMPLETENESS_INCLUDE).toEqual({
            tags: { select: { id: true } },
            customFieldValues: { select: { customFieldId: true, value: true } },
        });
    });
});
