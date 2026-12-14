import React, { useState } from 'react';
import { Check, Copy, ExternalLink, MapPin, Navigation } from 'lucide-react';

interface IncidentLocationMapProps {
  lat: number;
  lng: number;
  accuracyM?: number | null;
  title?: string;
  originLat?: number;
  originLng?: number;
  compact?: boolean;
}

export function distanceKmBetween(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

export const IncidentLocationMap: React.FC<IncidentLocationMapProps> = ({
  lat,
  lng,
  accuracyM,
  title = 'Exact Incident Location',
  originLat,
  originLng,
  compact = false,
}) => {
  const [copied, setCopied] = useState(false);

  const delta = 0.012;
  const bbox = `${(lng - delta).toFixed(5)},${(lat - delta).toFixed(5)},${(
    lng + delta
  ).toFixed(5)},${(lat + delta).toFixed(5)}`;
  const osmEmbedUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat.toFixed(
    5
  )},${lng.toFixed(5)}`;
  const googleMapsUrl =
    originLat !== undefined && originLng !== undefined
      ? `https://www.google.com/maps/dir/?api=1&origin=${originLat},${originLng}&destination=${lat},${lng}&travelmode=driving`
      : `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

  const coordsText = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  const distKm =
    originLat !== undefined && originLng !== undefined
      ? distanceKmBetween(originLat, originLng, lat, lng)
      : null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(coordsText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in non-HTTPS contexts
    }
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
          <MapPin className="h-4 w-4 text-[#d6283c]" />
          <span>{title}</span>
          {distKm !== null && (
            <span className="rounded-full bg-[#0e7c86]/15 px-2 py-0.5 text-[11px] font-bold text-[#0e7c86] dark:text-cyan-300">
              {distKm} km away
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
            {copied ? 'Copied' : 'Copy GPS'}
          </button>
          <a
            href={googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-lg bg-[#0e7c86] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#0a636b]"
          >
            <Navigation className="h-3 w-3" />
            {originLat !== undefined ? 'Ambulance Route' : 'Open Map'}
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      <div className={compact ? 'h-36 w-full' : 'h-48 w-full'}>
        <iframe
          title={`${title} map at ${coordsText}`}
          src={osmEmbedUrl}
          className="h-full w-full border-0"
          loading="lazy"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-[11px] text-slate-600 dark:text-slate-400">
        <span className="font-mono font-semibold text-slate-900 dark:text-slate-200">
          GPS: {coordsText}
        </span>
        {accuracyM !== null && accuracyM !== undefined && (
          <span>Accuracy: ±{Math.round(accuracyM)} m</span>
        )}
      </div>
    </div>
  );
};
