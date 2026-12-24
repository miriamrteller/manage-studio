/**
 * One record, shown wherever it belongs (owner, 24 Dec 2026).
 *
 * A lead that became a client is the client's enquiry: from then on its
 * name, email and phone are the client's own, read from the client, so a
 * change on the client shows on the lead too. A lead that has not booked
 * keeps the details it was sent with. Where the client has no email or
 * phone, the one the lead sent is still shown, so nothing is lost.
 */
export interface LeadContactFields {
  name: string;
  email: string | null;
  phone: string | null;
}

export interface ConvertedClient {
  name: string | null;
  email: string | null;
  phone: string | null;
}

export function leadContact<T extends LeadContactFields>(lead: T, client: ConvertedClient | null | undefined): T {
  if (!client) return lead;
  return {
    ...lead,
    name: client.name?.trim() || lead.name,
    email: client.email?.trim() || lead.email,
    phone: client.phone?.trim() || lead.phone,
  };
}
