// app/api/types/[id]/route.js
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { ruleFlagsFrom } from "@/lib/completeness";

export async function GET(request, { params }) {
    const { response } = await requireAuth(request, "read");
    if (response) return response;

    const { id } = await params;
    const type = await prisma.itemType.findUnique({ where: { id } });
    if (!type) {
        return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
    }
    return new Response(JSON.stringify(type), { status: 200 });
}

export async function PUT(request, { params }) {
    const { response } = await requireAuth(request, "write");
    if (response) return response;

    const { id } = await params;
    const body = await request.json();
    const { name, description } = body;

    try {
        const updatedType = await prisma.itemType.update({
            where: { id },
            data: { name, description, ...ruleFlagsFrom(body) },
        });
        return new Response(JSON.stringify(updatedType), { status: 200 });
    } catch (error) {
        console.log(error)
        return new Response(JSON.stringify({ error: "Update failed" }), { status: 500 });
    }
}

export async function DELETE(request, { params }) {
    const { response } = await requireAuth(request, "write");
    if (response) return response;

    const { id } = await params;
    try {
        await prisma.itemType.delete({ where: { id } });
        return new Response(JSON.stringify({ message: "Deleted" }), { status: 200 });
    } catch (error) {
        console.log(error)
        return new Response(JSON.stringify({ error: "Delete failed" }), { status: 500 });
    }
}
