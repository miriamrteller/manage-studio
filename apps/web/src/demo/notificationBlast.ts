/**
 * Writing to clients in the example studios: Clients > Notifications, and "Email" on ticked
 * clients or leads. Who gets it follows the server (resolve_notification_blast_recipients,
 * resolve_people_blast_recipients); the emails go to the demo's own outbox.
 */
import { DemoRpcError, insertRow, type DemoContext, type Row, type RpcHandler } from './fakeSupabase';
import { sendToOutbox } from './outbox';

const ACTIVE = ['active', 'pending_payment', 'pending_waiver', 'admin_review', 'pending_offer'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function rows(ctx: DemoContext, table: string): Row[] {
  return ctx.db[table] ?? (ctx.db[table] = []);
}

const text = (value: unknown) => String(value ?? '').trim();

interface Recipient extends Row {
  recipient_email: string;
  recipient_name: unknown;
  person_id: unknown;
  account_member_id: unknown;
  account_name: unknown;
  class_names: string | null;
}

/** Names of the classes these people hold a place in, as the preview lists them. */
function classNames(ctx: DemoContext, personIds: unknown[], fits: (offering: Row) => boolean = () => true): string | null {
  const names = rows(ctx, 'engagements')
    .filter((e) => personIds.includes(e.person_id) && ACTIVE.includes(text(e.status)))
    .map((e) => rows(ctx, 'offerings').find((o) => o.id === e.offering_id))
    .filter((o): o is Row => !!o && fits(o))
    .map((o) => text(o.name));
  return names.length ? [...new Set(names)].sort().join(', ') : null;
}

/** One contact as a recipient; null without an email or when they opted out. */
function recipient(ctx: DemoContext, contact: Row | undefined, account: Row | undefined, classes: string | null): Recipient | null {
  const prefs = rows(ctx, 'contact_preferences').find((c) => c.person_id === contact?.id && !c.account_member_id);
  if (!contact || !text(contact.email) || prefs?.email_opted_in === false || prefs?.notify_announcements === false) return null;
  const member = rows(ctx, 'account_members').find((m) => m.account_id === account?.id && m.person_id === contact.id && m.role === 'account_holder');
  return {
    recipient_email: text(contact.email), recipient_name: contact.name, person_id: contact.id,
    account_member_id: member?.id ?? null, account_name: account?.name ?? null, class_names: classes,
  };
}

/** One email per address, in the server's order. */
function onePerAddress(list: Array<Recipient | null>): Recipient[] {
  const found = new Map<string, Recipient>();
  for (const r of list) if (r && !found.has(r.recipient_email.toLowerCase())) found.set(r.recipient_email.toLowerCase(), r);
  return [...found.values()].sort((a, b) => a.recipient_email.toLowerCase().localeCompare(b.recipient_email.toLowerCase()));
}

interface Scope {
  scope: string;
  categoryId?: unknown;
  offeringId?: unknown;
  accountId?: unknown;
}

function scopeRecipients(ctx: DemoContext, { scope, categoryId, offeringId, accountId }: Scope): Recipient[] {
  if (!['all', 'level', 'class', 'account', 'leads', 'everyone'].includes(scope)) throw new DemoRpcError(`Invalid scope: ${scope}`);
  if (scope === 'level' && !categoryId) throw new DemoRpcError('category_id required for level scope');
  if (scope === 'class' && !offeringId) throw new DemoRpcError('offering_id required for class scope');
  if (scope === 'account' && !accountId) throw new DemoRpcError('account_id required for account scope');

  if (scope === 'leads') {
    return onePerAddress(
      rows(ctx, 'leads')
        .filter((l) => text(l.email) && !['won', 'lost'].includes(text(l.stage)) && !l.converted_account_id)
        .sort((a, b) => text(b.created_at).localeCompare(text(a.created_at)))
        .map((l) => ({
          recipient_email: text(l.email), recipient_name: l.name, person_id: null, account_member_id: null, account_name: null,
          class_names: text(rows(ctx, 'offerings').find((o) => o.id === l.offering_id)?.name) || text(l.interest) || null,
        })),
    );
  }

  const fits = (o: Row) => (scope === 'level' ? o.category_id === categoryId : scope === 'class' ? o.id === offeringId : true);
  // A hand-picked family, or everyone, needs no place in a class; every other choice does.
  const anyone = scope === 'account' || scope === 'everyone';
  const families = rows(ctx, 'accounts').map((account) => {
    if (scope === 'account' && account.id !== accountId) return null;
    const family = rows(ctx, 'people').filter((p) => p.account_id === account.id || p.id === account.person_id).map((p) => p.id);
    const classes = classNames(ctx, family, fits);
    if (!anyone && !classes) return null;
    return recipient(ctx, rows(ctx, 'people').find((p) => p.id === account.person_id), account, classes);
  });
  // Clients with no family are reached themselves (not for a hand-picked family).
  const onTheirOwn =
    scope === 'account'
      ? []
      : rows(ctx, 'people')
          .filter((p) => !rows(ctx, 'accounts').some((a) => a.id === p.account_id && a.person_id) && !rows(ctx, 'accounts').some((a) => a.person_id === p.id))
          .map((person) => {
            const classes = classNames(ctx, [person.id], fits);
            return anyone || classes ? recipient(ctx, person, undefined, classes) : null;
          });
  return onePerAddress([...families, ...onTheirOwn]);
}

/** Ticked clients: the family's contact person, or the client themself. */
function peopleRecipients(ctx: DemoContext, personIds: unknown): Recipient[] {
  const ids = Array.isArray(personIds) ? personIds : [];
  if (ids.length > 500) throw new DemoRpcError('Too many people (max 500)');
  return onePerAddress(
    rows(ctx, 'people').filter((p) => ids.includes(p.id)).map((person) => {
      const account = rows(ctx, 'accounts').find((a) => a.id === person.account_id);
      const contact = account?.person_id ? rows(ctx, 'people').find((p) => p.id === account.person_id) : person;
      return recipient(ctx, contact, account, classNames(ctx, [person.id]));
    }),
  );
}

/** The person's latest answer to news and offers by email is yes (as marketing_optins). */
function agreedToNews(ctx: DemoContext, personId: unknown): boolean {
  return (
    rows(ctx, 'consent_records')
      .filter((c) => c.person_id === personId && c.kind === 'marketing_email')
      .sort((a, b) => text(b.created_at).localeCompare(text(a.created_at)))[0]?.granted === true
  );
}

export const blastRpcs: Record<string, RpcHandler> = {
  preview_notification_blast_recipients: (args, ctx) =>
    scopeRecipients(ctx, { scope: text(args.p_scope), categoryId: args.p_category_id, offeringId: args.p_offering_id, accountId: args.p_account_id }),

  preview_people_blast_recipients: (args, ctx) => peopleRecipients(ctx, args.p_person_ids),

  preview_marketing_optins: (args, ctx) =>
    (Array.isArray(args.p_person_ids) ? args.p_person_ids : []).filter((id) => agreedToNews(ctx, id)),

  search_notification_blast_accounts: (args, ctx) => {
    const query = text(args.p_query).toLowerCase();
    if (!query || UUID.test(query)) return [];
    return rows(ctx, 'accounts')
      .map((account) => ({ account, contact: rows(ctx, 'people').find((p) => p.id === account.person_id) }))
      .filter(({ account, contact }) => contact && [account.name, contact.name, contact.email].some((v) => text(v).toLowerCase().includes(query)))
      .sort((a, b) => text(a.account.name).localeCompare(text(b.account.name)))
      .slice(0, 20)
      .map(({ account, contact }) => ({
        account_id: account.id, account_name: account.name ?? null, contact_name: contact?.name ?? null, contact_email: contact?.email ?? null,
      }));
  },
};

/** send-notification with mode admin_blast: one email each, and a line each in History. */
export function sendBlast(ctx: DemoContext, body: Row): Row {
  const subject = text(body.subject);
  const message = text(body.body);
  if (subject.length < 1 || subject.length > 200) throw new DemoRpcError('Subject must be 1–200 characters');
  if (message.length < 1 || message.length > 5000) throw new DemoRpcError('Body must be 1–5000 characters');

  const marketing = body.purpose === 'marketing';
  let list = body.scope === 'people'
    ? peopleRecipients(ctx, body.personIds)
    : scopeRecipients(ctx, { scope: text(body.scope), categoryId: body.categoryId, offeringId: body.offeringId, accountId: body.accountId });
  if (Array.isArray(body.selectedRecipientEmails)) {
    const chosen = new Set(body.selectedRecipientEmails.map((e) => text(e).toLowerCase()));
    list = list.filter((r) => chosen.has(r.recipient_email.toLowerCase()));
  }
  if (marketing && list.length > 0) {
    list = list.filter((r) => agreedToNews(ctx, r.person_id));
    if (list.length === 0) throw new DemoRpcError('No recipients have opted in to marketing email');
  }
  if (list.length === 0) throw new DemoRpcError('No eligible recipients');

  const tenantId = rows(ctx, 'tenants')[0]?.id;
  for (const r of list) {
    sendToOutbox({ to: r.recipient_email, subject, body: message });
    insertRow(ctx, 'notification_log', {
      tenant_id: tenantId, recipient_person_id: r.person_id, recipient_account_member_id: r.account_member_id,
      recipient_email: r.recipient_email, channel: 'email', template_name: 'admin_announcement', subject,
      body_preview: message.slice(0, 200), variables: { subject, body: message, purpose: marketing ? 'marketing' : 'service' },
      status: 'sent', sent_at: new Date().toISOString(),
    });
  }
  return { sent: list.length, failed: 0, total: list.length, copySent: false };
}
