import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { InfoTip } from '@/components/ui/InfoTip';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  CUSTOM_TYPES,
  FORM_TEXT_KEYS,
  MAX_CUSTOM_QUESTIONS,
  MAX_FORM_TEXT_LENGTH,
  builtinSetting,
  orderedFields,
  presetKeysFor,
  PRESET_QUESTIONS,
  leadFormConfigErrors,
  leadFormKindFor,
  parseLeadFormConfig,
  presetLabel,
  questionCount,
  SUGGESTED_MAX_QUESTIONS,
  takesPlaceholder,
  type Bilingual,
  type BuiltinField,
  type BuiltinSetting,
  type CustomQuestion,
  type FormTextKey,
  type LeadFormConfig,
  type OptionalBuiltin,
  type PresetKey,
  type PresetSetting,
} from '@shared/index';
import { Button } from '@/components/ui/button';
import { readTenantSetting, saveTenantSettings } from '@/services/tenantSettings';
import { useTenant } from '@/hooks/useTenant';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { useLanguagesLoaded } from '@/i18n/useLanguagesLoaded';
import queryClient from '@/lib/query-client';
import { friendlyError } from '@/lib/userError';
import { SUPPORTED_LANGUAGES, directionOf, languageInfo, languageOf, type Language } from '@shared/i18n/languages';

import { queryKeys } from '@/lib/queryKeys';
/** Options are typed one per line as "English | עברית" (one side is enough). */
export function parseOptionLines(text: string): Bilingual[] {
  return text
    .split('\n')
    .map((line) => {
      const [en = '', he = ''] = line.split('|').map((part) => part.trim());
      return en || he ? { en: en || he, he: he || en } : null;
    })
    .filter((o): o is Bilingual => o !== null);
}

export function optionLines(options: Bilingual[] | undefined): string {
  return (options ?? []).map((o) => (o.he && o.he !== o.en ? `${o.en} | ${o.he}` : o.en)).join('\n');
}

function newId(): string {
  return Math.random().toString(36).slice(2, 10).replace(/[^a-z0-9]/g, '') || 'q';
}

/** OpalSwift's wording for each part of the form, the i18n key it comes from (null: none, an empty box). */
function defaultTextKey(key: FormTextKey, teachesClasses: boolean): string | null {
  if (key === 'name_placeholder' || key === 'email_placeholder' || key === 'phone_placeholder') return null;
  if (key === 'message_placeholder') {
    return teachesClasses ? 'pages.crm.inquire.message_placeholder_classes' : 'pages.crm.inquire.message_placeholder';
  }
  return `pages.crm.inquire.${key}`;
}

/** No wording yet: an empty hint box. */
const NO_WORDS: Bilingual = { en: '', he: '' };

const same = (a: Bilingual | undefined, b: Bilingual | undefined) =>
  (a?.en ?? '').trim() === (b?.en ?? '').trim() && (a?.he ?? '').trim() === (b?.he ?? '').trim();

/** Keep a studio's wording only where it differs from ours, so later improvements to ours still reach it. */
function ownWording(value: Bilingual | undefined, fallback: Bilingual): Bilingual | undefined {
  if (!value) return undefined;
  const en = value.en.trim();
  const he = value.he.trim();
  if (!en && !he) return undefined;
  const cleaned = { en: en || he, he: he || en };
  return same(cleaned, fallback) ? undefined : cleaned;
}

/**
 * Lead forms → Edit form (/admin/leads/form) and Leads → Lead settings: every line of the
 * enquiry form, already filled in with today's words, in English and Hebrew. The studio can
 * reword the title, each field and question (and the answers of ready-made questions), the
 * hint in the message box, the Send button and the thank-you, and put every question in any
 * order with ↑ and ↓. Phone and message can be hidden or made required; name and email always
 * stay (on the form, phone and email stand together: one of them is enough). The marketing consent wording is legal text and stays fixed. Leads keep the wording
 * they were asked (answers copy their labels), so nothing already received changes.
 * Saved to tenants.lead_form; the public form and crm-lead-capture read it.
 */
export function LeadFormSettings({
  headingLevel = 2,
  onSaved,
}: {
  headingLevel?: 1 | 2;
  /** After a successful save (Edit form: back to where the studio came from). */
  onSaved?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const id = useId();
  const kind = leadFormKindFor({
    teachesClasses: tenant?.profile?.teachesClasses,
    paymentFlow: tenant?.profile?.paymentFlow,
    preset: tenant?.business_preset,
  });
  const teachesClasses = tenant?.profile?.teachesClasses ?? true;
  const lang = languageOf(i18n.language);
  // Both languages' wording is needed to fill in today's words on each line.
  const bothLoaded = useLanguagesLoaded(SUPPORTED_LANGUAGES);

  const saved = useQuery({
    queryKey: queryKeys.leadFormConfig(tenant?.id),
    enabled: Boolean(tenant?.id),
    queryFn: async (): Promise<LeadFormConfig> => {
      return parseLeadFormConfig(await readTenantSetting(tenant!.id, 'lead_form'));
    },
  });

  // Our wording for every part of the form, in both languages.
  const defaults = useMemo(() => {
    const fixed = SUPPORTED_LANGUAGES.map((code) => [code, i18n.getFixedT ? i18n.getFixedT(code) : t] as const);
    return Object.fromEntries(
      FORM_TEXT_KEYS.map((key) => {
        const k = defaultTextKey(key, teachesClasses);
        return [key, Object.fromEntries(fixed.map(([code, tr]) => [code, k ? String(tr(k)) : '']))];
      }),
    ) as unknown as Record<FormTextKey, Bilingual>;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputed once both languages are in
  }, [bothLoaded, teachesClasses]);

  const [config, setConfig] = useState<LeadFormConfig>({ presets: {}, custom: [] });
  const [texts, setTexts] = useState<Record<FormTextKey, Bilingual>>(defaults);
  const [order, setOrder] = useState<string[]>([]);
  const [optionText, setOptionText] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  /** The saved form and both languages' wording are in the boxes. */
  const [filled, setFilled] = useState(false);

  useEffect(() => {
    if (!saved.data) return;
    setConfig(saved.data);
    setOptionText(Object.fromEntries(saved.data.custom.map((q) => [q.id, optionLines(q.options)])));
    // Every field the editor lists, in the studio's order (hidden ones keep their place).
    setOrder(
      orderedFields({ order: saved.data.order }, [
        ...presetKeysFor(saved.data, kind),
        ...saved.data.custom.map((q) => `c_${q.id}`),
      ]),
    );
  }, [saved.data, kind]);

  useEffect(() => {
    if (!saved.data) return;
    // Today's words in every box: the studio's own where it changed them, else ours.
    setTexts(
      Object.fromEntries(FORM_TEXT_KEYS.map((key) => [key, saved.data.texts?.[key] ?? defaults[key]])) as Record<
        FormTextKey,
        Bilingual
      >,
    );
    if (bothLoaded) setFilled(true);
  }, [saved.data, defaults, bothLoaded]);

  const kept = useKeptTyping({
    key: 'lead-form',
    values: { config, order, optionText, ...texts },
    restore: ({ config: c, order: o, optionText: options, ...words }) => {
      setConfig(c);
      setOptionText(options);
      setTexts(words);
      // Every question has its line in the list, also if the saved order changed since.
      setOrder(orderedFields({ order: o }, [...presetKeysFor(c, kind), ...c.custom.map((q) => `c_${q.id}`)]));
    },
    ready: filled,
  });

  const save = useMutation({
    mutationFn: async (next: LeadFormConfig) => {
      await saveTenantSettings(tenant!.id, { lead_form: next });
    },
    onSuccess: async () => {
      kept.done();
      setMessage(t('settings.lead_form.saved'));
      await queryClient.invalidateQueries({ queryKey: queryKeys.leadFormConfig() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.leadFormQuestions() });
      onSaved?.();
    },
    onError: (err: Error) => setMessage(friendlyError(err, t)),
  });

  if (!tenant) return null;
  // Wait for the saved questions, so nothing typed before they arrive is overwritten.
  if (saved.isLoading) return <p role="status">{t('common.loading')}</p>;
  if (saved.isError) {
    return (
      <div className="alert-error" role="alert">
        {t('settings.lead_form.load_error')}
      </div>
    );
  }

  const presetKeys = presetKeysFor(config, kind);

  const setPreset = (key: PresetKey, patch: Partial<PresetSetting>) =>
    setConfig((c) => {
      const current = c.presets[key] ?? { enabled: false, required: false };
      const next = { ...current, ...patch };
      if (!next.enabled) next.required = false;
      return { ...c, presets: { ...c.presets, [key]: next } };
    });

  const setBuiltin = (field: OptionalBuiltin, patch: Partial<BuiltinSetting>) =>
    setConfig((c) => {
      const next = { ...builtinSetting(c, field), ...patch };
      if (!next.enabled) next.required = false;
      return { ...c, builtins: { ...c.builtins, [field]: next } };
    });

  const setCustom = (questionId: string, patch: Partial<CustomQuestion>) =>
    setConfig((c) => ({ ...c, custom: c.custom.map((q) => (q.id === questionId ? { ...q, ...patch } : q)) }));

  const setText = (key: FormTextKey, side: Language, value: string) =>
    setTexts((all) => ({ ...all, [key]: { ...all[key], [side]: value } }));

  // Ready-made questions not ticked are off the list but keep their place and wording.
  const isListed = (key: string) => {
    const def = PRESET_QUESTIONS[key as PresetKey];
    return !def || config.presets[key as PresetKey]?.enabled === true;
  };

  /** Swap a line with the next listed line above or below it. */
  const move = (key: string, delta: number) =>
    setOrder((current) => {
      const listed = current.filter(isListed);
      const at = listed.indexOf(key);
      const other = listed[at + delta];
      if (at < 0 || other === undefined) return current;
      const next = [...current];
      const from = next.indexOf(key);
      const to = next.indexOf(other);
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });

  const add = () => {
    if (config.custom.length >= MAX_CUSTOM_QUESTIONS) return;
    const question: CustomQuestion = { id: newId(), type: 'short_text', label: { en: '', he: '' }, required: false };
    setConfig((c) => ({ ...c, custom: [...c.custom, question] }));
    setOrder((o) => [...o, `c_${question.id}`]);
  };

  const remove = (questionId: string) => {
    setConfig((c) => ({ ...c, custom: c.custom.filter((q) => q.id !== questionId) }));
    setOrder((o) => o.filter((k) => k !== `c_${questionId}`));
  };

  const onSave = () => {
    setMessage(null);
    const presets: LeadFormConfig['presets'] = {};
    for (const [key, setting] of Object.entries(config.presets) as Array<[PresetKey, PresetSetting]>) {
      const def = PRESET_QUESTIONS[key];
      const label = ownWording(setting.label, presetLabel(def, kind));
      const placeholder = takesPlaceholder(def.type) ? ownWording(setting.placeholder, NO_WORDS) : undefined;
      const options: Partial<Record<string, Bilingual>> = {};
      for (const o of def.options ?? []) {
        const wording = ownWording(setting.options?.[o.value], o.label);
        if (wording) options[o.value] = wording;
      }
      presets[key] = {
        enabled: setting.enabled,
        required: setting.required,
        ...(label ? { label } : {}),
        ...(Object.keys(options).length > 0 ? { options } : {}),
        ...(placeholder ? { placeholder } : {}),
        ...(key === 'start_when' && setting.exactDate ? { exactDate: true } : {}),
      };
    }
    const ownTexts: Partial<Record<FormTextKey, Bilingual>> = {};
    for (const key of FORM_TEXT_KEYS) {
      const wording = ownWording(texts[key], defaults[key]);
      if (wording) ownTexts[key] = wording;
    }
    const builtins: Partial<Record<OptionalBuiltin, BuiltinSetting>> = {};
    for (const field of ['phone', 'message'] as const) {
      const setting = builtinSetting(config, field);
      if (!setting.enabled || setting.required) builtins[field] = setting;
    }
    const next: LeadFormConfig = {
      presets,
      custom: config.custom.map((q) => {
        // A hint only where the box can show one, and only when the studio wrote one.
        const placeholder = takesPlaceholder(q.type) ? ownWording(q.placeholder, NO_WORDS) : undefined;
        const base = { ...q, placeholder };
        return q.type === 'select' || q.type === 'multi_select'
          ? { ...base, options: parseOptionLines(optionText[q.id] ?? '') }
          : { ...base, options: undefined };
      }),
      ...(config.extra ? { extra: config.extra } : {}),
      ...(Object.keys(ownTexts).length > 0 ? { texts: ownTexts } : {}),
      ...(Object.keys(builtins).length > 0 ? { builtins } : {}),
      ...(order.length > 0 ? { order } : {}),
    };
    const problems = leadFormConfigErrors(next);
    setErrors(problems);
    if (problems.length > 0) return;
    save.mutate(next);
  };

  const count = questionCount(config, kind);
  const listed = order.filter(isListed);
  const Heading = `h${headingLevel}` as 'h1' | 'h2';

  /** Two boxes for one part of the form: English and Hebrew, already filled in. */
  const wordingBoxes = (key: FormTextKey, labelledBy: string, multiline = false) => (
    <BilingualBoxes
      idBase={`${id}-${key}`}
      labelledBy={labelledBy}
      value={texts[key]}
      max={MAX_FORM_TEXT_LENGTH}
      multiline={multiline}
      onChange={(side, value) => setText(key, side, value)}
    />
  );

  const rowLabel = (key: string): string => {
    if (key === 'name' || key === 'email' || key === 'phone' || key === 'message') return texts[key][lang] || texts[key].en;
    if (key.startsWith('c_')) {
      const q = config.custom.find((c) => `c_${c.id}` === key);
      return q ? q.label[lang] || q.label.en || t('settings.lead_form.new_question') : '';
    }
    const def = PRESET_QUESTIONS[key as PresetKey];
    if (!def) return '';
    const setting = config.presets[key as PresetKey];
    return (setting?.label ?? presetLabel(def, kind))[lang];
  };

  const moveButtons = (key: string, index: number) => {
    const name = rowLabel(key);
    return (
      <div className="flex gap-1 shrink-0">
        <Button
          variant="outline"
          size="sm"
          aria-label={t('settings.lead_form.move_up_named', { name })}
          title={t('settings.lead_form.move_up')}
          onClick={() => move(key, -1)}
          disabled={index === 0}
          className="min-w-10 min-h-10"
        >
          <span aria-hidden="true">↑</span>
        </Button>
        <Button
          variant="outline"
          size="sm"
          aria-label={t('settings.lead_form.move_down_named', { name })}
          title={t('settings.lead_form.move_down')}
          onClick={() => move(key, 1)}
          disabled={index === listed.length - 1}
          className="min-w-10 min-h-10"
        >
          <span aria-hidden="true">↓</span>
        </Button>
      </div>
    );
  };

  const renderRow = (key: string, index: number): ReactNode => {
    const rowId = `${id}-row-${key}`;
    if (key === 'name' || key === 'email' || key === 'phone' || key === 'message') {
      const field = key as BuiltinField;
      const optional = field === 'phone' || field === 'message';
      const setting = builtinSetting(config, field);
      return (
        <li key={key} className="card border p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            {optional ? (
              <label className="inline-flex items-center gap-2 font-medium" id={rowId}>
                <input
                  type="checkbox"
                  checked={setting.enabled}
                  onChange={(e) => setBuiltin(field as OptionalBuiltin, { enabled: e.target.checked })}
                />
                {t(`settings.lead_form.field_${field}`)}
              </label>
            ) : (
              <div>
                <p className="font-medium" id={rowId}>
                  {t(`settings.lead_form.field_${field}`)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t(field === 'email' && !setting.required ? 'settings.lead_form.phone_or_email' : 'settings.lead_form.always_asked')}
                </p>
              </div>
            )}
            {moveButtons(key, index)}
          </div>
          {wordingBoxes(field, rowId)}
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground" id={`${rowId}-hint`}>
              {t('settings.lead_form.placeholder')}
            </p>
            {wordingBoxes(`${field}_placeholder`, `${rowId}-hint`)}
          </div>
          {optional && (
            <label className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={setting.required}
                disabled={!setting.enabled}
                onChange={(e) => setBuiltin(field as OptionalBuiltin, { required: e.target.checked })}
              />
              {t('settings.lead_form.required')}
            </label>
          )}
        </li>
      );
    }

    if (key.startsWith('c_')) {
      const q = config.custom.find((c) => `c_${c.id}` === key);
      if (!q) return null;
      const base = `${id}-c-${q.id}`;
      const hasOptions = q.type === 'select' || q.type === 'multi_select';
      return (
        <li key={key} className="card border p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <p className="font-medium">{t('settings.lead_form.own_question')}</p>
            {moveButtons(key, index)}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor={`${base}-en`} className="block text-sm font-medium mb-1">
                {t('settings.lead_form.label_en')}
              </label>
              <input
                id={`${base}-en`}
                dir="ltr"
                maxLength={120}
                className="w-full border rounded px-3 py-2"
                value={q.label.en}
                onChange={(e) => setCustom(q.id, { label: { ...q.label, en: e.target.value } })}
              />
            </div>
            <div>
              <label htmlFor={`${base}-he`} className="block text-sm font-medium mb-1">
                {t('settings.lead_form.label_he')}
              </label>
              <input
                id={`${base}-he`}
                dir="rtl"
                maxLength={120}
                className="w-full border rounded px-3 py-2"
                value={q.label.he}
                onChange={(e) => setCustom(q.id, { label: { ...q.label, he: e.target.value } })}
              />
            </div>
            <div>
              <label htmlFor={`${base}-type`} className="block text-sm font-medium mb-1">
                {t('settings.lead_form.type')}
              </label>
              <select
                id={`${base}-type`}
                className="w-full border rounded px-3 py-2"
                value={q.type}
                onChange={(e) => setCustom(q.id, { type: e.target.value as CustomQuestion['type'] })}
              >
                {CUSTOM_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(`settings.lead_form.type_${type}`)}
                  </option>
                ))}
              </select>
            </div>
            <label className="inline-flex items-center gap-2 text-sm self-end pb-2">
              <input type="checkbox" checked={q.required} onChange={(e) => setCustom(q.id, { required: e.target.checked })} />
              {t('settings.lead_form.required')}
            </label>
          </div>
          {hasOptions && (
            <div>
              <label htmlFor={`${base}-options`} className="block text-sm font-medium mb-1">
                {t('settings.lead_form.options')}
              </label>
              <textarea
                id={`${base}-options`}
                rows={3}
                className="w-full border rounded px-3 py-2"
                aria-describedby={`${base}-options-hint`}
                value={optionText[q.id] ?? ''}
                onChange={(e) => setOptionText((o) => ({ ...o, [q.id]: e.target.value }))}
              />
              <p id={`${base}-options-hint`} className="text-xs text-muted-foreground">
                {t('settings.lead_form.options_hint')}
              </p>
            </div>
          )}
          {q.type === 'date' && <p className="text-xs text-muted-foreground">{t('settings.lead_form.date_tip')}</p>}
          {takesPlaceholder(q.type) && (
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground" id={`${base}-hint`}>
                {t('settings.lead_form.placeholder')}
              </p>
              <BilingualBoxes
                idBase={`${base}-hint`}
                labelledBy={`${base}-hint`}
                value={q.placeholder ?? NO_WORDS}
                max={MAX_FORM_TEXT_LENGTH}
                onChange={(side, value) => setCustom(q.id, { placeholder: { ...(q.placeholder ?? NO_WORDS), [side]: value } })}
              />
            </div>
          )}
          {q.type === 'select' && (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={q.trial === true}
                aria-describedby={`${base}-trial-hint`}
                onChange={(e) => setCustom(q.id, { trial: e.target.checked ? true : undefined })}
              />
              <span>
                {t('settings.lead_form.trial')}
                <span id={`${base}-trial-hint`} className="block text-xs text-muted-foreground">
                  {t('settings.lead_form.trial_hint')}
                </span>
              </span>
            </label>
          )}
          <Button variant="outline" size="sm" onClick={() => remove(q.id)}>
            {t('settings.lead_form.remove')}
          </Button>
        </li>
      );
    }

    const presetKey = key as PresetKey;
    const def = PRESET_QUESTIONS[presetKey];
    if (!def) return null;
    const setting = config.presets[presetKey] ?? { enabled: false, required: false };
    const label = setting.label ?? presetLabel(def, kind);
    return (
      <li key={key} className="card border p-3 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-medium" id={rowId}>
              {label[lang]}
            </p>
            <p className="text-xs text-muted-foreground">{t('settings.lead_form.ready_made_one')}</p>
          </div>
          {moveButtons(key, index)}
        </div>
        <BilingualBoxes
          idBase={`${id}-p-${key}`}
          labelledBy={rowId}
          value={label}
          max={120}
          onChange={(side, value) => setPreset(presetKey, { label: { ...label, [side]: value } })}
        />
        {takesPlaceholder(def.type) && (
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground" id={`${rowId}-hint`}>
              {t('settings.lead_form.placeholder')}
            </p>
            <BilingualBoxes
              idBase={`${id}-p-${key}-hint`}
              labelledBy={`${rowId}-hint`}
              value={setting.placeholder ?? NO_WORDS}
              max={MAX_FORM_TEXT_LENGTH}
              onChange={(side, value) =>
                setPreset(presetKey, { placeholder: { ...(setting.placeholder ?? NO_WORDS), [side]: value } })
              }
            />
          </div>
        )}
        {def.fromClasses && <p className="text-xs text-muted-foreground">{t('settings.lead_form.classes_hint')}</p>}
        {def.options && def.options.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer">{t('settings.lead_form.answers', { count: def.options.length })}</summary>
            <ul className="space-y-2 pt-2">
              {def.options.map((o) => {
                const wording = setting.options?.[o.value] ?? o.label;
                const optionId = `${id}-p-${key}-o-${o.value}`;
                return (
                  <li key={o.value}>
                    <p className="text-xs text-muted-foreground" id={optionId}>
                      {o.label[lang]}
                    </p>
                    <BilingualBoxes
                      idBase={optionId}
                      labelledBy={optionId}
                      value={wording}
                      max={120}
                      onChange={(side, value) =>
                        setPreset(presetKey, { options: { ...setting.options, [o.value]: { ...wording, [side]: value } } })
                      }
                    />
                  </li>
                );
              })}
            </ul>
          </details>
        )}
        {presetKey === 'start_when' && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={setting.exactDate === true}
              onChange={(e) => setPreset(presetKey, { exactDate: e.target.checked || undefined })}
            />
            {t('settings.lead_form.exact_date')}
          </label>
        )}
        <label className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={setting.required}
            disabled={!setting.enabled}
            onChange={(e) => setPreset(presetKey, { required: e.target.checked })}
          />
          {t('settings.lead_form.required')}
        </label>
      </li>
    );
  };

  return (
    <section className="space-y-5" aria-labelledby={`${id}-title`}>
      <KeptTyping kept={kept} />
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-1">
          <Heading id={`${id}-title`} className={headingLevel === 1 ? 'text-3xl font-bold' : 'text-lg font-semibold text-foreground'}>
            {t('settings.lead_form.title')}
          </Heading>
          <InfoTip label={t('pages.crm.help.tip_label', { topic: t('settings.lead_form.title') })}>
            {t('pages.crm.help.tip_questions')}
          </InfoTip>
        </div>
        <p className="text-sm text-muted-foreground">{t('settings.lead_form.description')}</p>
      </div>

      {/* Advice only, never a limit (owner, 24 Dec 2026: fully customisable, but say what works best). */}
      <div className="rounded border border-emerald-300 bg-emerald-50 p-3 text-sm space-y-2">
        <p className="font-medium">{t('settings.lead_form.advice_title')}</p>
        <ul className="list-disc ps-5 space-y-1">
          <li>{t('settings.lead_form.advice_short')}</li>
          <li>{t('settings.lead_form.advice_easy')}</li>
          <li>{t('settings.lead_form.advice_five', { max: SUGGESTED_MAX_QUESTIONS })}</li>
        </ul>
        <p role="status" className={count > SUGGESTED_MAX_QUESTIONS ? 'rounded border border-amber-300 bg-amber-50 p-2' : ''}>
          {t('settings.lead_form.question_count', { count })}
          {count > SUGGESTED_MAX_QUESTIONS && <> {t('settings.lead_form.over_suggested', { max: SUGGESTED_MAX_QUESTIONS })}</>}
        </p>
      </div>

      <div className="card border p-3 space-y-3">
        <div className="space-y-1">
          <p className="font-medium" id={`${id}-form-title`}>
            {t('settings.lead_form.form_title')}
          </p>
          {wordingBoxes('title', `${id}-form-title`)}
        </div>
        <div className="space-y-1">
          <p className="font-medium" id={`${id}-form-subtitle`}>
            {t('settings.lead_form.form_subtitle')}
          </p>
          {wordingBoxes('subtitle', `${id}-form-subtitle`, true)}
        </div>
      </div>

      <fieldset className="card border p-3 space-y-2">
        <legend className="font-medium px-1">{t('settings.lead_form.ready_made_pick')}</legend>
        <div className="flex flex-wrap gap-2">
          {presetKeys.map((key) => {
            const def = PRESET_QUESTIONS[key];
            const setting = config.presets[key] ?? { enabled: false, required: false };
            return (
              <label
                key={key}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm ${setting.enabled ? 'border-primary' : ''}`}
              >
                <input type="checkbox" checked={setting.enabled} onChange={(e) => setPreset(key, { enabled: e.target.checked })} />
                {(setting.label ?? presetLabel(def, kind))[lang]}
              </label>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">{t('settings.lead_form.ready_made_untick')}</p>
      </fieldset>

      <div className="space-y-2">
        <p className="font-medium">{t('settings.lead_form.questions_order')}</p>
        <p className="text-xs text-muted-foreground">{t('settings.lead_form.order_hint')}</p>
        <ol className="space-y-3">{listed.map((key, index) => renderRow(key, index))}</ol>
        <Button variant="outline" onClick={add} disabled={config.custom.length >= MAX_CUSTOM_QUESTIONS}>
          {t('settings.lead_form.add')}
        </Button>
      </div>

      <div className="card border p-3 space-y-3">
        <div className="space-y-1">
          <p className="font-medium" id={`${id}-submit`}>
            {t('settings.lead_form.send_button')}
          </p>
          {wordingBoxes('submit', `${id}-submit`)}
        </div>
        <div className="space-y-1">
          <p className="font-medium" id={`${id}-sent-title`}>
            {t('settings.lead_form.after_sending_title')}
          </p>
          {wordingBoxes('sent_title', `${id}-sent-title`)}
        </div>
        <div className="space-y-1">
          <p className="font-medium" id={`${id}-sent-message`}>
            {t('settings.lead_form.after_sending_message')}
          </p>
          {wordingBoxes('sent_message', `${id}-sent-message`, true)}
        </div>
      </div>

      <p className="text-sm rounded border border-amber-300 bg-amber-50 p-2">{t('settings.lead_form.consent_fixed')}</p>

      {errors.length > 0 && (
        <div className="alert-error" role="alert">
          {t('settings.lead_form.errors')}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" onClick={onSave} disabled={save.isPending || saved.isLoading}>
          {save.isPending ? t('common.saving') : t('common.save')}
        </Button>
        <a href="/inquire" target="_blank" rel="noopener noreferrer" className="text-sm underline">
          {t('settings.lead_form.see_form')}
        </a>
        <span aria-live="polite" className="text-sm">
          {message}
        </span>
      </div>
    </section>
  );
}

/** One box per language for one piece of wording; one filled is enough (the others use it). */
function BilingualBoxes({
  idBase,
  labelledBy,
  value,
  max,
  multiline = false,
  onChange,
}: {
  idBase: string;
  labelledBy: string;
  value: Bilingual;
  max: number;
  multiline?: boolean;
  onChange: (side: Language, value: string) => void;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {SUPPORTED_LANGUAGES.map((code) => {
        const boxId = `${idBase}-${code}`;
        const props = {
          id: boxId,
          dir: directionOf(code),
          lang: code,
          maxLength: max,
          'aria-labelledby': `${labelledBy} ${boxId}-label`,
          className: 'w-full border rounded px-3 py-2',
          value: value[code] ?? '',
        } as const;
        return (
          <div key={code}>
            <span id={`${boxId}-label`} className="block text-xs text-muted-foreground mb-1">
              {languageInfo(code).nativeName}
            </span>
            {multiline ? (
              <textarea {...props} rows={2} onChange={(e) => onChange(code, e.target.value)} />
            ) : (
              <input {...props} onChange={(e) => onChange(code, e.target.value)} />
            )}
          </div>
        );
      })}
    </div>
  );
}
