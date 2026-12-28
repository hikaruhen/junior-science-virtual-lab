export type GeoOpticsUnitId =
  | 'pinhole'
  | 'mirror'
  | 'refraction'
  | 'lens'
  | 'prism'
  | 'color';

export type GeoOpticsMode = 'explore' | 'quiz';

export interface GeoRefractionObservation {
  subMode: 'interface' | 'apparent-depth';
  n1: number;
  n2: number;
  incidentDeg: number;
  refractedDeg: number | null;
  criticalAngleDeg: number | null;
  isTotalInternalReflection: boolean;
}

export interface GeoLensObservation {
  elementType: string;
  focalLengthCm: number;
  objectDistanceCm: number;
  imageDistanceCm: number | null;
  nature: 'real' | 'virtual' | 'none';
  orientation: 'inverted' | 'upright' | 'none';
  magnification: number | null;
  showScreen: boolean;
  isScreenFocused: boolean;
}

export interface GeoOpticsStateSnapshot {
  mode: GeoOpticsMode;
  unit: GeoOpticsUnitId;
  refractionObs: GeoRefractionObservation;
  lensObs: GeoLensObservation;
}

export interface GeoOpticsDataPoint {
  x: number;
  y: number;
  label?: string;
}

export interface MountGeoOpticsOptions {
  initialUnit?: GeoOpticsUnitId;
  initialMode?: GeoOpticsMode;
  onStateChange?: (snapshot: GeoOpticsStateSnapshot) => void;
  onRecordDataPoint?: (point: GeoOpticsDataPoint) => void;
}

export interface GeoOpticsController {
  setUnit: (unitId: GeoOpticsUnitId) => void;
  setMode: (mode: GeoOpticsMode) => void;
  resetCurrent: () => void;
  syncLayout: () => void;
  destroy: () => void;
}

export function mountGeoOptics(
  rootEl: HTMLElement,
  options?: MountGeoOpticsOptions,
): GeoOpticsController;
