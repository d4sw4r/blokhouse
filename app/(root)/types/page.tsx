'use client';

import { useEffect, useState } from 'react';
import { Shapes } from 'lucide-react';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { SkeletonTable } from '@/components/Skeleton';

type RuleFlag = 'requireIp' | 'requireMac' | 'requireDescription' | 'requireTag';
type RuleFlags = Record<RuleFlag, boolean>;

interface ItemType extends Partial<RuleFlags> {
    id: string;
    name: string;
    description?: string | null;
}

/** Completeness rules: items of the type missing these show as incomplete. Saving is never blocked. */
const RULES: { flag: RuleFlag; label: string; short: string }[] = [
    { flag: 'requireIp', label: 'Require IP', short: 'IP' },
    { flag: 'requireMac', label: 'Require MAC', short: 'MAC' },
    { flag: 'requireDescription', label: 'Require description', short: 'Description' },
    { flag: 'requireTag', label: 'Require at least one tag', short: 'Tag' },
];

const NO_RULES: RuleFlags = { requireIp: false, requireMac: false, requireDescription: false, requireTag: false };
const EMPTY_FORM = { name: '', description: '', ...NO_RULES };

function RuleCheckboxes({
    idPrefix,
    value,
    onChange,
}: {
    idPrefix: string;
    value: RuleFlags;
    onChange: (flag: RuleFlag, checked: boolean) => void;
}) {
    return (
        <fieldset className="min-w-0">
            <legend className="text-sm font-medium text-text">Required fields</legend>
            <p className="mt-0.5 text-xs text-muted">Items of this type without these show as incomplete. Saving is never blocked.</p>
            <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
                {RULES.map((r) => (
                    <label
                        key={r.flag}
                        htmlFor={`${idPrefix}-${r.flag}`}
                        className="flex min-h-9 items-center gap-2 text-sm text-text max-sm:min-h-11"
                    >
                        <Checkbox
                            id={`${idPrefix}-${r.flag}`}
                            checked={value[r.flag]}
                            onCheckedChange={(c) => onChange(r.flag, c === true)}
                        />
                        {r.label}
                    </label>
                ))}
            </div>
        </fieldset>
    );
}

const flagsOf = (type: ItemType): RuleFlags => ({
    requireIp: type.requireIp === true,
    requireMac: type.requireMac === true,
    requireDescription: type.requireDescription === true,
    requireTag: type.requireTag === true,
});

export default function TypesPage() {
    const [types, setTypes] = useState<ItemType[]>([]);
    const [loading, setLoading] = useState(true);
    const [newType, setNewType] = useState(EMPTY_FORM);
    const [editingTypeId, setEditingTypeId] = useState<string | null>(null);
    const [editingTypeData, setEditingTypeData] = useState(EMPTY_FORM);
    const [typeToDelete, setTypeToDelete] = useState<ItemType | null>(null);

    const fetchTypes = async () => {
        try {
            const res = await fetch('/api/types');
            const data = await res.json();
            if (Array.isArray(data)) {
                setTypes(data);
            } else {
                console.error('Unexpected response:', data);
                setTypes([]);
            }
        } catch (error) {
            console.error('Error fetching types:', error);
        }
    };

    // Fetch the available types when the component mounts
    useEffect(() => {
        const load = async () => { await fetchTypes(); setLoading(false); };
        load();
    }, []);

    const createType = async () => {
        const res = await fetch('/api/types', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(newType),
        });
        const created = await res.json();
        setTypes((prev) => [...prev, created]);
        setNewType(EMPTY_FORM);
    };

    const deleteType = async (id: string) => {
        await fetch(`/api/types/${id}`, { method: 'DELETE' });
        setTypes((prev) => prev.filter((t) => t.id !== id));
    };

    const startEditing = (type: ItemType) => {
        setEditingTypeId(type.id);
        setEditingTypeData({ name: type.name, description: type.description || '', ...flagsOf(type) });
    };

    const cancelEditing = () => {
        setEditingTypeId(null);
        setEditingTypeData(EMPTY_FORM);
    };

    const updateType = async (id: string) => {
        const res = await fetch(`/api/types/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(editingTypeData),
        });
        const updated = await res.json();
        setTypes((prev) => prev.map((t) => (t.id === id ? updated : t)));
        cancelEditing();
    };

    return (
        <div>
            <PageHeader
                title="Configuration item types"
                description="The categories that configuration items are grouped under."
            />

            <Panel title="Add new type" className="mb-6">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
                    <Field label="Name" htmlFor="new-type-name">
                        <Input
                            id="new-type-name"
                            type="text"
                            placeholder="Name"
                            value={newType.name}
                            onChange={(e) => setNewType({ ...newType, name: e.target.value })}
                        />
                    </Field>
                    <Field label="Description" htmlFor="new-type-description">
                        <Input
                            id="new-type-description"
                            type="text"
                            placeholder="Description"
                            value={newType.description}
                            onChange={(e) => setNewType({ ...newType, description: e.target.value })}
                        />
                    </Field>
                    <Button onClick={createType}>Add type</Button>
                </div>
                <div className="mt-4">
                    <RuleCheckboxes
                        idPrefix="new-type"
                        value={newType}
                        onChange={(flag, checked) => setNewType({ ...newType, [flag]: checked })}
                    />
                </div>
            </Panel>

            <Panel title="Existing types" padded={false}>
                {loading ? (
                    <div className="p-4"><SkeletonTable rows={3} /></div>
                ) : types.length === 0 ? (
                    <div className="p-4">
                        <EmptyState
                            icon={Shapes}
                            title="No types yet"
                            description="Add a type above to categorise your configuration items."
                        />
                    </div>
                ) : (
                    <ul className="divide-y divide-border">
                        {types.map((type) => (
                            <li
                                key={type.id}
                                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                            >
                                {editingTypeId === type.id ? (
                                    <div className="min-w-0 flex-1 space-y-3">
                                        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                                            <Input
                                                type="text"
                                                aria-label="Type name"
                                                placeholder="Name"
                                                value={editingTypeData.name}
                                                onChange={(e) =>
                                                    setEditingTypeData({ ...editingTypeData, name: e.target.value })
                                                }
                                            />
                                            <Input
                                                type="text"
                                                aria-label="Type description"
                                                placeholder="Description"
                                                value={editingTypeData.description}
                                                onChange={(e) =>
                                                    setEditingTypeData({ ...editingTypeData, description: e.target.value })
                                                }
                                            />
                                        </div>
                                        <RuleCheckboxes
                                            idPrefix={`edit-type-${type.id}`}
                                            value={editingTypeData}
                                            onChange={(flag, checked) =>
                                                setEditingTypeData({ ...editingTypeData, [flag]: checked })
                                            }
                                        />
                                    </div>
                                ) : (
                                    <div className="min-w-0 flex-1">
                                        <h3 className="text-sm font-semibold break-words text-text">{type.name}</h3>
                                        {type.description && (
                                            <p className="mt-0.5 text-sm break-words text-muted">{type.description}</p>
                                        )}
                                        {RULES.some((r) => type[r.flag]) && (
                                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                                <span className="text-xs text-muted">Required:</span>
                                                {RULES.filter((r) => type[r.flag]).map((r) => (
                                                    <Badge key={r.flag} tone="accent">{r.short}</Badge>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                )}
                                <div className="flex shrink-0 gap-2">
                                    {editingTypeId === type.id ? (
                                        <>
                                            <Button size="sm" onClick={() => updateType(type.id)}>Save</Button>
                                            <Button size="sm" onClick={cancelEditing} variant="secondary">
                                                Cancel
                                            </Button>
                                        </>
                                    ) : (
                                        <>
                                            <Button size="sm" variant="secondary" onClick={() => startEditing(type)}>
                                                Edit
                                            </Button>
                                            <Button size="sm" variant="danger" onClick={() => setTypeToDelete(type)}>
                                                Delete
                                            </Button>
                                        </>
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </Panel>

            <ConfirmDialog
                open={typeToDelete !== null}
                onOpenChange={(open) => {
                    if (!open) setTypeToDelete(null);
                }}
                title="Delete type?"
                description={typeToDelete ? `Delete the type "${typeToDelete.name}"?` : ""}
                confirmLabel="Delete type"
                tone="danger"
                onConfirm={() => {
                    if (typeToDelete) deleteType(typeToDelete.id);
                }}
            />
        </div>
    );
}
