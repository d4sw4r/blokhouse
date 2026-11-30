// Data quality: which fields an item should have, computed at query time from the rules
// on item types (requireIp, …) and from custom fields marked `required`. Never enforced on save.
//
// A value is missing when it is null or "" (no trimming), both here and in the Prisma `where`,
// so `incompleteWhere` matches an item exactly when `missingFields` returns something.
import type { Prisma, PrismaClient } from "@/src/generated/prisma/client";

export interface RequiredField { id: string; label: string }
/** `fields` = required custom fields specific to this type. */
export interface TypeRules { ip: boolean; mac: boolean; description: boolean; tag: boolean; fields: RequiredField[] }
export interface CompletenessRules { byType: Record<string, TypeRules>; global: RequiredField[] }
export interface CompletenessItem {
    itemTypeId: string | null;
    ip: string | null;
    mac: string | null;
    description: string | null;
    tags: unknown[];
    customFieldValues: { customFieldId: string; value: string }[];
}

type StandardKey = "ip" | "mac" | "description";
const STANDARD: { key: StandardKey; label: string }[] = [
    { key: "ip", label: "IP" },
    { key: "mac", label: "MAC" },
    { key: "description", label: "Description" },
];

/** Prisma include fragment that loads what missingFields needs. */
export const COMPLETENESS_INCLUDE = {
    tags: { select: { id: true } },
    customFieldValues: { select: { customFieldId: true, value: true } },
} satisfies Prisma.ConfigurationItemInclude;

/** Loads all rules in two queries; call once per request, never per item. */
export async function loadCompletenessRules(
    db: Pick<PrismaClient, "itemType" | "customField">
): Promise<CompletenessRules> {
    const [types, fields] = await Promise.all([
        db.itemType.findMany({
            select: { id: true, requireIp: true, requireMac: true, requireDescription: true, requireTag: true },
        }),
        db.customField.findMany({
            where: { required: true },
            select: { id: true, label: true, itemTypeId: true },
        }),
    ]);

    const byType: Record<string, TypeRules> = {};
    const rulesFor = (typeId: string) =>
        (byType[typeId] ??= { ip: false, mac: false, description: false, tag: false, fields: [] });

    for (const t of types) {
        if (t.requireIp || t.requireMac || t.requireDescription || t.requireTag) {
            Object.assign(rulesFor(t.id), {
                ip: t.requireIp, mac: t.requireMac, description: t.requireDescription, tag: t.requireTag,
            });
        }
    }
    const global: RequiredField[] = [];
    for (const f of fields) {
        const field = { id: f.id, label: f.label };
        if (f.itemTypeId === null) global.push(field);
        else rulesFor(f.itemTypeId).fields.push(field);
    }
    return { byType, global };
}

const isMissing = (v: string | null | undefined) => v === null || v === undefined || v === "";

const byLabel = (a: RequiredField, b: RequiredField) =>
    a.label.localeCompare(b.label) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Display labels of what the item lacks: "IP", "MAC", "Description", "Tag", then custom field labels A–Z. */
export function missingFields(item: CompletenessItem, rules: CompletenessRules): string[] {
    const type = item.itemTypeId ? rules.byType[item.itemTypeId] : undefined;
    const missing: string[] = [];

    if (type) {
        for (const s of STANDARD) {
            if (type[s.key] && isMissing(item[s.key])) missing.push(s.label);
        }
        if (type.tag && item.tags.length === 0) missing.push("Tag");
    }

    const present = new Set(
        item.customFieldValues.filter((v) => !isMissing(v.value)).map((v) => v.customFieldId)
    );
    const fields = [...(type?.fields ?? []), ...rules.global].sort(byLabel);
    for (const f of fields) {
        if (!present.has(f.id)) missing.push(f.label);
    }
    return missing;
}

const fieldMissing = (id: string) => ({
    customFieldValues: { none: { customFieldId: id, value: { not: "" } } },
});

/** Prisma where matching incomplete items; `{ id: { in: [] } }` when no rule exists. */
export function incompleteWhere(rules: CompletenessRules): Record<string, unknown> {
    const or: Record<string, unknown>[] = [];

    for (const [typeId, t] of Object.entries(rules.byType)) {
        const conditions: Record<string, unknown>[] = [];
        for (const s of STANDARD) {
            if (t[s.key]) conditions.push({ OR: [{ [s.key]: null }, { [s.key]: "" }] });
        }
        if (t.tag) conditions.push({ tags: { none: {} } });
        for (const f of t.fields) conditions.push(fieldMissing(f.id));
        if (conditions.length > 0) or.push({ itemTypeId: typeId, OR: conditions });
    }
    if (rules.global.length > 0) or.push({ OR: rules.global.map((f) => fieldMissing(f.id)) });

    return or.length > 0 ? { OR: or } : { id: { in: [] } };
}

const RULE_FLAGS = ["requireIp", "requireMac", "requireDescription", "requireTag"] as const;
export type RuleFlag = (typeof RULE_FLAGS)[number];

/** The item type rule flags present in a request body as booleans; anything else is ignored. */
export function ruleFlagsFrom(body: unknown): Partial<Record<RuleFlag, boolean>> {
    const flags: Partial<Record<RuleFlag, boolean>> = {};
    if (body && typeof body === "object") {
        for (const key of RULE_FLAGS) {
            const value = (body as Record<string, unknown>)[key];
            if (typeof value === "boolean") flags[key] = value;
        }
    }
    return flags;
}
