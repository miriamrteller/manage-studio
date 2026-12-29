/* @ts-self-types="./clientSources.d.ts" */
import { LEAD_CHANNELS } from './leadChannels.js';
/** A studio's own source name as stored: spaces trimmed and joined, at most 80 characters. */
export const SOURCE_NAME_MAX = 80;
/** "Who sent them" typed as a name: at most 200 characters. */
export const SENT_BY_NAME_MAX = 200;
export function cleanSourceName(name, max = SOURCE_NAME_MAX) {
    return name.replace(/\s+/g, ' ').trim().slice(0, max);
}
/** Two source names are the same when they only differ in case or spaces (the database's rule). */
export function sameSourceName(a, b) {
    return cleanSourceName(a).toLocaleLowerCase() === cleanSourceName(b).toLocaleLowerCase();
}
export function isLeadChannel(value) {
    return !!value && LEAD_CHANNELS.includes(value);
}
/**
 * The ready-made channel a typed name stands for, by the channel's words in any of the app's
 * languages (e.g. "Instagram", "Referral", "המלצה"). Null when it is not one of ours.
 */
export function channelForName(name, labelsByChannel) {
    const clean = cleanSourceName(name);
    if (!clean)
        return null;
    if (isLeadChannel(clean.toLowerCase()))
        return clean.toLowerCase();
    for (const channel of LEAD_CHANNELS) {
        if ((labelsByChannel[channel] ?? []).some((label) => sameSourceName(label, clean)))
            return channel;
    }
    return null;
}
/**
 * A lead's "came from" as the columns hold it: the studio's own name is source_id, with
 * leads.channel set to 'other' (leads.channel is always set); a ready-made channel is the channel.
 */
export function leadCameFrom(lead) {
    if (lead.source_id)
        return { channel: null, source_id: lead.source_id };
    return { channel: isLeadChannel(lead.channel) ? lead.channel : null, source_id: null };
}
/** The columns a lead stores for a "came from" choice. */
export function leadColumnsFor(cameFrom) {
    if (cameFrom.source_id)
        return { channel: 'other', source_id: cameFrom.source_id };
    return { channel: cameFrom.channel ?? 'other', source_id: null };
}
export function clientColumnsFor(cameFrom, sentBy) {
    return {
        came_from_channel: cameFrom.source_id ? null : cameFrom.channel,
        came_from_source_id: cameFrom.source_id,
        referred_by_person_id: sentBy.person_id,
        referred_by_name: sentBy.person_id ? null : sentBy.name?.trim() || null,
    };
}
/** Whether a client's columns say anything about where they came from. */
export function hasCameFrom(columns) {
    return Object.values(columns).some((value) => value !== null);
}
/** One key per "came from" choice, for lists, filters and counts. */
export function cameFromKey(cameFrom) {
    if (cameFrom.source_id)
        return `s:${cameFrom.source_id}`;
    if (cameFrom.channel)
        return `c:${cameFrom.channel}`;
    return null;
}
export function cameFromFromKey(key) {
    if (key.startsWith('s:'))
        return { channel: null, source_id: key.slice(2) };
    const channel = key.startsWith('c:') ? key.slice(2) : key;
    return { channel: isLeadChannel(channel) ? channel : null, source_id: null };
}
