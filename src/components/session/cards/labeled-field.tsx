// The equipment card's labelled controls.

export function LabeledField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    // The label wraps its control, so the select or input inside is named by
    // it (Base weapon, ATK and Damage had no name).
    <label className="block min-w-0">
      <span className="text-[10px] text-text-faint">{label}</span>
      {children}
    </label>
  );
}

export function LabeledInput({ label, value, onChange, disabled }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled: boolean;
}) {
  return (
    <label className="block">
      <span className="text-[10px] text-text-faint">{label}</span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className="w-full rounded border border-border bg-bg-base px-1.5 py-0.5 text-[10px] text-text-base disabled:opacity-50 focus:outline-none"
      />
    </label>
  );
}
