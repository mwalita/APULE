/**
 * Table with a filter arrow beside each heading (like Excel's AutoFilter) and 20 / 50 / 100 rows per page (20 by default, remembered per table).
 *  - server mode (`source`): only the visible page is fetched; filters are sent as f_<column>=value (see server/services/table.ts)
 *  - client mode (`rows`): small lists are filtered and paged in memory
 */
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import CheckIcon from '@mui/icons-material/Check';
import FilterAltIcon from '@mui/icons-material/FilterAlt';
import FilterAltOffOutlinedIcon from '@mui/icons-material/FilterAltOffOutlined';
import {
  Box,
  Button,
  ButtonBase,
  InputAdornment,
  LinearProgress,
  ListItemIcon,
  MenuItem,
  MenuList,
  Popover,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Typography,
  type SxProps,
} from '@mui/material';
import { keepPreviousData } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { INK } from '../theme.ts';
import { useApi } from '../util.tsx';

export type ColumnFilter = 'text' | 'number' | 'date' | { options: { value: string; label: string }[] } | false;

export interface Column<T> {
  key: string;
  label: ReactNode;
  filter?: ColumnFilter;
  align?: 'left' | 'right' | 'center';
  width?: number | string;
  nowrap?: boolean;
  render?: (row: T) => ReactNode;
  /** value used for client-side filtering (defaults to row[key]) */
  value?: (row: T) => unknown;
}

interface Props<T> {
  /** remembers the chosen page size, e.g. "students" */
  id: string;
  columns: Column<T>[];
  rowKey: (row: T) => string | number;
  onRowClick?: (row: T) => void;
  rowSx?: (row: T) => SxProps | undefined;
  /** server mode */
  source?: { queryKey: unknown[]; path: string; params?: Record<string, string | undefined> };
  /** client mode */
  rows?: T[];
  /** receives the server response (or { rows, total } in client mode), e.g. to show totals */
  onData?: (data: any) => void;
  emptyText?: string;
  size?: 'small' | 'medium';
  maxHeight?: number | string;
}

const PAGE_SIZES = [20, 50, 100];

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function matches(kind: ColumnFilter, cell: unknown, f: string) {
  if (!f) return true;
  const text = cell === null || cell === undefined ? '' : String(cell);
  if (kind === 'number') {
    const digits = f.replace(/\D/g, '');
    return !digits || text.replace(/\D/g, '').includes(digits);
  }
  if (kind === 'date') return text.startsWith(f);
  if (kind && typeof kind === 'object') {
    if (f === 'positive') return Number(cell) > 0;
    if (f === 'zero') return Number(cell) === 0;
    if (f === 'negative') return Number(cell) < 0;
    return text === f;
  }
  return text.toLowerCase().includes(f.toLowerCase());
}

export function DataTable<T>({ id, columns, rowKey, onRowClick, rowSx, source, rows, onData, emptyText = 'Nothing to show.', size = 'small', maxHeight }: Props<T>) {
  const [pageSize, setPageSize] = useState(() => Number(localStorage.getItem(`apule.pageSize.${id}`)) || 20);
  const [page, setPage] = useState(0);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const debounced = useDebounced(filters);
  const active = Object.values(filters).some((v) => v);

  // back to the first page whenever the filters or the data source change
  const sourceKey = JSON.stringify(source?.params ?? {});
  useEffect(() => setPage(0), [JSON.stringify(debounced), sourceKey, pageSize]);

  // ---- server mode
  const qs = useMemo(() => {
    if (!source) return '';
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(source.params ?? {})) if (v !== undefined && v !== '') p.set(k, v);
    p.set('limit', String(pageSize));
    p.set('offset', String(page * pageSize));
    for (const [k, v] of Object.entries(debounced)) if (v) p.set(`f_${k}`, v);
    return p.toString();
  }, [source, pageSize, page, debounced]);
  // The first load shows the centred loading indicator; later filtering/paging only the thin bar above the table.
  const loadedOnce = useRef(false);
  const server = useApi<any>(source ? [...source.queryKey, qs] : ['__none'], source ? `${source.path}?${qs}` : null, {
    placeholderData: keepPreviousData,
    meta: { silent: loadedOnce.current },
  });
  if (server.data) loadedOnce.current = true;

  // ---- client mode
  const local = useMemo(() => {
    if (!rows) return null;
    const filtered = rows.filter((r) =>
      columns.every((c) => !c.filter || matches(c.filter, c.value ? c.value(r) : (r as any)[c.key], debounced[c.key] ?? '')),
    );
    return { rows: filtered.slice(page * pageSize, page * pageSize + pageSize), total: filtered.length, all: filtered };
  }, [rows, columns, debounced, page, pageSize]);

  const data = source ? server.data : local;
  const visible: T[] = data?.rows ?? [];
  const total: number = data?.total ?? data?.count ?? 0;
  useEffect(() => {
    if (data && onData) onData(data);
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Box>
      <Box sx={{ height: 3 }}>{source && server.isFetching && <LinearProgress sx={{ height: 3 }} />}</Box>
      <TableContainer sx={{ maxHeight }}>
        <Table size={size} stickyHeader={!!maxHeight}>
          <TableHead>
            <TableRow>
              {columns.map((c) => (
                <TableCell key={c.key} align={c.align} sx={{ width: c.width, whiteSpace: 'nowrap' }}>
                  {c.filter ? (
                    <HeaderFilter
                      label={c.label}
                      kind={c.filter}
                      align={c.align}
                      value={filters[c.key] ?? ''}
                      onChange={(v) => setFilters((f) => ({ ...f, [c.key]: v }))}
                    />
                  ) : (
                    c.label
                  )}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {visible.map((r) => (
              <TableRow
                key={rowKey(r)}
                hover={!!onRowClick}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                sx={{ cursor: onRowClick ? 'pointer' : undefined, ...(rowSx?.(r) as object) }}
              >
                {columns.map((c) => (
                  <TableCell key={c.key} align={c.align} sx={{ whiteSpace: c.nowrap ? 'nowrap' : undefined }}>
                    {c.render ? c.render(r) : String((r as any)[c.key] ?? '')}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {data && !visible.length && (
        <Typography sx={{ p: 2 }} color="text.secondary">
          {active ? 'Nothing matches these filters.' : emptyText}
        </Typography>
      )}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: `1px solid ${INK.border}`, pl: 1 }}>
        <Box>
          {active && (
            <Button size="small" startIcon={<FilterAltOffOutlinedIcon />} onClick={() => setFilters({})}>
              Clear filters
            </Button>
          )}
        </Box>
        <TablePagination
          component="div"
          count={total}
          page={total && page * pageSize >= total ? 0 : page}
          rowsPerPage={pageSize}
          rowsPerPageOptions={PAGE_SIZES}
          labelRowsPerPage="Rows per page"
          onPageChange={(_, p) => setPage(p)}
          onRowsPerPageChange={(e) => {
            const n = Number(e.target.value);
            localStorage.setItem(`apule.pageSize.${id}`, String(n));
            setPageSize(n);
          }}
        />
      </Box>
    </Box>
  );
}

/** Column heading with a small arrow that opens the column's filter. A funnel replaces the arrow while a filter is set. */
function HeaderFilter({ label, kind, value, onChange, align }: { label: ReactNode; kind: Exclude<ColumnFilter, false>; value: string; onChange: (v: string) => void; align?: string }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const active = !!value;
  const close = () => setAnchor(null);
  const shown = typeof kind === 'object' ? kind.options.find((o) => o.value === value)?.label ?? value : value;
  return (
    <>
      <ButtonBase
        onClick={(e) => setAnchor(e.currentTarget)}
        title={active ? `Filtered: ${shown}. Click to change.` : 'Filter this column'}
        aria-label={`Filter ${typeof label === 'string' ? label : 'column'}`}
        sx={{
          font: 'inherit',
          color: 'inherit',
          gap: 0.25,
          borderRadius: 1,
          px: 0.5,
          mx: -0.5,
          py: 0.25,
          flexDirection: align === 'right' ? 'row-reverse' : 'row',
          '&:hover': { bgcolor: 'rgba(45,79,224,0.08)' },
          '& .arrow': { fontSize: 18, color: active ? 'primary.main' : INK.muted, opacity: active ? 1 : 0.75 },
          '&:hover .arrow': { opacity: 1 },
        }}
      >
        <span>{label}</span>
        {active ? <FilterAltIcon className="arrow" sx={{ fontSize: '16px !important' }} /> : <ArrowDropDownIcon className="arrow" />}
      </ButtonBase>
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: align === 'right' ? 'right' : 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: align === 'right' ? 'right' : 'left' }}
        slotProps={{ paper: { sx: { mt: 0.5, minWidth: 220 } } }}
      >
        {typeof kind === 'object' ? (
          <MenuList dense autoFocusItem>
            {[{ value: '', label: 'All' }, ...kind.options].map((o) => (
              <MenuItem
                key={o.value}
                selected={o.value === value}
                onClick={() => {
                  onChange(o.value);
                  close();
                }}
              >
                <ListItemIcon>{o.value === value ? <CheckIcon fontSize="small" /> : null}</ListItemIcon>
                {o.label}
              </MenuItem>
            ))}
          </MenuList>
        ) : (
          <Stack spacing={1} sx={{ p: 1.5 }}>
            <FilterInput kind={kind} value={value} onChange={onChange} align={align} onDone={close} />
            <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
              <Button size="small" disabled={!value} onClick={() => onChange('')}>
                Clear
              </Button>
              <Button size="small" variant="contained" onClick={close}>
                Done
              </Button>
            </Stack>
          </Stack>
        )}
      </Popover>
    </>
  );
}

function FilterInput({ kind, value, onChange, align, onDone }: { kind: 'text' | 'number' | 'date'; value: string; onChange: (v: string) => void; align?: string; onDone: () => void }) {
  return (
    <TextField
      autoFocus
      size="small"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          onDone();
        }
      }}
      placeholder={kind === 'date' ? 'yyyy-mm-dd, yyyy-mm or yyyy' : kind === 'number' ? 'Amount or number' : 'Contains…'}
      sx={{ '& input': { textAlign: align === 'right' ? 'right' : 'left' }, minWidth: 200 }}
      slotProps={{
        input: value
          ? { endAdornment: <InputAdornment position="end"><Box component="span" onClick={() => onChange('')} sx={{ cursor: 'pointer', color: INK.muted, fontSize: 16, lineHeight: 1 }}>×</Box></InputAdornment> }
          : undefined,
      }}
    />
  );
}
