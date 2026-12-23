import {
  MANAGER_APPROVAL_LIMIT,
  REFUND_METHOD_NOTE,
  REFUND_WINDOW_DAYS,
  type CaseFacts,
  type RefundDecision,
} from './sop.js';

const RESEND_API_URL = 'https://api.resend.com/emails';
const TIMEOUT_MS = 15_000;

export interface MailResult {
  ok: boolean;
  error?: string;
  id?: string;
}

interface MailConfig {
  apiKey: string;
  sender: string;
  manager: string;
}

function getConfig(): MailConfig | { error: string } {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const sender = process.env.SENDER_MAIL?.trim();
  const manager = process.env.MANAGER_MAIL?.trim();
  if (!apiKey) return { error: 'RESEND_API_KEY is missing in .env.' };
  if (!sender) return { error: 'SENDER_MAIL is missing in .env.' };
  if (!manager) return { error: 'MANAGER_MAIL is missing in .env.' };
  return { apiKey, sender, manager };
}

async function sendMail(
  config: MailConfig,
  payload: { to: string; subject: string; text: string },
): Promise<MailResult> {
  try {
    const response = await fetch(RESEND_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.sender,
        to: [payload.to],
        subject: payload.subject,
        text: payload.text,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    const raw = await response.text();
    let parsed: unknown = null;
    try {
      parsed = raw ? JSON.parse(raw) : null;
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      let message = `Resend API error (${response.status}).`;
      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        const err = obj.error;
        if (typeof err === 'string') message = `Resend API error (${response.status}): ${err}`;
        else if (err && typeof err === 'object' && typeof (err as Record<string, unknown>).message === 'string') {
          message = `Resend API error (${response.status}): ${(err as Record<string, unknown>).message as string}`;
        } else if (typeof obj.message === 'string') {
          message = `Resend API error (${response.status}): ${obj.message}`;
        }
      }
      return { ok: false, error: message.slice(0, 300) };
    }

    const id =
      parsed && typeof parsed === 'object' && typeof (parsed as Record<string, unknown>).id === 'string'
        ? ((parsed as Record<string, unknown>).id as string)
        : undefined;
    return { ok: true, id };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `Could not send email: ${detail}`.slice(0, 300) };
  }
}

function fmtBool(value: boolean | null): string {
  if (value === null) return 'Not provided';
  return value ? 'Yes' : 'No';
}

function fmtAmount(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'Not provided';
  return `Rs ${value}`;
}

function fmtDays(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'Not provided';
  return `${Math.floor(value)} day(s)`;
}

export async function sendRefundApprovedEmail(
  toEmail: string,
  facts: CaseFacts,
  decision: RefundDecision,
): Promise<MailResult> {
  const config = getConfig();
  if ('error' in config) return { ok: false, error: config.error };

  const subject = 'Refund Approved - Chai Corner Cafe';
  const nameLine = facts.name ? `Customer name: ${facts.name}` : 'Customer name: Not provided';
  const text = [
    'Hello,',
    '',
    'Your refund request at Chai Corner Cafe has been approved.',
    '',
    'Case details:',
    `- ${nameLine}`,
    `- Days since purchase: ${fmtDays(facts.daysSincePurchase)}`,
    `- Bill shown: ${fmtBool(facts.hasBill)}`,
    `- Item opened: ${fmtBool(facts.isOpened)}`,
    `- Refund amount: ${fmtAmount(facts.amount)}`,
    `- Decision: ${decision.decision}`,
    `- Reason: ${decision.reason}`,
    `- Refund method: ${decision.refundMethod ?? REFUND_METHOD_NOTE}`,
    '',
    'Thank you,',
    'Chai Corner Cafe',
  ].join('\n');

  return sendMail(config, { to: toEmail, subject, text });
}

export async function sendManagerEscalationEmail(
  customerName: string,
  facts: CaseFacts,
  decision: RefundDecision,
): Promise<MailResult> {
  const config = getConfig();
  if ('error' in config) return { ok: false, error: config.error };

  const subject = `Refund Query : ${customerName}`;
  const text = [
    `Subject: ${subject}`,
    '',
    'Hello Manager,',
    '',
    'A refund request needs your approval. Details are below:',
    '',
    'Case details:',
    `- Customer name: ${customerName}`,
    `- Days since purchase: ${fmtDays(facts.daysSincePurchase)}`,
    `- Bill shown: ${fmtBool(facts.hasBill)}`,
    `- Item opened: ${fmtBool(facts.isOpened)}`,
    `- Refund amount: ${fmtAmount(facts.amount)}`,
    `- Decision: ${decision.decision}`,
    `- Reason: ${decision.reason}`,
    `- Refund method: ${decision.refundMethod ?? REFUND_METHOD_NOTE}`,
    '',
    `SOP reference: refunds above Rs ${MANAGER_APPROVAL_LIMIT} need manager approval (refund window ${REFUND_WINDOW_DAYS} days).`,
    '',
    'Please review and advise on the next step.',
    '',
    'Regards,',
    'Chai Corner Cafe Refund Assistant',
  ].join('\n');

  return sendMail(config, { to: config.manager, subject, text });
}
