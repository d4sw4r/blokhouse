/**
 * Prisma `where` for listing configuration items, shared by GET /api/configuration-items and
 * its export so both filter the same way. Empty values add no condition.
 * `incompleteWhere` (from incompleteWhere() in lib/completeness) is ANDed in, so it can
 * coexist with the search `OR`.
 * @param {{ search?: string, typeId?: string, status?: string, tagId?: string, incompleteWhere?: Record<string, unknown> | null }} filters
 * @returns {Record<string, unknown>}
 */
export function buildConfigurationItemsWhere({ search = "", typeId = "", status = "", tagId = "", incompleteWhere = null } = {}) {
    const where = {};
    // Search across name, description, ip, and mac fields
    if (search) {
        where.OR = [
            { name: { contains: search, mode: "insensitive" } },
            { description: { contains: search, mode: "insensitive" } },
            { ip: { contains: search, mode: "insensitive" } },
            { mac: { contains: search, mode: "insensitive" } },
        ];
    }
    if (typeId) where.itemTypeId = typeId;
    if (status) where.status = status;
    if (tagId) where.tags = { some: { id: tagId } };
    if (incompleteWhere) where.AND = [incompleteWhere];
    return where;
}

/** True for the `incomplete` query values that turn the filter on: "true" or "1". */
export function isIncompleteParam(value) {
    return value === "true" || value === "1";
}
