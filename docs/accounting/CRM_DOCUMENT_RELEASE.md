# CRM documents and lead capture

The CRM invoices tab and Accounting overview use the same document settings endpoint. CRM owners with business management permission edit the active BusinessWorkspace. Personal workspaces use Company. Saved terms apply to new documents. The date policy uses UTC calendar days. Leave payment days blank for a draft without a due date. A quote must move from draft to sent to accepted before conversion. Staff record acceptance. The source quote ID is the idempotency key and a unique index retains the link even after cancellation. A second conversion returns 409. Correct voided work by issuing a new quotation. A linked draft cannot be deleted. Issuing a document freezes the available company and customer details, including the logo URL. Legacy records without snapshots keep their previous rendering. A URL does not preserve prior image bytes.

## Integration

Use the lead generation page to create a form and configure its visible fields. The hosted path is /f/SLUG. Replace SLUG with the generated value. Paste either snippet into a custom HTML block on a site that allows embeds. For React use an iframe element or load the script once after mount. CMS-specific compatibility is unverified.

```html
<iframe title="Contact" src="https://aifekr.com/f/SLUG" width="100%" height="640"></iframe>
<script async src="https://aifekr.com/api/public/leadform/SLUG/embed"></script>
```

Generate a server key using the form controls. Rotation invalidates the previous key. The server stores its digest. The owner can POST or DELETE /api/leadgen/forms/ID/credential with their authenticated session and X-Lead-Action set to manage. Keep the key in the caller's secret store as LEAD_SERVER_KEY. Public submissions omit Authorization. Server submissions must include version 1 and a stable unique request key per event. Map external data to the enabled name, phone, email, company and message fields. The website field is a spam trap. Optional attribution uses utm_source, utm_medium, utm_campaign, utm_term and utm_content.

```sh
curl https://aifekr.com/api/public/leadform/SLUG \
  -H "Authorization: Bearer $LEAD_SERVER_KEY" \
  -H 'Idempotency-Key: demo-event-00001' -H 'Content-Type: application/json' \
  --data '{"version":1,"name":"Example","phone":"+12025550123","utm_campaign":"demo"}'
```

Use the same HTTP request in a server-side workflow such as n8n. A real submission creates CRM data. Use a disposable tenant for tests. A repeat key returns success for the original event. HTTP 400 indicates validation failure, 401 invalid credentials, 404 unavailable form, 413 over 16 KiB, 415 wrong media type, 429 throttling and 500 a failed transaction. The per-IP limit is five attempts per form per minute.

## Release

Run npm test -- src/app/api/crm/invoices src/lib/leadgen src/lib/crm on isolated SQLite. Run npx tsc --noEmit and npm run build in both worktrees. Before release, check the following query returns no rows. Investigate duplicates without deleting or merging them.

```sql
SELECT convertedFromId, COUNT(*) FROM CrmInvoice WHERE convertedFromId IS NOT NULL GROUP BY convertedFromId HAVING COUNT(*) > 1;
SELECT COUNT(*) FROM CrmInvoice i LEFT JOIN CrmContact c ON c.id=i.contactId WHERE c.id IS NULL OR i.userId IS NOT c.userId OR i.businessId IS NOT c.businessId;
```

Use scripts/backup-deployment-db.cjs with the production DATABASE_URL and a fresh destination. Verify the backup with SQLite quick_check. Generate the isolated Prisma runtime with npx prisma generate. On a database with matching migration history use npx prisma migrate deploy. On the existing production host use the transactional additive release procedure for 20261231000100_crm_document_identity only. Verify counts, preview, switch backend then UI, and check health and signed-out access. Roll back by switching UI and backend to the previous runtime pair. Keep the extra columns and index. Restore a verified backup only during a coordinated outage with writes paused and later transactions reconciled.

No new application secrets are required. LEAD_IP_SALT or JWT_SECRET supplies the existing IP hash salt. Foreign exchange, accounting adjustments, custom builder controls and configurable downstream automation require further validation and development.
