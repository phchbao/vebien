interface Props {
  label: string;
  value: string;
  suggestions: string[];
  onChange: (color: string) => void;
}

export function ColorField({ label, value, suggestions, onChange }: Props) {
  return (
    <div>
      <label className="flex items-center gap-2 text-sm font-medium">
        {label}
        <input type="color" className="h-11 w-14 cursor-pointer rounded border border-stone-300 bg-white" value={value} onChange={(event) => onChange(event.target.value)} />
        <span className="font-mono text-xs text-stone-600">{value.toUpperCase()}</span>
      </label>
      <Swatches colors={suggestions} label={`Chọn ${label.toLowerCase()}`} onPick={onChange} />
    </div>
  );
}

export function Swatches({ colors, label, onPick }: { colors: string[]; label: string; onPick?: (color: string) => void }) {
  return (
    <ul className="mt-1 flex flex-wrap gap-1.5" aria-label={label}>
      {colors.map((color) => (
        <li key={color}>
          {onPick
            ? <button type="button" className="block size-9 rounded-md border border-stone-400" ref={paint(color)} aria-label={color} onClick={() => onPick(color)} />
            : <span className="block size-9 rounded-md border border-stone-400" ref={paint(color)} role="img" aria-label={color} />}
        </li>
      ))}
    </ul>
  );
}

/** Sets the colour through the DOM, because the security policy forbids style attributes in markup. */
function paint(color: string) {
  return (element: HTMLElement | null) => {
    if (element) element.style.backgroundColor = color;
  };
}
