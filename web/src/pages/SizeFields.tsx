import { lengthFromInput, type LengthUnit } from '../model/dimensions';

export interface SizeInput {
  width: string;
  height: string;
  unit: LengthUnit;
}

export function sizeFromInput({ width, height, unit }: SizeInput) {
  return { width: lengthFromInput(width, unit), height: lengthFromInput(height, unit) };
}

interface Props {
  value: SizeInput;
  onChange: (value: SizeInput) => void;
  showErrors: boolean;
}

export function SizeFields({ value, onChange, showErrors }: Props) {
  const parsed = sizeFromInput(value);
  const side = (key: 'width' | 'height', label: string) => {
    const result = parsed[key];
    const error = !result.ok && (showErrors || value[key] !== '') ? result.error : null;
    return (
      <div className="min-w-0 flex-1">
        <label>
          <span className="text-sm font-medium">{label}</span>
          <input className="field" inputMode="decimal" value={value[key]} aria-invalid={error !== null} placeholder={key === 'width' ? '4' : '1,2'}
            onChange={(event) => onChange({ ...value, [key]: event.target.value })} />
        </label>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      </div>
    );
  };
  return (
    <div className="flex items-start gap-2">
      {side('width', 'Ngang')}
      {side('height', 'Cao')}
      <label className="w-20">
        <span className="text-sm font-medium">Đơn vị</span>
        <select className="field" value={value.unit} onChange={(event) => onChange({ ...value, unit: event.target.value as LengthUnit })}>
          <option value="m">m</option>
          <option value="cm">cm</option>
        </select>
      </label>
    </div>
  );
}
