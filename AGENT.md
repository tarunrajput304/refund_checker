# AGENT.md

## Project overview
Small, single-file Python project that applies the **Chai Corner Café — Customer Refunds SOP**.
It asks **4 simple questions** and decides whether a refund should be **Approved**, **Rejected**, or sent for **Manager approval**.

## Files
- `refund.py` — the full application (rules + decision logic + 4-question CLI).
- `Cafe refund SOP.pdf` — source SOP document.
- `AGENT.md` — this guide for agents working in the repo.

## Refund rules (from SOP)
1. A refund is allowed only within **7 days** of purchase.
2. The customer must show the **bill**.
3. Food or drink that has been **opened** gets **no refund**.
4. Refunds above **500** need **manager approval**.

### Decision logic
- If any of rules 1–3 fails: **Reject** (with reason).
- If rules 1–3 pass and the amount is above 500: **Ask manager**.
- Otherwise: **Approve**.

Refunds are paid back the same way the customer paid (cash or UPI).

## The 4 questions (CLI)
1. How many days since the purchase? (rule 1)
2. Does the customer have the bill? (rule 2)
3. Has the food/drink been opened? (rule 3)
4. What is the refund amount? (rule 4)

## How to run
Requires Python 3 (no external dependencies).

```bash
python refund.py
```

## Code structure (`refund.py`)
- `REFUND_WINDOW_DAYS`, `MANAGER_APPROVAL_LIMIT` — SOP constants.
- `RefundRequest` — the 4 inputs (days since purchase, has bill, is opened, amount).
- `RefundDecision` — result (decision, reason, refund method note).
- `validate_request()` — basic input validation.
- `evaluate_refund()` — core SOP decision logic (single source of truth).
- `main()` — interactive 4-question CLI.

## Editing guidelines
- Keep the project as a single file (`refund.py`) unless asked otherwise.
- Keep SOP rule values in constants, not scattered literals.
- Preserve the decision order: check rules 1–3 first, then the manager-approval threshold.
- Keep the CLI to the 4 SOP questions unless the requirements change.
- If the SOP changes, update the constants/logic and this `AGENT.md` to match.
