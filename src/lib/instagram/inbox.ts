/** Groups stored Instagram messages into one conversation per contact. Pure, so every rule here is unit tested. */
export interface DirectRow {
  id: string; senderId: string; direction: string; text: string | null; replyText: string | null; replyMessageId: string | null;
  status: string; error: string | null; origin: string | null; campaignId: string | null; contactUsername: string | null; createdAt: Date;
}
export interface CampaignSendRow { id: string; campaignId: string | null; commenterId: string; commenterUsername: string | null; dmText: string | null; createdAt: Date }
export interface InboxMessage {
  id: string; direction: "inbound" | "outbound"; text: string | null; status: string; error: string | null; at: Date;
  /** Outbound only. "manual" is typed by a person, in Instagram or here. */
  origin: "campaign" | "rule" | "manual" | null; campaign: string | null;
  /** The campaign message was sent before texts were stored. */
  textNotStored?: boolean;
}
export interface InboxThread { contactId: string; username: string | null; canReply: boolean; lastAt: Date; messages: InboxMessage[] }

export function buildThreads(rows: DirectRow[], earlierSends: CampaignSendRow[], campaignNames: Map<string, string>): InboxThread[] {
  const threads = new Map<string, InboxThread>();
  const keyByName = new Map<string, string>();
  const thread = (contactId: string, username: string | null) => {
    // Meta can give one person two ids (comment and message); the @name joins them.
    const name = username?.toLowerCase();
    const key = (name && keyByName.get(name)) || contactId;
    let t = threads.get(key);
    if (!t) threads.set(key, (t = { contactId, username, canReply: false, lastAt: new Date(0), messages: [] }));
    if (name) { t.username ??= username; keyByName.set(name, key); }
    return t;
  };
  const push = (t: InboxThread, m: InboxMessage) => { t.messages.push(m); if (m.at > t.lastAt) t.lastAt = m.at; };
  const nameOf = new Map(rows.filter((r) => r.contactUsername).map((r) => [r.senderId, r.contactUsername]));
  const campaign = (id: string | null) => (id ? campaignNames.get(id) ?? null : null);

  for (const r of rows) {
    const t = thread(r.senderId, r.contactUsername ?? nameOf.get(r.senderId) ?? null);
    if (r.direction === "inbound") {
      // Replying is only allowed to the id that wrote to this account.
      t.canReply = true;
      t.contactId = r.senderId;
      push(t, { id: r.id, direction: "inbound", text: r.text, status: "received", error: null, at: r.createdAt, origin: null, campaign: null });
      // Rule replies from before outbound rows existed live only on the inbound row.
      if (r.replyText && r.status === "sent" && !r.replyMessageId)
        push(t, { id: `${r.id}:reply`, direction: "outbound", text: r.replyText, status: "sent", error: null, at: new Date(r.createdAt.getTime() + 1), origin: "rule", campaign: null });
    } else {
      push(t, { id: r.id, direction: "outbound", text: r.text, status: r.status, error: r.error, at: r.createdAt, origin: r.origin === "campaign" || r.origin === "rule" ? r.origin : "manual", campaign: campaign(r.campaignId) });
    }
  }
  for (const s of earlierSends) {
    if (s.dmText !== null || !s.commenterId) continue;
    push(thread(s.commenterId, s.commenterUsername), { id: `comment:${s.id}`, direction: "outbound", text: null, status: "sent", error: null, at: s.createdAt, origin: "campaign", campaign: campaign(s.campaignId), textNotStored: true });
  }
  const list = [...threads.values()];
  for (const t of list) t.messages.sort((a, b) => a.at.getTime() - b.at.getTime());
  return list.sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime());
}
