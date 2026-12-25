import type { GpsReading } from '@shared/types';

/** One location reading, high accuracy, with a time limit so a basement shop never hangs the screen. */
export function getPosition(timeoutMs = 12_000): Promise<GpsReading | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracyM: p.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 10_000 },
    );
  });
}

/** Stickers encode `beat:<outlet>:<code>`. Returns the code, or null if it is not one of ours. */
export function parseStickerCode(text: string, outletId?: string): string | null {
  const m = text.trim().match(/^beat:([A-Za-z0-9]+):([A-Za-z0-9]{4,12})$/);
  if (!m) return null;
  if (outletId && m[1] !== outletId) return null;
  return m[2]!.toUpperCase();
}

export const canScan = () => 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
