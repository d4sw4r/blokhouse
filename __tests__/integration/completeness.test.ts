import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { resetDb, prisma } from "./helpers";
import {
    loadCompletenessRules,
    missingFields,
    incompleteWhere,
    COMPLETENESS_INCLUDE,
    type CompletenessItem,
} from "@/lib/completeness";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

/** Ids matched by the Prisma where, and ids where missingFields reports something. */
async function both() {
    const rules = await loadCompletenessRules(prisma);
    const matched = await prisma.configurationItem.findMany({ where: incompleteWhere(rules), select: { id: true } });
    const all = (await prisma.configurationItem.findMany({ include: COMPLETENESS_INCLUDE })) as unknown as (CompletenessItem & { id: string; name: string })[];
    const byName = Object.fromEntries(all.map((i) => [i.name, missingFields(i, rules)]));
    return {
        whereIds: matched.map((i) => i.id).sort(),
        missingIds: all.filter((i) => missingFields(i, rules).length > 0).map((i) => i.id).sort(),
        byName,
    };
}

describe("completeness against PostgreSQL", () => {
    it("no rules: nothing is incomplete", async () => {
        const t = await prisma.itemType.create({ data: { name: "Server" } });
        await prisma.customField.create({ data: { name: "opt", label: "Optional", type: "STRING", required: false } });
        await prisma.configurationItem.create({ data: { name: "bare", itemTypeId: t.id } });
        await prisma.configurationItem.create({ data: { name: "untyped" } });

        const r = await both();
        expect(r.whereIds).toEqual([]);
        expect(r.missingIds).toEqual([]);
    });

    it("where and missingFields agree over a seeded mix; required flag changes apply on reload", async () => {
        const server = await prisma.itemType.create({
            data: { name: "Server", requireIp: true, requireMac: true, requireDescription: true, requireTag: true },
        });
        const switchT = await prisma.itemType.create({ data: { name: "Switch" } }); // only a type-specific field
        const plain = await prisma.itemType.create({ data: { name: "Plain" } }); // no rules at all
        const tag = await prisma.tag.create({ data: { name: "prod" } });
        const owner = await prisma.customField.create({
            data: { name: "owner", label: "Owner", type: "STRING", required: true, itemTypeId: switchT.id },
        });
        const cost = await prisma.customField.create({
            data: { name: "cost", label: "Cost center", type: "STRING", required: true },
        });

        const full = { ip: "10.0.0.1", mac: "aa:bb", description: "ok", tags: { connect: [{ id: tag.id }] } };
        const costOk = { customFieldValues: { create: [{ customFieldId: cost.id, value: "42" }] } };

        const mk = (name: string, data: Record<string, unknown>) =>
            prisma.configurationItem.create({ data: { name, ...data } });

        await mk("server-complete", { itemTypeId: server.id, ...full, ...costOk });
        await mk("server-empty-ip", { itemTypeId: server.id, ...full, ip: "", ...costOk });
        await mk("server-null-mac-no-tag", { itemTypeId: server.id, ...full, mac: null, tags: undefined, ...costOk });
        await mk("server-whitespace-desc", { itemTypeId: server.id, ...full, description: " ", ...costOk });
        await mk("switch-owner-empty", {
            itemTypeId: switchT.id,
            customFieldValues: { create: [{ customFieldId: owner.id, value: "" }, { customFieldId: cost.id, value: "1" }] },
        });
        await mk("switch-owner-zero", {
            itemTypeId: switchT.id,
            customFieldValues: { create: [{ customFieldId: owner.id, value: "0" }, { customFieldId: cost.id, value: "false" }] },
        });
        await mk("switch-no-values", { itemTypeId: switchT.id });
        await mk("plain-cost-ok", { itemTypeId: plain.id, ...costOk });
        await mk("plain-cost-empty", {
            itemTypeId: plain.id, customFieldValues: { create: [{ customFieldId: cost.id, value: "" }] },
        });
        await mk("untyped-cost-ok", { ...costOk });
        await mk("untyped-no-cost", { ip: null, mac: null, description: null });

        let r = await both();
        expect(r.byName).toEqual({
            "server-complete": [],
            "server-empty-ip": ["IP"],
            "server-null-mac-no-tag": ["MAC", "Tag"],
            "server-whitespace-desc": [],
            "switch-owner-empty": ["Owner"],
            "switch-owner-zero": [],
            "switch-no-values": ["Cost center", "Owner"],
            "plain-cost-ok": [],
            "plain-cost-empty": ["Cost center"],
            "untyped-cost-ok": [],
            "untyped-no-cost": ["Cost center"],
        });
        expect(r.missingIds).toHaveLength(6);
        expect(r.whereIds).toEqual(r.missingIds);

        // Flipping `required` takes effect on the next load, with no backfill.
        await prisma.customField.update({ where: { id: cost.id }, data: { required: false } });
        r = await both();
        expect(r.byName["untyped-no-cost"]).toEqual([]);
        expect(r.byName["switch-no-values"]).toEqual(["Owner"]);
        expect(r.missingIds).toHaveLength(4);
        expect(r.whereIds).toEqual(r.missingIds);

        // Deleting the type-specific field removes its rule too.
        await prisma.customField.delete({ where: { id: owner.id } });
        r = await both();
        expect(r.missingIds).toHaveLength(2);
        expect(r.whereIds).toEqual(r.missingIds);
    });
});
