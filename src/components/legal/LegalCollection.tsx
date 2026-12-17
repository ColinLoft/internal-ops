import { useEffect, useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { useLegal } from './legalStore';
import { KINDS, type Kind, type Row } from './legalModel';
import { Button, DataTable, Drawer, Empty, RecordDetail, focusParam, setFocusParam, str, type Column } from './LegalUI';

/** A table of one record kind with a side panel for the selected record. */
export function RecordCollection({ kind, rows, columns, label, emptyTitle, emptyBody, addLabel, preset, fixed, detail, subtitle, toolbar, canAdd = true }: {
  kind: Kind; rows: Row[]; columns: Column[]; label: string; emptyTitle: string; emptyBody: ReactNode; addLabel?: string;
  preset?: Record<string, string>; fixed?: Record<string, unknown>; toolbar?: ReactNode; canAdd?: boolean;
  /** Extra content shown in the side panel above the standard fields. */
  detail?: (row: Row) => ReactNode; subtitle?: (row: Row) => ReactNode;
}) {
  const { openForm } = useLegal();
  const def = KINDS[kind];
  const [selected, setSelected] = useState<string | null>(() => focusParam());
  useEffect(() => {
    const sync = () => setSelected(focusParam());
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const select = (id: string | null) => { setSelected(id); setFocusParam(id); };
  const row = selected ? rows.find((item) => item.id === selected) : null;
  const add = canAdd ? <Button kind="primary" icon={<Plus />} onClick={() => openForm({ kind, preset, fixed, onSaved: (saved) => select(saved.id) })}>{addLabel ?? `Add ${def.noun}`}</Button> : null;
  return <div className="lg-collection" data-open={row ? true : undefined}>
    <div className="lg-collection-list">
      {(toolbar || add) && <div className="lg-toolbar">{toolbar}<span className="lg-spacer" />{add}</div>}
      <DataTable label={label} rows={rows} columns={columns} onOpen={(item) => select(item.id)} selectedId={selected}
        empty={<Empty title={emptyTitle} action={add}>{emptyBody}</Empty>} />
    </div>
    {row && <Drawer title={str(row[def.titleKey]) || def.noun} subtitle={subtitle?.(row)} onClose={() => select(null)}>
      <RecordDetail kind={kind} row={row} onDeleted={() => select(null)}>{detail?.(row)}</RecordDetail>
    </Drawer>}
  </div>;
}
