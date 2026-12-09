import React, { useEffect, useState } from 'react';
import { FLOWN_AREAS, FLOWN_MODULES } from '../flown/registry';
import { loadProfileModuleVisibility, setProfileModuleVisibility, type ModuleVisibility } from '../../lib/useModuleVisibility';
import { userFacingError } from '../../lib/userFacingError';
import type { UserRole } from '../../types';

export const ModuleVisibilityPanel: React.FC<{ profileId: string; role: UserRole }> = ({ profileId, role }) => {
  const [visibility, setVisibility] = useState<ModuleVisibility | null>(null);
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setVisibility(null);
    loadProfileModuleVisibility(profileId)
      .then((map) => { if (active) setVisibility(map); })
      .catch((loadError) => { if (active) setError(userFacingError(loadError)); });
    return () => { active = false; };
  }, [profileId]);

  const toggle = async (moduleKey: string, visible: boolean) => {
    setPending(moduleKey); setError('');
    try {
      await setProfileModuleVisibility(profileId, moduleKey, visible);
      setVisibility((current) => ({ ...(current ?? {}), [moduleKey]: visible }));
    } catch (saveError) {
      setError(userFacingError(saveError));
    } finally { setPending(''); }
  };

  return (
    <fieldset className="sm:col-span-2">
      <legend className="text-xs font-semibold text-slate-600">Visible modules</legend>
      <p className="mt-1 text-xs text-slate-500">
        {role === 'admin' ? 'Admins see every module. Switches apply if this person stops being an admin.'
          : role === 'guest' ? 'Guests see only the modules switched on here, and can view but not edit.'
            : 'Members see every module unless it is switched off here.'}
        {' '}Changes save immediately.
      </p>
      {error && <p role="alert" className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
      {!visibility && !error && <p role="status" className="mt-2 text-xs text-slate-500">Loading module visibility…</p>}
      {visibility && <div className="mt-3 space-y-3">{FLOWN_AREAS.map((area) => (
        <div key={area}>
          <p className="text-xs font-semibold text-slate-700">{area}</p>
          <ul className="mt-1 grid gap-1 sm:grid-cols-2">{FLOWN_MODULES.filter((module) => module.area === area).map((module) => (
            <li key={module.key}>
              <label className="flex min-h-9 items-center gap-2 text-sm text-slate-800">
                <input type="checkbox" className="h-4 w-4" checked={visibility[module.key] !== false} disabled={pending === module.key || role === 'admin'}
                  onChange={(event) => void toggle(module.key, event.target.checked)} />
                {module.title}
              </label>
            </li>
          ))}</ul>
        </div>
      ))}</div>}
    </fieldset>
  );
};
