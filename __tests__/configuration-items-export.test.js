import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
    default: {
        configurationItem: { findMany: vi.fn() },
        itemType: { findMany: vi.fn() },
        customField: { findMany: vi.fn() },
        apiToken: { findUnique: vi.fn() },
    },
}));
vi.mock("next-auth/next", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/authOptions", () => ({ default: {} }));

import { GET } from "../app/api/configuration-items/export/route.ts";
import prisma from "@/lib/prisma";
import { getServerSession } from "next-auth/next";

function request(qs) {
    return {
        url: `http://localhost:3000/api/configuration-items/export${qs}`,
        headers: { get: vi.fn(() => null) },
    };
}

async function exportWhere(qs) {
    const res = await GET(request(qs));
    expect(res.status).toBe(200);
    return prisma.configurationItem.findMany.mock.calls[0][0].where;
}

describe("GET /api/configuration-items/export filters", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        getServerSession.mockResolvedValue({ user: { id: "user-1", role: "USER" } });
        prisma.configurationItem.findMany.mockResolvedValue([]);
        prisma.itemType.findMany.mockResolvedValue([]);
        prisma.customField.findMany.mockResolvedValue([]);
    });

    it("returns 401 without authentication", async () => {
        getServerSession.mockResolvedValue(null);
        prisma.apiToken.findUnique.mockResolvedValue(null);
        const res = await GET(request(""));
        expect(res.status).toBe(401);
        expect(prisma.configurationItem.findMany).not.toHaveBeenCalled();
    });

    it("exports everything without filters", async () => {
        expect(await exportWhere("")).toEqual({});
    });

    it("filters by tagId like the list endpoint", async () => {
        expect(await exportWhere("?tagId=t1")).toEqual({ tags: { some: { id: "t1" } } });
    });

    it("searches name, description, IP and MAC like the list endpoint", async () => {
        expect(await exportWhere("?search=web")).toEqual({
            OR: [
                { name: { contains: "web", mode: "insensitive" } },
                { description: { contains: "web", mode: "insensitive" } },
                { ip: { contains: "web", mode: "insensitive" } },
                { mac: { contains: "web", mode: "insensitive" } },
            ],
        });
    });

    it("combines search, type, status and tag", async () => {
        const where = await exportWhere("?search=db&typeId=ty1&status=ACTIVE&tagId=t2&format=csv");
        expect(where.itemTypeId).toBe("ty1");
        expect(where.status).toBe("ACTIVE");
        expect(where.tags).toEqual({ some: { id: "t2" } });
        expect(where.OR).toHaveLength(4);
    });

    it("ANDs the incomplete clause into where for incomplete=true", async () => {
        prisma.itemType.findMany.mockResolvedValue([
            { id: "t1", requireIp: false, requireMac: false, requireDescription: false, requireTag: true },
        ]);
        expect(await exportWhere("?incomplete=true&status=ACTIVE")).toEqual({
            status: "ACTIVE",
            AND: [{ OR: [{ itemTypeId: "t1", OR: [{ tags: { none: {} } }] }] }],
        });
    });
});

describe("GET /api/configuration-items/export missing fields", () => {
    const at = new Date("2026-11-30T00:00:00.000Z");
    const item = (over) => ({
        id: "i1", name: "web-01", description: null, ip: null, mac: null, status: "ACTIVE",
        itemTypeId: "t1", itemType: { name: "Server" }, tags: [], customFieldValues: [],
        createdAt: at, updatedAt: at, ...over,
    });

    beforeEach(() => {
        vi.clearAllMocks();
        getServerSession.mockResolvedValue({ user: { id: "user-1", role: "USER" } });
        prisma.itemType.findMany.mockResolvedValue([
            { id: "t1", requireIp: true, requireMac: true, requireDescription: false, requireTag: true },
        ]);
        prisma.customField.findMany.mockResolvedValue([]);
        prisma.configurationItem.findMany.mockResolvedValue([
            item({}),
            item({ id: "i2", name: "web-02", ip: "10.0.0.2", mac: "00:11:22:33:44:55", tags: [{ id: "tg", name: "prod", color: null }] }),
        ]);
    });

    it("adds a Missing column to CSV, joined with \", \"", async () => {
        const csv = await (await GET(request("?format=csv"))).text();
        const [header, first, second] = csv.split("\n");
        expect(header.split(",").at(-1)).toBe("Missing");
        expect(first.endsWith(',"IP, MAC, Tag"')).toBe(true);
        expect(second.endsWith(",")).toBe(true);
    });

    it("adds missing to JSON", async () => {
        const data = await (await GET(request("?format=json"))).json();
        expect(data.map((i) => i.missing)).toEqual([["IP", "MAC", "Tag"], []]);
    });

    it("still checks tags with includeTags=false but does not export them", async () => {
        const data = await (await GET(request("?format=json&includeTags=false"))).json();
        expect(prisma.configurationItem.findMany.mock.calls[0][0].include.tags).toEqual({ select: { id: true } });
        expect(data.map((i) => i.missing)).toEqual([["IP", "MAC", "Tag"], []]);
        expect(data[1].tags).toEqual([]);
    });
});
