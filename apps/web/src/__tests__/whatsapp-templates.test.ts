import { describe, expect, it } from 'vitest'
import {
  WHATSAPP_BODY_MAX,
  WHATSAPP_TEMPLATES,
  whatsAppRecipient,
  whatsAppTemplateMessage,
  whatsAppTemplateSubmission,
  type WhatsAppTemplateKey,
} from '@shared/whatsapp'

const keys = Object.keys(WHATSAPP_TEMPLATES) as WhatsAppTemplateKey[]

describe('WhatsApp templates', () => {
  it.each(keys)('%s: name, parameters and both languages follow Meta rules', (key) => {
    const t = WHATSAPP_TEMPLATES[key]
    expect(t.name).toMatch(/^[a-z0-9_]+$/)
    for (const language of ['en', 'he'] as const) {
      const body = t.body[language]
      expect(body.length).toBeLessThanOrEqual(WHATSAPP_BODY_MAX)
      const used = [...body.matchAll(/\{\{([^}]*)\}\}/g)].map((m) => m[1])
      expect([...used].sort()).toEqual([...t.params].sort())
      for (const p of t.params) {
        expect(p).toMatch(/^[a-z_]+$/)
        expect(t.examples[language][p as never]).toBeTruthy()
      }
    }
  })

  it('every template names the studio', () => {
    for (const key of keys) expect(WHATSAPP_TEMPLATES[key].params).toContain('studio')
  })

  it('builds the submission Meta expects', () => {
    const s = whatsAppTemplateSubmission('receipt', 'he')
    expect(s).toMatchObject({ name: 'opalswift_receipt', language: 'he', category: 'utility', parameter_format: 'named' })
    expect(s.components[0].example.body_text_named_params[0]).toEqual({ param_name: 'name', example: 'דנה' })
  })

  it('builds a send with one line per parameter value', () => {
    const m = whatsAppTemplateMessage({
      to: '972501234567',
      key: 'classReminder',
      language: 'en',
      values: { name: 'Dana', studio: 'Bella', class_name: 'Ballet\n6-8', time: '16:30' },
    })
    expect(m.template.language.code).toBe('en_GB')
    expect(m.template.components[0].parameters[2]).toEqual({ type: 'text', parameter_name: 'class_name', text: 'Ballet 6-8' })
  })
})

describe('whatsAppRecipient', () => {
  it.each([
    ['050-123-4567', '972501234567'],
    ['+972 50 123 4567', '972501234567'],
    ['00972501234567', '972501234567'],
    ['501234567', '972501234567'],
    ['whatsapp:+972501234567', '972501234567'],
    ['+44 7700 900123', '447700900123'],
  ])('%s -> %s', (input, out) => {
    expect(whatsAppRecipient(input)).toBe(out)
  })
  it.each([null, '', '123', 'abc'])('%s is not a number', (input) => {
    expect(whatsAppRecipient(input)).toBeNull()
  })
})
