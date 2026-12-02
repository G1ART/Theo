type SortChoice = {
  value: string;
  label: string;
};

type StackedSort = {
  kind: string;
  label: string;
};

/**
 * One small "add sort" menu. Chosen rules stay, in the order they were
 * added, and each one can be taken off. The menu itself is the only control.
 */
export function SelectionSortControl({
  caption,
  criteria,
  emptyLabel,
  addLabel,
  removeLabel,
  options,
  onChoose,
  onRemove,
  className,
  selectClassName,
}: {
  caption: string;
  criteria: readonly StackedSort[];
  emptyLabel: string;
  addLabel: string;
  removeLabel: string;
  options: readonly SortChoice[];
  onChoose: (value: string) => void;
  onRemove: (kind: string) => void;
  className: string;
  selectClassName: string;
}) {
  return (
    <div className={className}>
      <span>{caption}</span>
      {criteria.length === 0 ? (
        <span>{emptyLabel}</span>
      ) : (
        <span className="inline-flex flex-wrap items-center">
          {criteria.map((criterion, index) => (
            <span key={criterion.kind} className="inline-flex items-center">
              {index > 0 ? <span className="text-zinc-400">{" · "}</span> : null}
              <span>{criterion.label}</span>
              <button
                type="button"
                onClick={() => onRemove(criterion.kind)}
                className="ml-0.5 text-zinc-400 hover:text-zinc-700"
                aria-label={`${removeLabel} ${criterion.label}`}
              >
                ×
              </button>
            </span>
          ))}
        </span>
      )}
      <select
        aria-label={addLabel}
        value=""
        onChange={(event) => {
          const value = event.currentTarget.value;
          if (value) onChoose(value);
        }}
        className={selectClassName}
      >
        <option value="">{addLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
