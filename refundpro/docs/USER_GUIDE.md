# User guide

You see only the menu items and companies your administrator has given you access to. If something described here is missing for you, you do not have the permission for it.

## Getting started

1. Open the invitation e-mail and click **Accept invitation**. Choose a password: at least 12 characters, with upper- and lower-case letters, a number and a symbol.
2. If two-factor authentication is required, scan the QR code with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…) and enter the 6-digit code. You will be asked for a code each time you sign in.
3. **My profile** (user menu, top right): update your name and phone, change your password, and add or remove authenticator apps.

Forgot your password? Use **Forgot password** on the sign-in page. You are signed out automatically after a period of inactivity.

### Around the screen

- **Sidebar**: modules. Collapse it with the arrow. On phones, open it with the menu button.
- **Global search** (top bar): companies, applications, references (COMP-, REF-, PAY-), transactions, payment requests, facilitators, beneficiaries, tasks and documents you have access to.
- **Notifications** (bell): reminders, approvals waiting for you, mentions, overdue alerts and House Updates. They appear in real time. Allow browser notifications when asked to receive them while the tab is in the background.
- **Privacy mode** (eye icon): masks every amount on your screen, e.g. while presenting. Click again to show the amounts.
- **Dark mode** (moon icon).
- Money is shown as ₦1,234,567.89 and dates as DD/MM/YYYY (Lagos time). Enter amounts with or without commas, with at most two decimals.
- RefundPro can be installed as an app: use "Install" or "Add to Home Screen" in your browser.

## Dashboard

Summary cards and charts for the companies you can access. Filter by company, date range, month, quarter, year, officer, refund status, payment status and stage. Figures update automatically when records change. Executive figures (profit, internal allocations) appear only for users with financial clearance.

## Companies

- **Add New Company** creates the profile, a COMP-YYYY-#### reference and the 17 standard document folders. You are warned if the name, registration number or TIN looks like an existing company.
- The profile tabs are **Overview**, **Refund Applications**, **Financial Breakdown**, **Facilitators**, **Transactions**, **Documents**, **Process Timeline**, **Communication**, **Tasks and Reminders** and **Activity History**.
- **Archive** hides a company from active lists without deleting anything. Administrators can restore it.
- Bank account numbers are stored encrypted and shown masked (••••1234) unless you have bank permissions.

## Refund applications

A company can have any number of applications (REF-YYYY-####), each for a tax year or period. Record the available tax credit, the amount applied for, the approved refund and the platform (TaxProMax or REV360).

### Financial breakdown

Each allocation line has a category, a **method** (percentage or fixed) and a **basis**. The basis is shown beside every amount. Totals, outstanding balances and unallocated funds recalculate automatically, and alerts appear at the top.

- **Apply template** loads a standard allocation. Adjust it to the signed agreement.
- **Override** replaces a calculated amount. A reason and a supporting document are required. Both values remain visible.
- **Facilitator pool**: distribute a facilitator allocation among several facilitators equally, by percentage, by fixed amounts or by a custom split. Distributions can never exceed the pool. The remaining balance is shown.
- Money that is not allocated is shown as **unallocated**. It is never counted as profit.

### Workflow

The application moves through 17 stages, from **Company Onboarding** to **Reconciliation and Closure**. Each stage records:

- status, assigned officer, start, expected and actual dates, and days spent
- responsible office and contact
- documents, comments, next action and reminder date
- approval and activity history

Moving forward or backward (or skipping stage 9, *External Auditor Engagement*) requires a reason.

At **Payment Received** you link the bank transaction that recorded the refund, so the ledger and the case agree.

## Process Tracker

Every application in one place, shown as a **Kanban board**, a **table** or a **progress timeline**. Overdue stages are highlighted. The responsible officer is notified automatically when a stage exceeds its expected time.

## Financial Overview (consolidated refund schedule)

A spreadsheet-style schedule of every application. It shows taxpayer, amounts available, applied, approved and received, client percentage and entitlement, each allocation category, total allocated and paid, outstanding and unallocated balances, and status.

- Search, filter and sort.
- Show or hide columns, resize columns and freeze the header.
- Expand a row for its breakdown. Edit the cells you are authorised to edit.
- Export to PDF (landscape), Excel or print.

Totals are at the bottom. Users without confidential clearance see the external view, built from the same records.

## Internal Finance (restricted)

Available only with *View Confidential Finance*, in a two-factor-verified session. It shows:

- internal facilitator allocations and beneficiaries
- management commissions and internal expenses
- profit calculations and internal transactions
- confidential agreements and notes

## Allocation Calculator

A what-if calculator. Try percentages, fixed amounts and bases against any amounts before saving them to an application. It uses the same rounding as the database, to the kobo.

## Facilitators, Auditors and Beneficiaries

- **Facilitators** are external, internal, introducing agents, consultants or other providers. Each has bank details, an agreed percentage or fixed amount, an agreement, and a **personal statement** of every company, amount earned, paid and outstanding.
- **Auditors & service providers** have engagements per company: agreed fee and basis, invoice, approval, payments and receipts. Engagements with government or regulatory bodies need a lawful basis, an official invoice or assessment and an official channel, and are flagged for compliance review until cleared.
- **Beneficiaries** lists everyone who can be paid, with their statement across companies.

## Bank & Cashbook

- **Transactions**: every movement on the registered accounts, with a running balance. Filter by account, date, type, category, company, recipient or status.
- **New transaction** records:
  - date and time, account, credit or debit, amount, category and purpose
  - sender and recipient with their bank and account number
  - company and application
  - bank reference, session ID, method and charges
  - receipt and invoice
  - initiated by and approved by

  Possible duplicates are flagged before saving. A **transfer between registered accounts** is recorded once and is not counted as income or expense.
- **Reverse**: posted transactions are never edited or deleted. A reversal (with approval and a reason) posts the opposite entry. Then post the corrected one.
- **Payment voucher**: print or download a voucher for any payment.
- **Daily** and **monthly cashbook**: opening balance, receipts, payments and closing balance per day or month.
- **Reconcile**: upload a bank statement (CSV or Excel), let **Auto-match** pair lines with transactions, match the rest manually, and complete the reconciliation once the difference is ₦0.00. Unmatched lines and transactions stay listed.

## Payment requests

1. **New payment request**: beneficiary, amount, purpose, company, bank details and supporting documents. It starts as a **Draft**.
2. **Submit**. The request goes to the approvers for its amount band. Large amounts need several levels, each by a different person. You cannot approve your own request.
3. Approvers **approve** (optional comment) or **reject** (comment required).
4. Finance marks it **Processing**, then **Paid**. This posts the bank transaction, updates the beneficiary and company balances, and produces the payment confirmation.
5. It becomes **Reconciled** once matched to the bank statement.

## Documents

- Every company has 17 standard folders. You can create your own folders and subfolders.
- **Upload**: drag and drop or choose several files. Accepted types are PDF, Word, Excel, CSV, JPEG, PNG, PowerPoint and ZIP, up to 50 MB each.
- **Preview** PDFs and images in the browser. Rename, move, describe and set an expiry date (you are reminded before it expires).
- **New version** keeps every earlier version. Upload and download history is recorded.
- **Share link**: a secure link that expires (at most 30 days) and can be revoked.
- **Delete** moves a document to the **Recycle bin**, from which it can be restored.
- Confidential and restricted documents are visible only to the people allowed to see them, including in search.

## Team Chat and House Updates

- **Rooms** include general team chat, company rooms, department channels, management-only rooms, private groups and direct messages.
- **Messages** support replies (threads), @mentions, file attachments, voice notes, pinning, editing, search and read receipts.
- **Convert to task** turns a message into a task linked to the conversation.
- **House Updates** are announcements from management. Updates can be pinned to the top; those marked important or urgent are also e-mailed. Mark them read to clear the notification.

## Tasks & Reminders and Calendar

- **Tasks** have:
  - title, description, company or application, and assignee
  - priority (Low, Medium, High, Urgent)
  - start date, due date and reminder date
  - supporting documents and comments
  - completion evidence (a file you attach when completing)
- Tabs: My tasks, Today, Upcoming, Overdue, Created by me, All, Done and Reminders.
- **Reminders** can be one-off or repeat daily, weekly or monthly. Overdue tasks are escalated to management after the configured number of days.
- **Calendar**: a month view of tasks, reminders, expected stage completions, next actions and document expiry dates, with an agenda for the selected day.

## Reports

Choose a template, set its options (company, period, account, beneficiary…), **Preview** it, then download it as **PDF**, **Excel** or **CSV**, or **print** it.

Each report has a reference number (RPT-…), the reporting period, page numbers, totals, prepared-by and approved-by lines, and a watermark when it is confidential. Every export is recorded in the **History** tab.

You only see templates, and only receive figures, that you are authorised for. Confidential details are removed on the server, not just hidden.

The 20 templates are:

1. Executive Financial Summary
2. Confidential Internal Financial Report
3. Client Refund Statement
4. Third-Party Progress Report
5. Company Financial Breakdown
6. Facilitator Payment Statement
7. Auditor Payment Statement
8. Bank Transaction Report
9. Daily Cashbook
10. Monthly Financial Report
11. Outstanding Payment Report
12. Refund Application Status Report
13. Payment Voucher
14. Payment Receipt
15. Audit Trail Report
16. Bank Reconciliation Report
17. Individual Beneficiary Statement
18. Profit and Loss Report
19. Company Process Timeline
20. Consolidated Company Refund Schedule

## Client portal (clients and authorised third parties)

After signing in you see only the companies you have been given access to. For each application the portal shows:

- reference and current stage
- verified tax credit, amount applied for and approved refund
- agreed service charges and disclosed deductions
- net entitlement, amount paid to you and outstanding balance
- submission date and next expected action
- approved documents and payment confirmations

Download your **Client Refund Statement** from the portal.

Internal notes, other companies, internal facilitators, internal chat and private bank information are never shown to clients.
