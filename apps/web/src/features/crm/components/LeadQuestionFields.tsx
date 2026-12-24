import type { FormQuestion } from '@shared/index';
import { pickText, type Language } from '@shared/i18n/languages';

/** Up to this many options show as cards to tap; more stay a dropdown. */
export const MAX_CARD_OPTIONS = 12;

/**
 * The studio's extra questions on the enquiry form (ready-made + custom).
 * Values are kept as the form sends them: text, number, ISO date, option
 * value, or a list of option values.
 *
 * Owner, 2 Dec 2026 (quick to fill on a phone): a free trial question is one
 * tickbox and comes first (ticked = its first answer, "0"); other choice
 * questions are cards to tap.
 */
export function LeadQuestionFields({
  questions,
  values,
  invalid,
  lang,
  onChange,
  requiredHint,
  invalidHint,
}: {
  questions: FormQuestion[];
  values: Record<string, unknown>;
  invalid: string[];
  lang: Language;
  onChange: (key: string, value: unknown) => void;
  requiredHint: string;
  invalidHint: string;
}) {
  if (questions.length === 0) return null;
  // The trial tickbox first, then the rest in the studio's order.
  const ordered = [...questions.filter((q) => q.trial), ...questions.filter((q) => !q.trial)];
  return (
    <>
      {ordered.map((q) => {
        const id = `inquire-q-${q.key}`;
        const label = q.label[lang] || q.label.en;
        const bad = invalid.includes(q.key);
        const errorId = bad ? `${id}-error` : undefined;
        const common = {
          id,
          'aria-invalid': bad || undefined,
          'aria-describedby': errorId,
          required: q.required,
          className: 'w-full border rounded px-3 py-2',
        } as const;
        const value = values[q.key];
        // The studio's hint for an empty text or number box (Edit form).
        const hint = q.placeholder ? pickText(q.placeholder, lang) || undefined : undefined;
        const error = bad ? (
          <p id={errorId} className="text-xs text-destructive mt-1">
            {value === undefined || value === '' || (Array.isArray(value) && value.length === 0) ? requiredHint : invalidHint}
          </p>
        ) : null;

        if (q.type === 'multi_select' && q.options.length <= MAX_CARD_OPTIONS) {
          // Owner, 2 Dec 2026: the class or classes she is interested in, as cards to tap.
          const picked = Array.isArray(value) ? (value as string[]) : [];
          return (
            <fieldset key={q.key} aria-describedby={errorId} aria-invalid={bad || undefined}>
              <legend className="block text-sm font-medium mb-1">
                {label}
                {q.required && ' *'}
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {q.options.map((o) => {
                  const on = picked.includes(o.value);
                  return (
                    <label
                      key={o.value}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-3 text-sm cursor-pointer ${
                        on ? 'border-primary bg-primary/10 font-medium' : 'border-border'
                      }`}
                    >
                      <input
                        type="checkbox"
                        value={o.value}
                        checked={on}
                        onChange={(e) =>
                          onChange(q.key, e.target.checked ? [...picked, o.value] : picked.filter((v) => v !== o.value))
                        }
                      />
                      {o.label[lang] || o.label.en}
                    </label>
                  );
                })}
              </div>
              {error}
            </fieldset>
          );
        }

        if (q.type === 'multi_select') {
          const picked = Array.isArray(value) ? (value as string[]) : [];
          return (
            <fieldset key={q.key} aria-describedby={errorId} aria-invalid={bad || undefined}>
              <legend className="block text-sm font-medium mb-1">
                {label}
                {q.required && ' *'}
              </legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {q.options.map((o) => (
                  <label key={o.value} className="inline-flex items-center gap-1 text-sm">
                    <input
                      type="checkbox"
                      checked={picked.includes(o.value)}
                      onChange={(e) =>
                        onChange(q.key, e.target.checked ? [...picked, o.value] : picked.filter((v) => v !== o.value))
                      }
                    />
                    {o.label[lang] || o.label.en}
                  </label>
                ))}
              </div>
              {error}
            </fieldset>
          );
        }

        if (q.type === 'select' && q.trial && q.options.length > 0) {
          return (
            <div key={q.key}>
              <label htmlFor={id} className="flex items-start gap-3 rounded-lg border px-3 py-3 text-sm font-medium cursor-pointer">
                <input
                  id={id}
                  type="checkbox"
                  className="mt-0.5 h-5 w-5 shrink-0"
                  checked={value === '0'}
                  aria-invalid={bad || undefined}
                  aria-describedby={errorId}
                  onChange={(e) => onChange(q.key, e.target.checked ? '0' : (q.options[1]?.value ?? ''))}
                />
                <span>
                  {label}
                  {q.required && ' *'}
                </span>
              </label>
              {error}
            </div>
          );
        }

        if (q.type === 'select' && q.options.length <= MAX_CARD_OPTIONS) {
          return (
            <fieldset key={q.key} aria-describedby={errorId} aria-invalid={bad || undefined}>
              <legend className="block text-sm font-medium mb-1">
                {label}
                {q.required && ' *'}
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {q.options.map((o) => {
                  const picked = String(value ?? '') === o.value;
                  return (
                    <label
                      key={o.value}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-3 text-sm cursor-pointer ${
                        picked ? 'border-primary bg-primary/10 font-medium' : 'border-border'
                      }`}
                    >
                      <input
                        type="radio"
                        name={id}
                        value={o.value}
                        checked={picked}
                        required={q.required}
                        onChange={() => onChange(q.key, o.value)}
                      />
                      {o.label[lang] || o.label.en}
                    </label>
                  );
                })}
              </div>
              {error}
            </fieldset>
          );
        }

        return (
          <div key={q.key}>
            <label htmlFor={id} className="block text-sm font-medium mb-1">
              {label}
              {q.required && ' *'}
            </label>
            {q.type === 'long_text' ? (
              <textarea {...common} rows={3} maxLength={1000} placeholder={hint} value={String(value ?? '')} onChange={(e) => onChange(q.key, e.target.value)} />
            ) : q.type === 'select' ? (
              <select {...common} value={String(value ?? '')} onChange={(e) => onChange(q.key, e.target.value)}>
                <option value="">—</option>
                {q.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label[lang] || o.label.en}
                  </option>
                ))}
              </select>
            ) : q.type === 'number' ? (
              <input
                {...common}
                type="number"
                inputMode="numeric"
                placeholder={hint}
                min={q.min}
                max={q.max}
                value={value === undefined || value === null ? '' : String(value)}
                onChange={(e) => onChange(q.key, e.target.value === '' ? '' : Number(e.target.value))}
              />
            ) : q.type === 'date' ? (
              <input {...common} type="date" value={String(value ?? '')} onChange={(e) => onChange(q.key, e.target.value)} />
            ) : (
              <input {...common} maxLength={200} placeholder={hint} value={String(value ?? '')} onChange={(e) => onChange(q.key, e.target.value)} />
            )}
            {error}
          </div>
        );
      })}
    </>
  );
}
