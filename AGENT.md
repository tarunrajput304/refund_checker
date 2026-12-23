# AGENT.md

## Project overview
Project that applies the **Chai Corner Cafe - Customer Refunds SOP**. It includes a
Python 4-question CLI, a Python Gemini chatbot, and a React **Ink** terminal chat UI.
Decisions are **Approved**, **Rejected**, or sent for **Manager approval**.

## Files
- `refund.py` - the SOP rules + decision logic + 4-question CLI.
- `chatbot.py` - terminal chatbot powered by the Gemini API (SOP-only answers).
- `src/App.tsx`, `src/gemini.ts`, `src/sop.ts`, `src/mail.ts`, `src/index.tsx` - React Ink terminal chat UI.
- `package.json`, `tsconfig.json` - Node/TypeScript setup for the Ink app.
- `.env` - holds API keys/config (git-ignored; never commit it).
- `Cafe refund SOP.pdf` - source SOP document.
- `AGENT.md` - this guide for agents working in the repo.

## Refund rules (from SOP)
1. A refund is allowed only within **7 days** of purchase.
2. The customer must show the **bill**.
3. Food or drink that has been **opened** gets **no refund**.
4. Refunds above **500** need **manager approval**.

### Decision logic
- If any of rules 1-3 fails: **Reject** (with reason).
- If rules 1-3 pass and the amount is above 500: **Ask manager**.
- Otherwise: **Approve**.

Refunds are paid back the same way the customer paid (cash or UPI).

## The 4 questions (CLI)
1. How many days since the purchase? (rule 1)
2. Does the customer have the bill? (rule 2)
3. Has the food/drink been opened? (rule 3)
4. What is the refund amount? (rule 4)

## How to run
Python 3 has no external dependencies. The Ink UI needs Node 22+ and `npm install`.

```bash
# 4-question CLI
python refund.py

# Python Gemini terminal chatbot (needs GEMINI_API_KEY in .env)
python chatbot.py

# React Ink terminal chat UI
npm install
npm start
npm run build   # TypeScript check
```

### Ink chat (JSON + end-of-chat actions)
- `src/gemini.ts` calls Gemini (`temperature=0.2`, JSON response) with a strict SOP system prompt that asks the model to return **only JSON** (`type`, `reply`, `case`, `decision`).
- `src/sop.ts` parses/validates that JSON and resolves the final decision locally with `evaluateRefund()` (the model's decision is never trusted over SOP). This keeps the SOP guard in system code.
- The chat collects the 4 SOP facts, then ends in exactly one of 3 outcomes:
  1. **Reject**: shows `Refund Rejected` and the SOP reason.
  2. **Approve**: asks the user for their email, then sends a "Refund Approved" confirmation via Resend.
  3. **Ask manager**: asks for the customer name, then sends a manager email via Resend with subject `Refund Query : <user name>` and the case details.
- `src/mail.ts` sends mail through the Resend REST API (`fetch`, no extra dependency). Errors are surfaced in-chat (no crashes).

### Python chatbot
`chatbot.py` uses the Gemini REST API with `temperature=0.2`, a strict SOP-only
system prompt, a 3-turn history cap, and `maxOutputTokens=200`. A local guard
checks any `DECISION:` line against `evaluate_refund()` and overrides Gemini if
it disagrees with the SOP. Optional `GEMINI_MODEL` in `.env` overrides the
default model (`gemini-3.5-flash-lite`).

## Environment (`.env`)
- `GEMINI_API_KEY` - Gemini API key (required for chatbots).
- `GEMINI_MODEL` - optional Gemini model override.
- `RESEND_API_KEY` - Resend API key (for Ink email sending).
- `SENDER_MAIL` - verified sender/from address for Resend.
- `MANAGER_MAIL` - manager recipient for escalation emails.

## Code structure (`refund.py`)
- `REFUND_WINDOW_DAYS`, `MANAGER_APPROVAL_LIMIT` - SOP constants.
- `RefundRequest` - the 4 inputs (days since purchase, has bill, is opened, amount).
- `RefundDecision` - result (decision, reason, refund method note).
- `validate_request()` - basic input validation.
- `evaluate_refund()` - core SOP decision logic (single source of truth).
- `main()` - interactive 4-question CLI.

## Code structure (`chatbot.py`)
- `load_env()` - reads `GEMINI_API_KEY` from `.env` (real env vars win).
- `build_system_prompt()` - SOP text built from `refund.py` constants.
- `call_gemini()` - Gemini REST call at temperature 0.2 with small output cap.
- `check_against_sop()` - local guard using `evaluate_refund()`.
- `main()` - terminal chat loop with compact history and clean exit handling.

## Code structure (`src/`)
- `sop.ts` - SOP constants, JSON contract parsing, and a JS mirror of `evaluate_refund()` (local decision guard).
- `gemini.ts` - loads `.env` via dotenv and calls Gemini (JSON response) at temperature 0.2.
- `mail.ts` - Resend email helpers (approval confirmation + manager escalation).
- `App.tsx` - Ink chat UI/state machine (language -> collect facts -> reject/approve/ask-manager end states).
- `index.tsx` - renders `<App />`.

## Editing guidelines
- Keep SOP rules in constants; `sop.ts` and `refund.py` must stay in sync.
- Keep SOP rule values in constants, not scattered literals.
- Preserve the decision order: check rules 1-3 first, then the manager-approval threshold.
- Keep the CLI to the 4 SOP questions unless the requirements change.
- Never commit secrets from `.env`.
- If the SOP changes, update the constants/logic and this `AGENT.md` to match.
