import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export type ModuleVisibility = Record<string, boolean>;

let cache: Promise<ModuleVisibility> | null = null;
let resolved: ModuleVisibility | null = null;

const parse = (data: unknown): ModuleVisibility => {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Module visibility returned an invalid response.');
  return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, value === true]));
};

const fetchVisibility = () => {
  cache ??= Promise.resolve().then(() => supabase.rpc('my_module_visibility')).then(({ data, error }) => {
    if (error) throw error;
    resolved = parse(data);
    return resolved;
  }).catch((error) => { cache = null; throw error; });
  return cache;
};

export const resetModuleVisibilityCache = () => { cache = null; resolved = null; };

// Mirrors public.flown_module_visible: admins see everything, members see modules unless switched off,
// guests see only modules switched on for them. Until loaded, nothing is hidden so the database stays the gate.
export const useModuleVisibility = () => {
  const [visibility, setVisibility] = useState<ModuleVisibility | null>(() => resolved);
  useEffect(() => {
    let active = true;
    void fetchVisibility().then((map) => { if (active) setVisibility(map); }).catch((error) => {
      console.warn('Module visibility could not be loaded:', error);
    });
    return () => { active = false; };
  }, []);
  return {
    loaded: visibility !== null,
    isVisible: (moduleKey: string) => visibility === null || visibility[moduleKey] !== false,
  };
};

export const loadProfileModuleVisibility = async (profileId: string) => {
  const { data, error } = await supabase.rpc('admin_module_visibility', { p_profile_id: profileId });
  if (error) throw error;
  return parse(data);
};

export const setProfileModuleVisibility = async (profileId: string, moduleKey: string, visible: boolean) => {
  const { error } = await supabase.rpc('admin_set_module_visibility', { p_profile_id: profileId, p_module_key: moduleKey, p_visible: visible });
  if (error) throw error;
  resetModuleVisibilityCache();
};
