import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import {
  SosRequestInputSchema,
  type CargoPriority,
  type SosRequestInput,
  type SupplyCategory,
} from '../schemas/swarm.ts';

interface DispatchDialogProps {
  open: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (payload: SosRequestInput) => Promise<void>;
}

const SHELTER_PRESETS = [
  {
    label: 'Powai Lake Relief Hub (Split Medical Order)',
    shelterName: 'Powai Lake Community Relief Hub',
    lat: 19.1197,
    lng: 72.9051,
    category: 'medical_kits' as SupplyCategory,
    quantity: 550,
    priority: 'CRITICAL_MEDICAL' as CargoPriority,
  },
  {
    label: 'Kalyan–Badlapur Flood Shelter (Potable Water)',
    shelterName: 'Kalyan–Badlapur Flood Shelter',
    lat: 19.2403,
    lng: 73.1305,
    category: 'water_liters' as SupplyCategory,
    quantity: 9500,
    priority: 'URGENT_RELIEF' as CargoPriority,
  },
  {
    label: 'Alibaug Coastal Emergency Triage (Generators)',
    shelterName: 'Alibaug Coastal Emergency Triage',
    lat: 18.6414,
    lng: 72.8722,
    category: 'generators' as SupplyCategory,
    quantity: 28,
    priority: 'CRITICAL_MEDICAL' as CargoPriority,
  },
];

export function DispatchDialog({
  open,
  isSubmitting,
  onClose,
  onSubmit,
}: DispatchDialogProps) {
  const [shelterName, setShelterName] = useState(SHELTER_PRESETS[0].shelterName);
  const [lat, setLat] = useState(String(SHELTER_PRESETS[0].lat));
  const [lng, setLng] = useState(String(SHELTER_PRESETS[0].lng));
  const [category, setCategory] = useState<SupplyCategory>(SHELTER_PRESETS[0].category);
  const [quantity, setQuantity] = useState(String(SHELTER_PRESETS[0].quantity));
  const [priority, setPriority] = useState<CargoPriority>(SHELTER_PRESETS[0].priority);
  const [validationError, setValidationError] = useState<string | null>(null);

  if (!open) return null;

  const applyPreset = (idx: number) => {
    const p = SHELTER_PRESETS[idx];
    if (!p) return;
    setShelterName(p.shelterName);
    setLat(String(p.lat));
    setLng(String(p.lng));
    setCategory(p.category);
    setQuantity(String(p.quantity));
    setPriority(p.priority);
    setValidationError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    const parsed = SosRequestInputSchema.safeParse({
      shelterName,
      shelterLocation: { lat: Number(lat), lng: Number(lng) },
      category,
      quantity: Number(quantity),
      priority,
    });

    if (!parsed.success) {
      setValidationError('Enter a valid shelter name, coordinates (-90..90, -180..180), and positive integer quantity.');
      return;
    }

    await onSubmit(parsed.data);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sos-dialog-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
          <h2 id="sos-dialog-title" className="text-lg font-semibold text-slate-900 dark:text-white font-display">
            Dispatch New SOS Relief Request
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close SOS dialog"
            className="p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Scenario Presets</p>
          <div className="flex flex-wrap gap-2">
            {SHELTER_PRESETS.map((preset, idx) => (
              <button
                key={preset.shelterName}
                type="button"
                onClick={() => applyPreset(idx)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 hover:border-[#FF5A1F] text-slate-700 dark:text-slate-200 rounded-lg transition-colors"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="sos-shelter" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Shelter Destination
            </label>
            <input
              id="sos-shelter"
              type="text"
              required
              maxLength={120}
              value={shelterName}
              onChange={(e) => setShelterName(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sos-lat" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Latitude
              </label>
              <input
                id="sos-lat"
                type="number"
                step="0.0001"
                required
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
              />
            </div>
            <div>
              <label htmlFor="sos-lng" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Longitude
              </label>
              <input
                id="sos-lng"
                type="number"
                step="0.0001"
                required
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="sos-cat" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Supply Type
              </label>
              <select
                id="sos-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as SupplyCategory)}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
              >
                <option value="medical_kits">Medical Kits</option>
                <option value="water_liters">Water (L)</option>
                <option value="generators">Generators</option>
                <option value="dry_rations">Dry Rations</option>
              </select>
            </div>

            <div>
              <label htmlFor="sos-qty" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Quantity
              </label>
              <input
                id="sos-qty"
                type="number"
                min={1}
                max={50000}
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
              />
            </div>

            <div>
              <label htmlFor="sos-prio" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Priority
              </label>
              <select
                id="sos-prio"
                value={priority}
                onChange={(e) => setPriority(e.target.value as CargoPriority)}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
              >
                <option value="CRITICAL_MEDICAL">Critical Medical</option>
                <option value="URGENT_RELIEF">Urgent Relief</option>
                <option value="STANDARD">Standard</option>
              </select>
            </div>
          </div>

          {validationError && (
            <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 rounded-xl p-2.5">
              {validationError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700 rounded-xl transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 text-xs font-semibold bg-[#FF5A1F] hover:bg-[#E04810] disabled:opacity-60 text-white rounded-xl transition-colors shadow-sm"
            >
              {isSubmitting ? 'Running Swarm...' : 'Dispatch Swarm'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
