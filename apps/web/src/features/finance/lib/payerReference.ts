/** Pure: the reference to send with a recorded payment (PayPal only, and only when typed). */
export function referenceBody(method: string, reference: string): { reference?: string } {
  const text = reference.trim();
  return method === 'paypal' && text ? { reference: text } : {};
}
