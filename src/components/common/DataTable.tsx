import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, SlidersHorizontal } from 'lucide-react';

export interface DataTableColumn<T> {
  id: string;
  label: string;
  cell: (row: T) => React.ReactNode;
  sortValue?: (row: T) => string | number | null;
  align?: 'left' | 'right';
  defaultHidden?: boolean;
}

interface DataTableProps<T> {
  rows: T[];
  columns: DataTableColumn<T>[];
  getRowId: (row: T) => string;
  ariaLabel: string;
  rowCountLabel?: string;
  initialSort?: { id: string; direction: 'asc' | 'desc' };
  rowClassName?: (row: T) => string;
}

type SortState = { id: string; direction: 'asc' | 'desc' } | null;

const compareValues = (left: string | number | null, right: string | number | null): number => {
  if (left === null) return right === null ? 0 : 1;
  if (right === null) return -1;
  if (typeof left === 'number' && typeof right === 'number') return left - right;
  return String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: 'base' });
};

export function DataTable<T>({
  rows,
  columns,
  getRowId,
  ariaLabel,
  rowCountLabel,
  initialSort = null,
  rowClassName,
}: DataTableProps<T>) {
  const [sort, setSort] = useState<SortState>(initialSort);
  const [visibility, setVisibility] = useState<Record<string, boolean>>({});
  const visibleColumns = columns.filter((column) => visibility[column.id] ?? !column.defaultHidden);
  const sortedRows = useMemo(() => {
    if (!sort) return rows;
    const column = columns.find((item) => item.id === sort.id);
    if (!column?.sortValue) return rows;
    return rows.map((row, index) => ({ row, index }))
      .sort((left, right) => {
        const leftValue = column.sortValue!(left.row);
        const rightValue = column.sortValue!(right.row);
        if (leftValue === null || rightValue === null) return compareValues(leftValue, rightValue);
        const result = compareValues(leftValue, rightValue);
        return (sort.direction === 'asc' ? result : -result) || left.index - right.index;
      })
      .map(({ row }) => row);
  }, [columns, rows, sort]);

  const toggleSort = (id: string) => {
    setSort((current) => current?.id === id
      ? { id, direction: current.direction === 'asc' ? 'desc' : 'asc' }
      : { id, direction: 'asc' });
  };

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between gap-3 px-3 py-2">
        {rowCountLabel && <p className="text-xs text-slate-500">{rows.length} {rows.length === 1 ? rowCountLabel.replace(/s$/, '') : rowCountLabel}</p>}
        <details className="relative ml-auto">
          <summary className="workspace-control flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">
            <SlidersHorizontal className="h-3.5 w-3.5" />Columns
          </summary>
          <fieldset className="absolute right-0 top-full z-20 mt-2 min-w-48 rounded-lg border border-slate-200 bg-white p-3 shadow-lg">
            <legend className="px-1 text-xs font-semibold text-slate-700">Show columns</legend>
            <div className="mt-1 space-y-2">
              {columns.map((column) => {
                const checked = visibility[column.id] ?? !column.defaultHidden;
                return <label key={column.id} className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={checked} disabled={checked && visibleColumns.length === 1} onChange={(event) => setVisibility((current) => ({ ...current, [column.id]: event.target.checked }))} />
                  {column.label}
                </label>;
              })}
            </div>
          </fieldset>
        </details>
      </div>
      <div className="max-h-[min(70vh,56rem)] overflow-auto">
        <table aria-label={ariaLabel} className="w-full min-w-[640px] text-left text-sm">
          <thead className="sticky top-0 z-10 bg-slate-50 text-xs text-slate-600">
            <tr>{visibleColumns.map((column) => {
              const activeSort = sort?.id === column.id;
              const ariaSort = activeSort ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none';
              return <th key={column.id} scope="col" aria-sort={column.sortValue ? ariaSort : undefined} className={`px-3 py-2 font-medium ${column.align === 'right' ? 'text-right' : 'text-left'}`}>
                {column.sortValue ? <button type="button" onClick={() => toggleSort(column.id)} className="inline-flex items-center gap-1 font-medium hover:text-slate-900 focus-visible:outline focus-visible:outline-2">
                  {column.label}
                  {activeSort && (sort.direction === 'asc' ? <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />)}
                  <span className="sr-only">{activeSort ? `, sorted ${sort.direction === 'asc' ? 'ascending' : 'descending'}` : ', sortable'}</span>
                </button> : column.label}
              </th>;
            })}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sortedRows.map((row) => <tr key={getRowId(row)} className={`hover:bg-slate-50 ${rowClassName?.(row) || ''}`}>
              {visibleColumns.map((column) => <td key={column.id} className={`px-3 py-2.5 align-middle ${column.align === 'right' ? 'text-right' : ''}`}>{column.cell(row)}</td>)}
            </tr>)}
          </tbody>
        </table>
      </div>
    </section>
  );
}
