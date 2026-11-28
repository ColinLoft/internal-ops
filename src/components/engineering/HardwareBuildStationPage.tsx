import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link2, MapPin, Plus, Upload } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAppAccess } from '../../lib/useAppAccess';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { userFacingError } from '../../lib/userFacingError';
import { TableSkeleton } from '../common/Feedback';
import { DataTable, type DataTableColumn } from '../common/DataTable';
import { StatusPill, type StatusTone } from '../common/StatusPill';
import { LinksPanel } from '../work/EntityPanels';
import {
  type HardwareBuildLog, type HardwareSection, type HardwareStation, type StationStatus,
  STATION_STATUSES, control, navigate, primary, secondary, surface,
} from './hardwareModel';
import { HardwareWorkspaceNav } from './HardwareWorkspaceNav';

type Props = { section: Extract<HardwareSection, 'builds' | 'stations'> };
type StationDraft = Omit<HardwareStation, 'id' | 'created_by' | 'updated_by' | 'created_at' | 'updated_at' | 'latitude' | 'longitude'> & { id?: string; latitude: string; longitude: string };
type BuildDraft = { asset_type: 'airframe' | 'station'; asset_id: string; entry_date: string; notes: string; photo: File | null };
type AirframeOption = { id: string; name: string };
type BuildLogRow = HardwareBuildLog & { asset_name: string; asset_type: 'airframe' | 'station'; photo_url: string | null };
type StationStatusFilter = 'all' | StationStatus;
type BuildAssetFilter = 'all' | 'airframe' | 'station' | `airframe:${string}` | `station:${string}`;

const PHOTO_BUCKET = 'hardware-build-photos';
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MISSING_VALUE = '—';
const PHOTO_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const stationTones: Record<StationStatus, StatusTone> = {
  built: 'info',
  deployed: 'success',
  offline: 'danger',
  maintenance: 'warning',
};

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const emptyStation = (): StationDraft => ({
  station_code: '', location: '', latitude: '', longitude: '', status: 'built', installed_on: null, notes: '',
});
const emptyBuild = (assetType: BuildDraft['asset_type'] = 'airframe'): BuildDraft => ({
  asset_type: assetType, asset_id: '', entry_date: today(), notes: '', photo: null,
});
const stationDraftFrom = (station: HardwareStation): StationDraft => ({
  ...station,
  latitude: station.latitude === null ? '' : String(station.latitude),
  longitude: station.longitude === null ? '' : String(station.longitude),
});
const coordinates = (station: Pick<HardwareStation, 'latitude' | 'longitude'>) => station.latitude === null || station.longitude === null
  ? MISSING_VALUE
  : `${Number(station.latitude).toFixed(5)}, ${Number(station.longitude).toFixed(5)}`;
const stationStatusLabel = (status: StationStatus) => status[0].toUpperCase() + status.slice(1);
const displayDate = (date: string | null) => date || MISSING_VALUE;

export function HardwareBuildStationPage({ section }: Props) {
  const { currentUser } = useWorkspace();
  const { level, loaded, error: accessError, retry } = useAppAccess('engineering');
  const [stations, setStations] = useState<HardwareStation[]>([]);
  const [airframes, setAirframes] = useState<AirframeOption[]>([]);
  const [buildEntries, setBuildEntries] = useState<BuildLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [stationStatusFilter, setStationStatusFilter] = useState<StationStatusFilter>('all');
  const [buildAssetFilter, setBuildAssetFilter] = useState<BuildAssetFilter>('all');
  const [stationDraft, setStationDraft] = useState<StationDraft | null>(null);
  const [buildDraft, setBuildDraft] = useState<BuildDraft | null>(null);
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null);
  const [selectedBuildId, setSelectedBuildId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);

  const load = useCallback(async () => {
    if (!loaded || level < 1) return;
    const version = ++request.current;
    setLoading(true);
    try {
      if (section === 'stations') {
        const { data, error: loadError } = await supabase.from('hardware_stations').select('*').order('station_code');
        if (loadError) throw loadError;
        if (version === request.current) {
          setStations((data ?? []) as HardwareStation[]);
          setError('');
        }
      } else {
        const [airframesResult, stationsResult, entriesResult] = await Promise.all([
          supabase.from('hardware_inventory_items').select('id,name').eq('category', 'airframe').order('name'),
          supabase.from('hardware_stations').select('*').order('station_code'),
          supabase.from('hardware_build_logs').select('*').order('entry_date', { ascending: false }).order('created_at', { ascending: false }),
        ]);
        if (airframesResult.error) throw airframesResult.error;
        if (stationsResult.error) throw stationsResult.error;
        if (entriesResult.error) throw entriesResult.error;
        const entries = (entriesResult.data ?? []) as HardwareBuildLog[];
        const photoPaths = entries.map((entry) => entry.photo_path);
        const signedResult = photoPaths.length
          ? await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(photoPaths, 3600)
          : { data: [], error: null };
        if (signedResult.error) throw signedResult.error;
        const photoUrls = new Map<string, string>();
        for (const photo of signedResult.data ?? []) {
          if (photo.path && photo.signedUrl) photoUrls.set(photo.path, photo.signedUrl);
        }
        const nextStations = (stationsResult.data ?? []) as HardwareStation[];
        const stationNames = new Map(nextStations.map((station) => [station.id, station.station_code]));
        const frameNames = new Map(((airframesResult.data ?? []) as AirframeOption[]).map((frame) => [frame.id, frame.name]));
        const photoFailure = photoPaths.some((path) => !photoUrls.has(path));
        if (version === request.current) {
          setAirframes((airframesResult.data ?? []) as AirframeOption[]);
          setStations(nextStations);
          setBuildEntries(entries.map((entry) => ({
            ...entry,
            asset_type: entry.station_id ? 'station' : 'airframe',
            asset_name: entry.station_id
              ? stationNames.get(entry.station_id) ?? 'Unknown station'
              : frameNames.get(entry.airframe_id ?? '') ?? 'Unknown airframe',
            photo_url: photoUrls.get(entry.photo_path) ?? null,
          })));
          setError(photoFailure ? 'Some build photos could not be opened. Refresh to retry.' : '');
        }
      }
    } catch (cause) {
      if (version === request.current) setError(userFacingError(cause, 'Hardware records could not be loaded. Refresh to retry.'));
    } finally {
      if (version === request.current) setLoading(false);
    }
  }, [level, loaded, section]);

  useEffect(() => {
    request.current++;
    setLoading(true);
    setQuery('');
    setStationStatusFilter('all');
    setBuildAssetFilter('all');
    setError('');
    setStationDraft(null);
    setBuildDraft(null);
    setSelectedStationId(null);
    setSelectedBuildId(null);
  }, [section]);

  useLiveRefresh(load, ['hardware_inventory_items', 'hardware_stations', 'hardware_build_logs']);

  const filteredStations = useMemo(() => stations.filter((station) =>
    (stationStatusFilter === 'all' || station.status === stationStatusFilter)
    && `${station.station_code} ${station.location} ${station.status} ${coordinates(station)} ${station.installed_on ?? ''} ${station.notes}`.toLowerCase().includes(query.trim().toLowerCase())
  ), [query, stationStatusFilter, stations]);
  const filteredBuildEntries = useMemo(() => buildEntries.filter((entry) =>
    (buildAssetFilter === 'all'
      || (buildAssetFilter === 'airframe' || buildAssetFilter === 'station')
        && entry.asset_type === buildAssetFilter
      || buildAssetFilter.startsWith(`${entry.asset_type}:`)
        && (entry.airframe_id ?? entry.station_id) === buildAssetFilter.split(':')[1])
    && `${entry.asset_name} ${entry.notes} ${entry.entry_date} ${entry.asset_type}`.toLowerCase().includes(query.trim().toLowerCase())
  ), [buildAssetFilter, buildEntries, query]);

  const saveStation = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!stationDraft) return;
    const hasLatitude = stationDraft.latitude.trim() !== '';
    const hasLongitude = stationDraft.longitude.trim() !== '';
    if (hasLatitude !== hasLongitude) {
      setError('Enter both coordinates, or leave both blank.');
      return;
    }
    setBusy(true);
    setError('');
    const { id, ...draft } = stationDraft;
    const values = {
      station_code: draft.station_code.trim(),
      location: draft.location.trim(),
      latitude: hasLatitude ? Number(draft.latitude) : null,
      longitude: hasLongitude ? Number(draft.longitude) : null,
      status: draft.status,
      installed_on: draft.installed_on || null,
      notes: draft.notes.trim(),
    };
    try {
      const result = id
        ? await supabase.from('hardware_stations').update(values).eq('id', id)
        : await supabase.from('hardware_stations').insert({ ...values, created_by: currentUser.id });
      if (result.error) throw result.error;
      setStationDraft(null);
      await load();
    } catch (cause) {
      setError(userFacingError(cause, 'Station could not be saved.'));
    } finally {
      setBusy(false);
    }
  };

  const saveBuildEntry = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!buildDraft) return;
    const photo = buildDraft.photo;
    if (!photo) {
      setError('Choose a photo for this build entry.');
      return;
    }
    if (photo.size > MAX_PHOTO_BYTES) {
      setError('Photos must be 10 MB or smaller.');
      return;
    }
    const extension = PHOTO_TYPES[photo.type];
    if (!extension) {
      setError('Choose a JPG, PNG, or WebP photo.');
      return;
    }
    if (!buildDraft.asset_id) {
      setError('Choose an aircraft or station serial.');
      return;
    }
    setBusy(true);
    setError('');
    const storagePath = `${currentUser.id}/${buildDraft.asset_type}/${buildDraft.asset_id}/${crypto.randomUUID()}.${extension}`;
    try {
      const { error: uploadError } = await supabase.storage.from(PHOTO_BUCKET).upload(storagePath, photo, {
        contentType: photo.type,
        upsert: false,
      });
      if (uploadError) throw uploadError;
      const { error: rowError } = await supabase.from('hardware_build_logs').insert({
        airframe_id: buildDraft.asset_type === 'airframe' ? buildDraft.asset_id : null,
        station_id: buildDraft.asset_type === 'station' ? buildDraft.asset_id : null,
        entry_date: buildDraft.entry_date,
        notes: buildDraft.notes.trim(),
        photo_path: storagePath,
        created_by: currentUser.id,
      });
      if (rowError) {
        const { error: cleanupError } = await supabase.storage.from(PHOTO_BUCKET).remove([storagePath]);
        if (cleanupError) {
          setError(`Build entry could not be saved: ${rowError.message}. The uploaded photo could not be removed: ${cleanupError.message}`);
          return;
        }
        throw rowError;
      }
      setBuildDraft(null);
      await load();
    } catch (cause) {
      setError(userFacingError(cause, 'Build entry could not be saved.'));
    } finally {
      setBusy(false);
    }
  };

  const stationColumns: DataTableColumn<HardwareStation>[] = [
    { id: 'station_code', label: 'Station ID', sortValue: (station) => station.station_code, cell: (station) => <span className="font-medium text-slate-900">{station.station_code}</span> },
    { id: 'location', label: 'Location', sortValue: (station) => station.location, cell: (station) => station.location },
    { id: 'coordinates', label: 'Coordinates', sortValue: (station) => station.latitude, cell: (station) => station.latitude === null || station.longitude === null ? MISSING_VALUE : <a className="tabular-nums text-brand-700 hover:underline" href={`https://www.google.com/maps/search/?api=1&query=${station.latitude},${station.longitude}`} target="_blank" rel="noreferrer">{coordinates(station)}</a> },
    { id: 'status', label: 'Status', sortValue: (station) => station.status, cell: (station) => <StatusPill status={stationStatusLabel(station.status)} tone={stationTones[station.status]} /> },
    { id: 'installed_on', label: 'Install date', sortValue: (station) => station.installed_on, cell: (station) => displayDate(station.installed_on) },
    { id: 'notes', label: 'Notes', cell: (station) => <span className="block max-w-xs truncate" title={station.notes}>{station.notes || MISSING_VALUE}</span> },
    { id: 'actions', label: 'Actions', cell: (station: HardwareStation) => <div className="flex flex-wrap gap-2">
      <button type="button" className={secondary} aria-expanded={selectedStationId === station.id} onClick={() => setSelectedStationId((current) => current === station.id ? null : station.id)}><Link2 className="h-4 w-4" />Drive links</button>
      {level >= 2 && <button type="button" className={secondary} onClick={() => setStationDraft(stationDraftFrom(station))}>Edit</button>}
    </div> },
  ];

  const buildColumns: DataTableColumn<BuildLogRow>[] = [
    { id: 'entry_date', label: 'Date', sortValue: (entry) => entry.entry_date, cell: (entry) => entry.entry_date },
    { id: 'asset_name', label: 'Aircraft / station', sortValue: (entry) => entry.asset_name, cell: (entry) => <span><span className="block font-medium text-slate-900">{entry.asset_name}</span><span className="text-xs capitalize text-slate-500">{entry.asset_type}</span></span> },
    { id: 'notes', label: 'Build note', cell: (entry) => <span className="block max-w-md truncate" title={entry.notes}>{entry.notes}</span> },
    { id: 'photo', label: 'Photo', cell: (entry) => entry.photo_url
      ? <a href={entry.photo_url} target="_blank" rel="noreferrer" referrerPolicy="no-referrer" aria-label={`Open build photo for ${entry.asset_name} on ${entry.entry_date}`}><img src={entry.photo_url} alt={`Build entry for ${entry.asset_name} on ${entry.entry_date}`} loading="lazy" referrerPolicy="no-referrer" className="h-14 w-14 rounded-md object-cover" /></a>
      : <span className="text-sm text-rose-700">Unavailable</span> },
    { id: 'links', label: 'Links', cell: (entry) => <button type="button" className={secondary} aria-expanded={selectedBuildId === entry.id} onClick={() => setSelectedBuildId((current) => current === entry.id ? null : entry.id)}><Link2 className="h-4 w-4" />Drive links</button> },
  ];

  if (accessError) return <main className="min-w-0 flex-1 p-6"><p role="alert">{accessError}</p><button type="button" className={secondary} onClick={retry}>Retry access check</button></main>;
  if (!loaded) return <main className="min-w-0 flex-1 bg-black p-6"><TableSkeleton /></main>;
  if (level < 1) return <main className="min-w-0 flex-1 p-6"><h1 className="text-xl font-semibold text-white">Hardware operations</h1><p className="mt-2 text-sm text-slate-400">Ask an administrator for Engineering access.</p></main>;

  const isStations = section === 'stations';
  const canEdit = level >= 2;
  const selectedStation = stations.find((station) => station.id === selectedStationId);
  const selectedBuild = buildEntries.find((entry) => entry.id === selectedBuildId);
  const openNewBuild = () => setBuildDraft(emptyBuild(airframes.length ? 'airframe' : 'station'));
  const title = isStations ? 'Station registry' : 'Build log';
  const description = isStations
    ? 'Track Sense-C station IDs, locations, deployment status, and installation dates.'
    : 'Append dated photos and notes to an aircraft or station serial timeline.';

  return <main data-hardware-operations className="min-w-0 flex-1 overflow-y-auto bg-black">
    <header className="workspace-page-header sticky top-0 z-20 flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 bg-black">
      <div className="min-w-0 flex-1">
        <h1 className="text-xl font-semibold text-white">{title}</h1>
        <p className="mt-1 text-sm text-slate-400">{description}</p>
        <HardwareWorkspaceNav section={section} />
      </div>
      {canEdit && <button type="button" className={primary} onClick={() => isStations ? setStationDraft(emptyStation()) : openNewBuild()}>
        <Plus className="h-4 w-4" />{isStations ? 'Register station' : 'Add build entry'}
      </button>}
    </header>

    <div className="space-y-4 p-4 sm:p-6">
      {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-950/40 p-3 text-sm text-rose-200"><span>{error}</span><button type="button" onClick={() => void load()} className="font-semibold underline">Refresh</button></div>}
      {loading ? <TableSkeleton /> : isStations ? <>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input aria-label="Search stations" name="station_search" className={control} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search stations" />
          <select aria-label="Filter station status" name="station_status_filter" className={`${control} sm:max-w-56`} value={stationStatusFilter} onChange={(event) => setStationStatusFilter(event.target.value as StationStatusFilter)}>
            <option value="all">All statuses</option>
            {STATION_STATUSES.map((status) => <option key={status} value={status}>{stationStatusLabel(status)}</option>)}
          </select>
        </div>
        {selectedStation && <section className="space-y-3">
          <div className="flex items-center justify-between gap-3"><h2 className="font-semibold text-slate-100">Links for {selectedStation.station_code}</h2><button type="button" className="text-sm font-medium text-slate-300 underline" onClick={() => setSelectedStationId(null)}>Close</button></div>
          <LinksPanel entityType="station" entityId={selectedStation.id} canEdit={canEdit} />
        </section>}
        {filteredStations.length ? <>
          <p className="text-xs text-slate-400 sm:hidden">{filteredStations.length} {filteredStations.length === 1 ? 'station' : 'stations'}</p>
          <div className="hidden sm:block"><DataTable rows={filteredStations} columns={stationColumns} getRowId={(station) => station.id} ariaLabel="Sense-C station registry" rowCountLabel="stations" initialSort={{ id: 'station_code', direction: 'asc' }} /></div>
          <ul className="space-y-2 sm:hidden">{filteredStations.map((station) => <li key={station.id} className={surface}>
            <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="truncate font-semibold text-slate-100">{station.station_code}</h2><p className="mt-1 text-sm text-slate-400">{station.location}</p></div><StatusPill status={stationStatusLabel(station.status)} tone={stationTones[station.status]} /></div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-300">
              <span className="tabular-nums">{coordinates(station)}</span>
              {station.latitude !== null && station.longitude !== null && <a className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline" href={`https://www.google.com/maps/search/?api=1&query=${station.latitude},${station.longitude}`} target="_blank" rel="noreferrer"><MapPin className="h-3.5 w-3.5" />Map</a>}
              <span>Installed {displayDate(station.installed_on)}</span>
            </div>
            {station.notes && <p className="mt-2 text-sm text-slate-300">{station.notes}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={secondary} aria-expanded={selectedStationId === station.id} onClick={() => setSelectedStationId((current) => current === station.id ? null : station.id)}><Link2 className="h-4 w-4" />Drive links</button>
              {canEdit && <button type="button" className={secondary} onClick={() => setStationDraft(stationDraftFrom(station))}>Edit station</button>}
            </div>
          </li>)}</ul>
        </> : <section className={surface}><h2 className="font-semibold text-white">{stations.length ? 'No matching stations' : 'No stations registered'}</h2><p className="mt-1 text-sm text-slate-400">{stations.length ? 'Change the search or status filter.' : 'Register each Sense-C station to track its location and field status.'}</p>{!stations.length && canEdit && <button type="button" className={`${primary} mt-4`} onClick={() => setStationDraft(emptyStation())}>Register first station</button>}</section>}
      </> : <>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input aria-label="Search build log" name="build_search" className={control} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search serials and notes" />
          <select aria-label="Filter build log by serial" name="build_asset_filter" className={`${control} sm:max-w-72`} value={buildAssetFilter} onChange={(event) => setBuildAssetFilter(event.target.value as BuildAssetFilter)}>
            <option value="all">All serials</option><option value="airframe">All aircraft</option><option value="station">All stations</option>
            <optgroup label="Aircraft">{airframes.map((airframe) => <option key={airframe.id} value={`airframe:${airframe.id}`}>{airframe.name}</option>)}</optgroup>
            <optgroup label="Stations">{stations.map((station) => <option key={station.id} value={`station:${station.id}`}>{station.station_code}</option>)}</optgroup>
          </select>
        </div>
        {selectedBuild && <section className="space-y-3">
          <div className="flex items-center justify-between gap-3"><h2 className="font-semibold text-slate-100">Links for {selectedBuild.asset_name} · {selectedBuild.entry_date}</h2><button type="button" className="text-sm font-medium text-slate-300 underline" onClick={() => setSelectedBuildId(null)}>Close</button></div>
          <LinksPanel entityType="build" entityId={selectedBuild.id} canEdit={canEdit} />
        </section>}
        {airframes.length === 0 && stations.length === 0 ? <section className={surface}><h2 className="font-semibold text-white">Register an asset before logging its build</h2><p className="mt-1 text-sm text-slate-400">Add an airframe in inventory or register a Sense-C station, then append its first dated photo and note.</p><div className="mt-4 flex flex-wrap gap-2"><button type="button" className={secondary} onClick={() => navigate('/engineering/hardware/inventory')}>Open inventory</button><button type="button" className={primary} onClick={() => navigate('/engineering/hardware/stations')}>Register a station</button></div></section>
          : filteredBuildEntries.length ? <>
            <p className="text-xs text-slate-400 sm:hidden">{filteredBuildEntries.length} {filteredBuildEntries.length === 1 ? 'build log' : 'build logs'}</p>
            <div className="hidden sm:block"><DataTable rows={filteredBuildEntries} columns={buildColumns} getRowId={(entry) => entry.id} ariaLabel="Hardware build log" rowCountLabel="build logs" initialSort={{ id: 'entry_date', direction: 'desc' }} /></div>
            <ul className="space-y-2 sm:hidden">{filteredBuildEntries.map((entry) => <li key={entry.id} className={`${surface} flex gap-3`}>
              {entry.photo_url ? <a className="shrink-0" href={entry.photo_url} target="_blank" rel="noreferrer" referrerPolicy="no-referrer" aria-label={`Open build photo for ${entry.asset_name} on ${entry.entry_date}`}><img src={entry.photo_url} alt={`Build entry for ${entry.asset_name} on ${entry.entry_date}`} loading="lazy" referrerPolicy="no-referrer" className="h-20 w-20 rounded-md object-cover" /></a> : <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-md bg-slate-800 text-xs text-slate-300">Unavailable</span>}
              <div className="min-w-0"><h2 className="truncate font-semibold text-slate-100">{entry.asset_name}</h2><p className="mt-1 text-xs capitalize text-slate-400">{entry.asset_type} · {entry.entry_date}</p><p className="mt-2 text-sm text-slate-200">{entry.notes}</p><button type="button" className={`${secondary} mt-3`} aria-expanded={selectedBuildId === entry.id} onClick={() => setSelectedBuildId((current) => current === entry.id ? null : entry.id)}><Link2 className="h-4 w-4" />Drive links</button></div>
            </li>)}</ul>
          </> : <section className={surface}><h2 className="font-semibold text-white">{buildEntries.length ? 'No matching build entries' : 'No build entries yet'}</h2><p className="mt-1 text-sm text-slate-400">{buildEntries.length ? 'Change the search or asset filter.' : 'Add a dated photo and note when work is completed on an aircraft or station.'}</p>{!buildEntries.length && canEdit && <button type="button" className={`${primary} mt-4`} onClick={openNewBuild}>Add first entry</button>}</section>}
      </>}
    </div>

    {stationDraft && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-3"><section role="dialog" aria-modal="true" aria-label={stationDraft.id ? 'Edit station' : 'Register station'} className={`${surface} max-h-[92dvh] w-full max-w-xl overflow-y-auto`}>
      <h2 className="text-lg font-semibold text-slate-100">{stationDraft.id ? 'Edit station' : 'Register a Sense-C station'}</h2>
      <form className="mt-4 space-y-3" onSubmit={(event) => void saveStation(event)}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm text-slate-300">Station ID<input name="station_code" required maxLength={80} value={stationDraft.station_code} onChange={(event) => setStationDraft({ ...stationDraft, station_code: event.target.value })} className={control} /></label>
          <label className="block text-sm text-slate-300">Location<input name="location" required maxLength={200} value={stationDraft.location} onChange={(event) => setStationDraft({ ...stationDraft, location: event.target.value })} className={control} /></label>
          <label className="block text-sm text-slate-300">Latitude<input name="latitude" type="number" min="-90" max="90" step="any" required={stationDraft.longitude.trim() !== ''} value={stationDraft.latitude} onChange={(event) => setStationDraft({ ...stationDraft, latitude: event.target.value })} className={control} /></label>
          <label className="block text-sm text-slate-300">Longitude<input name="longitude" type="number" min="-180" max="180" step="any" required={stationDraft.latitude.trim() !== ''} value={stationDraft.longitude} onChange={(event) => setStationDraft({ ...stationDraft, longitude: event.target.value })} className={control} /></label>
          <label className="block text-sm text-slate-300">Status<select name="status" required value={stationDraft.status} onChange={(event) => setStationDraft({ ...stationDraft, status: event.target.value as StationStatus })} className={control}>{STATION_STATUSES.map((status) => <option key={status} value={status}>{stationStatusLabel(status)}</option>)}</select></label>
          <label className="block text-sm text-slate-300">Install date<input name="installed_on" type="date" value={stationDraft.installed_on ?? ''} onChange={(event) => setStationDraft({ ...stationDraft, installed_on: event.target.value || null })} className={control} /></label>
        </div>
        <label className="block text-sm text-slate-300">Notes<textarea name="notes" maxLength={5000} rows={3} value={stationDraft.notes} onChange={(event) => setStationDraft({ ...stationDraft, notes: event.target.value })} className={control} /></label>
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" className={secondary} onClick={() => setStationDraft(null)}>Cancel</button><button type="submit" disabled={busy} className={primary}>{busy ? 'Saving…' : 'Save station'}</button></div>
      </form>
    </section></div>}

    {buildDraft && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-3"><section role="dialog" aria-modal="true" aria-label="Add build log entry" className={`${surface} max-h-[92dvh] w-full max-w-xl overflow-y-auto`}>
      <h2 className="text-lg font-semibold text-slate-100">Add build log entry</h2>
      <form className="mt-4 space-y-3" onSubmit={(event) => void saveBuildEntry(event)}>
        <label className="block text-sm text-slate-300">Asset type<select name="asset_type" required value={buildDraft.asset_type} onChange={(event) => setBuildDraft({ ...buildDraft, asset_type: event.target.value as BuildDraft['asset_type'], asset_id: '' })} className={control}><option value="airframe">Aircraft</option><option value="station">Sense-C station</option></select></label>
        <label className="block text-sm text-slate-300">{buildDraft.asset_type === 'airframe' ? 'Aircraft serial' : 'Station ID'}<select name="asset_id" required value={buildDraft.asset_id} onChange={(event) => setBuildDraft({ ...buildDraft, asset_id: event.target.value })} className={control}>
          <option value="">Choose {buildDraft.asset_type === 'airframe' ? 'aircraft' : 'station'}</option>
          {buildDraft.asset_type === 'airframe'
            ? airframes.map((airframe) => <option key={airframe.id} value={airframe.id}>{airframe.name}</option>)
            : stations.map((station) => <option key={station.id} value={station.id}>{station.station_code}</option>)}
        </select></label>
        <label className="block text-sm text-slate-300">Entry date<input name="entry_date" required type="date" value={buildDraft.entry_date} onChange={(event) => setBuildDraft({ ...buildDraft, entry_date: event.target.value })} className={control} /></label>
        <label className="block text-sm text-slate-300">Build note<textarea name="notes" required maxLength={2000} rows={3} value={buildDraft.notes} onChange={(event) => setBuildDraft({ ...buildDraft, notes: event.target.value })} className={control} /></label>
        <label className="block text-sm text-slate-300">Photo <span className="text-slate-400">JPG, PNG, or WebP · up to 10 MB</span><input name="photo" required type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setBuildDraft({ ...buildDraft, photo: event.target.files?.[0] ?? null })} className="mt-1 block w-full text-sm text-slate-300 file:mr-3 file:min-h-10 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:font-medium file:text-slate-900" /></label>
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" className={secondary} onClick={() => setBuildDraft(null)}>Cancel</button><button type="submit" disabled={busy} className={primary}><Upload className="h-4 w-4" />{busy ? 'Uploading…' : 'Save build entry'}</button></div>
      </form>
    </section></div>}
  </main>;
}
