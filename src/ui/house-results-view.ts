import { getViewPreferences, setViewPreference, useViewPreferences, type ViewPreferences } from './view-preferences';

export type HouseResultsView = ViewPreferences['houseResults'];
export function getHouseResultsView() { return getViewPreferences().houseResults; }
export function setHouseResultsView(view: HouseResultsView) { setViewPreference('houseResults', view); }
export function useHouseResultsView() { return useViewPreferences().houseResults; }
