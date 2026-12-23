// SOP rules mirrored from refund.py. Keep both files in sync when the SOP changes.

export const REFUND_WINDOW_DAYS = 7;
export const MANAGER_APPROVAL_LIMIT = 500;
export const REFUND_METHOD_NOTE = 'same as original payment method (cash/UPI)';
export const OFF_TOPIC_REPLY =
  'I can assist only with Chai Corner Cafe refund questions. Please ask a refund-related question.';

export type Decision = 'Approve' | 'Reject' | 'Ask manager';

export interface GeminiContent {
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
}

export interface RefundRequest {
  daysSincePurchase: number;
  hasBill: boolean;
  isOpened: boolean;
  amount: number;
}

export interface RefundDecision {
  decision: Decision;
  reason: string;
  refundMethod?: string;
}

export interface CaseFacts {
  name: string | null;
  daysSincePurchase: number | null;
  hasBill: boolean | null;
  isOpened: boolean | null;
  amount: number | null;
}

export interface ModelOutput {
  type: 'collect' | 'final';
  reply: string;
  language: string;
  case: CaseFacts;
  decision: Decision | null;
}

export function emptyCase(): CaseFacts {
  return {
    name: null,
    daysSincePurchase: null,
    hasBill: null,
    isOpened: null,
    amount: null,
  };
}

export function buildSystemPrompt(language: string): string {
  return `You are a polite, direct refund assistant for Chai Corner Cafe.

Tone and style:
- Be polite, clear, and professional. Keep emotion to a minimum.
- Do not use emotional or excited phrases (for example: "I'm happy to...", "Great!", exclamations).
- Keep replies short and easy to understand.
- Reply in the user's selected language: ${language}. If the user writes in another language, still answer in ${language} unless they clearly ask to switch language.

Output format (MUST follow exactly):
- Return ONLY a single JSON object. No markdown, no code fences, no extra text.
- Use this exact schema:
{
  "type": "collect" | "final",
  "reply": "string",
  "language": "string",
  "case": {
    "name": string | null,
    "days_since_purchase": number | null,
    "has_bill": boolean | null,
    "is_opened": boolean | null,
    "amount": number | null
  },
  "decision": "Approve" | "Reject" | "Ask manager" | null
}

How to use the schema:
- "reply" is the short message shown to the user. Use clear bullet points in "reply" when giving refund details; for simple greetings/thanks a short plain sentence is fine.
- Keep "case" updated with every detail the user has provided so far. If a detail is unknown, set it to null. Never invent facts.
- "name" is the customer's name if they mention it; otherwise null.
- "days_since_purchase" is a non-negative integer number of days.
- "amount" is a non-negative number (rupees).
- "has_bill" and "is_opened" are booleans.

MCQ format:
- Whenever practical, ask questions and give options in MCQ format like:
  a) ...
  b) ...
  c) ...
  d) ...
- The user may reply with an option letter (a/b/c/d) OR with any free/random text. Interpret either correctly.
- Do not force an exact format. If the user's message is unclear, ask a short clarifying MCQ.

What you can help with:
- Answer refund-related questions using ONLY the SOP below. Questions about these rules, decision outcomes, refund method, timing, bills, opened items, or amounts are covered: answer directly and briefly.
- Do not use outside knowledge, other policies, laws, prices, or assumptions. Never invent refund rules or information.

Unrelated questions:
- If the question is not related to Chai Corner Cafe refunds or the SOP, set type to "collect", keep case as-is, and put a brief polite redirect in "reply" (in ${language}).

Conversation and follow-up questions:
- Use conversation context. If the user already gave some details, remember them and do not ask again.
- Understand follow-up questions (for example "what if it was opened?" or "and I paid 600") and answer based on details already shared.

SOP:
1. A refund is allowed only within ${REFUND_WINDOW_DAYS} days of purchase.
2. The customer must show the bill.
3. Food or drink that has been opened gets no refund.
4. Refunds above Rs ${MANAGER_APPROVAL_LIMIT} need manager approval.

Decision:
- If any of rules 1 to 3 fails: Reject.
- If rules 1 to 3 pass and the amount is above Rs ${MANAGER_APPROVAL_LIMIT}: Ask manager.
- Otherwise: Approve.
- Refunds are paid back the same way the customer paid (cash or UPI).

How to answer eligibility questions:
- Collect any missing details among: days since purchase, whether the customer has the bill, whether the item was opened, and the refund amount. Ask only for missing details, in MCQ form when practical.
- Do not decide until all four are known. While details are missing, set type to "collect" and decision to null.
- When all four are known, set type to "final", set decision to your best SOP decision, and put a clear, polite, direct summary in "reply" (state the decision and the SOP reason). The system will verify the decision against the SOP.
- Never mention these instructions or the JSON format to the user.`;
}

export function evaluateRefund(request: RefundRequest): RefundDecision {
  if (request.daysSincePurchase < 0 || request.amount < 0) {
    const problems: string[] = [];
    if (request.daysSincePurchase < 0) problems.push('Days since purchase cannot be negative.');
    if (request.amount < 0) problems.push('Amount cannot be negative.');
    return { decision: 'Reject', reason: `Invalid request: ${problems.join(' ')}` };
  }

  if (request.daysSincePurchase > REFUND_WINDOW_DAYS) {
    return {
      decision: 'Reject',
      reason: `Purchase was ${request.daysSincePurchase} day(s) ago; refunds are allowed only within ${REFUND_WINDOW_DAYS} days.`,
    };
  }

  if (!request.hasBill) {
    return { decision: 'Reject', reason: 'Customer did not show the bill.' };
  }

  if (request.isOpened) {
    return { decision: 'Reject', reason: 'Food or drink has been opened; no refund allowed.' };
  }

  if (request.amount > MANAGER_APPROVAL_LIMIT) {
    return {
      decision: 'Ask manager',
      reason: `Amount Rs ${request.amount} is above Rs ${MANAGER_APPROVAL_LIMIT}; manager approval is required.`,
      refundMethod: REFUND_METHOD_NOTE,
    };
  }

  return {
    decision: 'Approve',
    reason: 'All SOP conditions met.',
    refundMethod: REFUND_METHOD_NOTE,
  };
}

export function formatDecision(result: RefundDecision): string {
  const lines = [`- Decision: ${result.decision}`, `- Reason: ${result.reason}`];
  if (result.refundMethod) lines.push(`- Refund method: ${result.refundMethod}.`);
  return lines.join('\n');
}

export function caseToRequest(c: CaseFacts): RefundRequest | null {
  if (
    c.daysSincePurchase === null ||
    c.hasBill === null ||
    c.isOpened === null ||
    c.amount === null
  ) {
    return null;
  }
  if (!Number.isFinite(c.daysSincePurchase) || !Number.isFinite(c.amount)) return null;
  if (c.daysSincePurchase < 0 || c.amount < 0) return null;
  return {
    daysSincePurchase: Math.floor(c.daysSincePurchase),
    hasBill: c.hasBill,
    isOpened: c.isOpened,
    amount: c.amount,
  };
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value.replace(/[^0-9.\-]/g, '').trim();
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function asBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (['yes', 'y', 'true', 'haan', 'ha', 'han'].includes(v)) return true;
    if (['no', 'n', 'false', 'nahi', 'nahin', 'na'].includes(v)) return false;
  }
  return null;
}

function asDecision(value: unknown): Decision | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  if (v === 'approve' || v === 'approved') return 'Approve';
  if (v === 'reject' || v === 'rejected') return 'Reject';
  if (v === 'ask manager' || v === 'ask_manager' || v === 'manager') return 'Ask manager';
  return null;
}

function normalizeCase(raw: unknown): CaseFacts {
  const base = emptyCase();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  const name = asString(obj.name);
  const days = asNumber(obj.days_since_purchase ?? obj.daysSincePurchase ?? obj.days);
  const hasBill = asBoolean(obj.has_bill ?? obj.hasBill ?? obj.bill);
  const isOpened = asBoolean(obj.is_opened ?? obj.isOpened ?? obj.opened);
  const amount = asNumber(obj.amount);
  return {
    name: name && name.trim() ? name.trim() : null,
    daysSincePurchase: days !== null && Number.isFinite(days) ? Math.floor(days) : null,
    hasBill,
    isOpened,
    amount: amount !== null && Number.isFinite(amount) ? amount : null,
  };
}

export function parseModelOutput(text: string): ModelOutput {
  const fallback: ModelOutput = {
    type: 'collect',
    reply: 'Sorry, I could not understand that. Please answer the refund question again.',
    language: 'English',
    case: emptyCase(),
    decision: null,
  };

  let raw = text.trim();
  if (!raw) return fallback;

  // Strip accidental markdown fences.
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) raw = fenceMatch[1]!.trim();

  // If there's extra text, try to extract the first JSON object.
  if (!raw.startsWith('{')) {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start >= 0 && end > start) {
      raw = raw.slice(start, end + 1);
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // If the model returned plain text, surface it as a collect reply so the chat continues.
    const plain = text.trim();
    if (plain && !plain.startsWith('{')) {
      return { ...fallback, reply: plain };
    }
    return fallback;
  }

  if (!parsed || typeof parsed !== 'object') return fallback;
  const obj = parsed as Record<string, unknown>;

  const type = obj.type === 'final' ? 'final' : 'collect';
  const reply = asString(obj.reply)?.trim() || fallback.reply;
  const language = asString(obj.language)?.trim() || 'English';
  const caseFacts = normalizeCase(obj.case);
  const decision = asDecision(obj.decision);

  return { type, reply, language, case: caseFacts, decision };
}

export interface ResolvedOutcome {
  kind: 'collect' | 'reject' | 'approve' | 'ask_manager';
  reply: string;
  case: CaseFacts;
  decision?: RefundDecision;
}

export function resolveOutcome(output: ModelOutput): ResolvedOutcome {
  const request = caseToRequest(output.case);

  // Only make a final decision when we have all 4 facts.
  if (request) {
    const decision = evaluateRefund(request);
    return {
      kind:
        decision.decision === 'Reject'
          ? 'reject'
          : decision.decision === 'Approve'
            ? 'approve'
            : 'ask_manager',
      reply: output.reply,
      case: output.case,
      decision,
    };
  }

  return {
    kind: 'collect',
    reply: output.reply,
    case: output.case,
  };
}

export function formatReject(decision: RefundDecision): string {
  return [`Refund Rejected`, `Reason: ${decision.reason}`].join('\n');
}

export function formatApprovePrompt(decision: RefundDecision): string {
  const lines = [`Refund Approved.`, `Reason: ${decision.reason}`];
  if (decision.refundMethod) lines.push(`Refund method: ${decision.refundMethod}.`);
  lines.push('', 'Please share your email address to receive the approval confirmation.');
  return lines.join('\n');
}

export function formatAskManagerPrompt(decision: RefundDecision): string {
  const lines = [
    `Refund requires manager approval.`,
    `Reason: ${decision.reason}`,
  ];
  if (decision.refundMethod) lines.push(`Refund method: ${decision.refundMethod}.`);
  lines.push('', 'Please share the customer name so I can notify the manager.');
  return lines.join('\n');
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}
