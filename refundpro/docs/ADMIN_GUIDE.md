# Administrator guide

For the **Super Admin** and **Administrators**. Day-to-day use of each module is covered in the [User guide](USER_GUIDE.md).

## 1. How access works

Access to any record is decided by four things, checked in the database on every request:

1. **Account status.** Only `active` accounts can do anything. `invited` accounts have not accepted their invitation yet. `suspended` accounts are locked out immediately.
2. **Two-factor authentication.** If **Require two-factor** is on for a user, nothing works until they have verified with their authenticator app in the current session. While **Settings → Security → Require two-factor authentication for confidential finance** is on (the default), the *View Confidential Finance* permission only works in an MFA-verified session, for every user.
3. **Permissions.** A user starts with their role's permissions. Individual **permission switches** on the user can *grant* or *deny* any one permission, overriding the role.
4. **Company access.** Staff see only companies assigned to them, unless they have **Access to all companies**. Each assignment also controls *finance*, *documents* and *downloads* for that company. Clients never have all-company access.

### Permissions

| Permission | Allows |
|---|---|
| View | See records in accessible companies |
| Create | Create companies, applications, tasks, payment requests… |
| Edit | Edit records. Financial edits always need a reason and are logged with old and new values |
| Approve | Approve payments, allocations, stage approvals and reversals |
| Archive | Archive and restore records |
| Download | Download documents and generated PDFs |
| Export | Generate reports (PDF, Excel, CSV, print) |
| Manage Users | Invite, edit, suspend users, and assign companies and permissions |
| View Confidential Finance | Internal Finance, internal facilitator allocations, beneficiaries and profit figures |
| Manage Financial Allocations | Configure allocations and use the Allocation Calculator |
| View Bank Transactions | Bank & Cashbook, full account numbers |
| Post Bank Transactions | Post, import, reconcile and (with *Approve*) reverse transactions |
| Manage Documents | Upload, rename, move, delete, restore and share documents |
| Manage Workflow | Move applications between workflow stages |
| View Audit Logs | Read and verify the audit trail |
| Manage Settings | Settings and Control Centre |

### Default roles

| Role | Default permissions |
|---|---|
| Super Admin | Everything. Cannot be edited, suspended or demoted by anyone else |
| Administrator | Everything except *View Confidential Finance* |
| Finance Officer | View, create, edit, download, export, allocations, bank (view and post), documents |
| Operations Manager | View, create, edit, approve, archive, download, export, documents, workflow |
| Case Officer | View, create, edit, download, documents, workflow |
| Internal Auditor | View, download, export, bank (view), audit logs, confidential finance |
| Staff Member | View, create, edit, download |
| Read-Only User | View |
| Client | View and download within the client portal |
| Custom Role | None. Copy it or create new roles in **User Management → Roles** |

Safeguards built into the database:

- Only the Super Admin can grant *View Confidential Finance* (to a role or a user), create another Super Admin or change the two-factor policy.
- Nobody can change their own role or their own permission switches.
- No one but the Super Admin can modify the Super Admin's account, permissions or sessions.

## 2. Managing members (User Management)

- **Invite member.** Enter name, e-mail, username, phone, department, role, dashboard, an approval limit and the companies to assign. The person receives an invitation e-mail. There is no limit on the number of members.
- **Resend invitation** if the link has expired.
- **Profile & role**: change role, dashboard (executive / operations / staff / client), approval limit, *Require two-factor* and *Access to all companies*.
- **Permission switches**: set each permission to *Inherit from role*, *Grant* or *Deny*.
- **Company & document access**: assign companies and switch finance, documents and downloads per company. Remove an assignment to restrict access immediately.
- **Sessions & login history**: recent sign-ins with IP address and device, plus **Revoke all sessions**, which signs the user out everywhere.
- **Suspend / Reactivate**: suspension blocks the account in the database and in Supabase Auth and revokes all sessions at once. Give a reason; it is logged.
- **Send password reset**: e-mails the user a reset link. Administrators never see or set passwords.
- **Preview as client**: for client accounts, shows exactly what that client will see, using the same database rules.

## 3. Financial rules

### Allocation percentages (Settings)

Templates provide the starting allocation for new applications. The default is 50% client, 25% RARD, 10% auditors, 10% external facilitators and 5% internal facilitators. Each line chooses:

- **Method**: percentage or fixed amount.
- **Basis**: available tax credit, amount applied for, approved refund, actual amount received, agreed service fee, fixed, or a custom approved basis.

Every company's real arrangement is set on its application's **Financial breakdown** and should match the signed agreement. Upload the agreement there.

### Overrides

An authorised user can override a calculated amount. The **reason** and a **supporting document** are mandatory. The calculated value, the override and the reason are all kept and shown, and the change is recorded in the audit log.

### Alerts

The system raises alerts when:

- allocations exceed the funds
- percentages on one basis do not total 100%
- funds remain unallocated
- the received amount differs from the approved amount
- a manual amount differs from its calculated value
- a payment exceeds what is owed
- a beneficiary has already been paid in full
- a transaction looks like a duplicate

**Unallocated funds are never counted as profit.**

### Government, public officials and regulators

Allocations and payments to these beneficiaries require:

- a lawful payment basis
- an official invoice or assessment
- the approved beneficiary
- an official payment channel

Anything missing is flagged for **compliance review**. A payment request to such a beneficiary cannot be submitted for approval until its engagement is approved and compliance is cleared. RefundPro does not permit payments intended to influence audit findings, refund approvals or regulatory decisions.

## 4. Payment approvals

Each band in **Settings → Approval limits** sets:

- an amount range
- the number of approval levels (1–5)
- which roles may approve
- whether self-approval is allowed (off by default)

The defaults are:

| Band | Levels | Approvers |
|---|---|---|
| Up to ₦1,000,000 | 1 | Super Admin, Administrator, Operations Manager |
| ₦1,000,000 – ₦10,000,000 | 2 | Super Admin, Administrator, Operations Manager |
| Above ₦10,000,000 | 2 | Super Admin, Administrator |

Each user can also have a personal **approval limit**.

The database enforces:

- a requester cannot approve their own request
- each level needs a different approver
- the approver's role and limit must cover the amount

A request moves through Draft → Submitted → Awaiting Approval → Approved / Rejected → Processing → Paid → Reconciled, or Reversed. Paying a request posts the bank transaction and updates beneficiary and company balances.

## 5. Corrections and reversals

**Posted transactions are never edited or deleted.** To correct one:

1. Open the transaction in **Bank & Cashbook** and choose **Reverse**. This requires *Post Bank Transactions* and *Approve*, plus a reason.
2. The reversal posts an equal and opposite entry. Both stay in the ledger and the history.
3. Post the correct replacement transaction.

Other financial fields (applications, allocations, facilitators, beneficiaries) can be corrected with a mandatory reason. The audit log keeps the previous and new values.

## 6. Control Centre (Settings)

| Tab | Purpose |
|---|---|
| Control Centre | Shortcuts to users, roles, companies, bank accounts, audit logs, archived records |
| Organisation & branding | Name, address, logo, colours, report header and footer |
| Allocation percentages | Allocation templates |
| Approval limits | Payment approval bands (Super Admin) |
| Workflow stages | Name, expected days, responsible office and whether each of the 17 stages can be skipped |
| Report templates | Enable or disable each of the 20 templates; header and footer text, page orientation, confidentiality watermark and signature block |
| Security & notifications | Idle sign-out, the two-factor policy for confidential finance, overdue-task escalation days, stage-overdue alerts, document-expiry warning days, e-mail notifications and the daily digest |
| Archived records | Restore archived companies, applications, facilitators and providers |
| Backup & demo | Backup instructions and, in a demo project only, **Clear demo data** |

## 7. Audit trail

**Audit Logs** shows who did what and when, with the previous and new values, the reason, the IP address and the session. Filter by user, action, table, company and date. Export the result with the *Audit Trail Report*.

Entries are chained with SHA-256 hashes and cannot be updated, deleted or truncated through the application or the API. Every time **Audit Logs** opens it recomputes the chain and shows "Tamper check passed", or the first entry that does not match. Check it monthly and after any restore.

## 8. Documents

Every company gets 17 standard folders, from *01. Company Registration Documents* to *17. Other Documents*. Folder *16. Confidential Internal Documents* is visible only with *View Confidential Finance*.

- **Restrict** a document to named users, or mark it **client-visible** to publish it in the client portal.
- **Share links** expire after at most 30 days. Every download through a link is logged. Revoke a link at any time.
- **Deleted** documents go to the **Recycle bin** and can be restored.

## 9. Demo data

Demo data must live in a separate Supabase project. See the README. **Clear demo data** is only possible where the environment is marked as a demo. That setting cannot be changed from the application.
