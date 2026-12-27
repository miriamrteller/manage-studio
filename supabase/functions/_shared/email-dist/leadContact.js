/* @ts-self-types="./leadContact.d.ts" */
export function leadContact(lead, client) {
    if (!client)
        return lead;
    return {
        ...lead,
        name: client.name?.trim() || lead.name,
        email: client.email?.trim() || lead.email,
        phone: client.phone?.trim() || lead.phone,
    };
}
