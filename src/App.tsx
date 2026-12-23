import { Box, Text, useApp, useInput, useStdin } from 'ink';
import { useEffect, useRef, useState } from 'react';
import { askGeminiStream, type GeminiContent } from './gemini.js';
import { sendManagerEscalationEmail, sendRefundApprovedEmail } from './mail.js';
import {
  emptyCase,
  formatApprovePrompt,
  formatAskManagerPrompt,
  formatReject,
  isValidEmail,
  parseModelOutput,
  resolveOutcome,
  type CaseFacts,
  type RefundDecision,
} from './sop.js';

interface Message {
  id: number;
  role: 'bot' | 'user' | 'error';
  text: string;
}

type Phase = 'language' | 'chat' | 'awaiting_email' | 'awaiting_name' | 'done';

const MAX_HISTORY_MESSAGES = 10; // 5 user + 5 model turns.
const MAX_VISIBLE_MESSAGES = 14;
const CONTINUE_PROMPT = 'Would you like to check another refund?\na) Yes\nb) No (exit)';

const LANGUAGE_PROMPT = [
  'Please select your language / भाषा चुनें:',
  'a) English',
  'b) Hindi',
  'c) Hinglish',
  '',
  'Reply with a, b, c, or type your preferred language.',
].join('\n');

function detectLanguage(input: string): string {
  const value = input.trim().toLowerCase();
  if (!value) return 'English';
  if (value === 'a' || value === 'english' || value === 'eng' || value === 'en') return 'English';
  if (value === 'b' || value === 'hindi' || value === 'hin' || value === 'hi' || value === 'हिंदी') return 'Hindi';
  if (value === 'c' || value === 'hinglish' || value === 'hindi-english' || value === 'mix') return 'Hinglish';
  return input.trim();
}

function languageConfirmation(language: string): string {
  if (language === 'Hindi') {
    return [
      '- Language selected: Hindi.',
      '- मैं Chai Corner Cafe की refund policy से जुड़े सवालों में मदद कर सकता/सकती हूँ।',
      '- कृपया अपना refund सवाल बताएं। आप विकल्प चुन सकते हैं:',
      '  a) Refund eligibility check',
      '  b) Refund rules / policy question',
      '  c) Manager approval question',
      '  d) Other refund question (type your own)',
    ].join('\n');
  }
  if (language === 'Hinglish') {
    return [
      '- Language selected: Hinglish.',
      '- Main Chai Corner Cafe ke refund policy questions me help kar sakta/sakti hoon.',
      '- Please apna refund question batayein. Aap options choose kar sakte hain:',
      '  a) Refund eligibility check',
      '  b) Refund rules / policy question',
      '  c) Manager approval question',
      '  d) Other refund question (type your own)',
    ].join('\n');
  }
  return [
    '- Language selected: ' + language + '.',
    '- I can assist with Chai Corner Cafe refund policy questions.',
    '- Please share your refund question. You can choose an option:',
    '  a) Refund eligibility check',
    '  b) Refund rules / policy question',
    '  c) Manager approval question',
    '  d) Other refund question (type your own)',
  ].join('\n');
}

export default function App() {
  const { exit } = useApp();
  const { isRawModeSupported } = useStdin();
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<Phase>('language');
  const [language, setLanguage] = useState<string | null>(null);
  const [pendingCase, setPendingCase] = useState<CaseFacts>(emptyCase());
  const [pendingDecision, setPendingDecision] = useState<RefundDecision | null>(null);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 0,
      role: 'bot',
      text: LANGUAGE_PROMPT,
    },
  ]);
  const nextId = useRef(1);
  const history = useRef<GeminiContent[]>([]);
  const emailSendAttempts = useRef(0);

  useEffect(() => {
    if (!isRawModeSupported) exit();
  }, [isRawModeSupported, exit]);

  function pushMessage(role: Message['role'], text: string): void {
    setMessages((current) => [...current, { id: nextId.current++, role, text }]);
  }

  function finishChat(): void {
    setPhase('done');
    pushMessage('bot', CONTINUE_PROMPT);
  }

  function resetForNewCase(): void {
    history.current = [];
    emailSendAttempts.current = 0;
    setPendingCase(emptyCase());
    setPendingDecision(null);
    setPhase('chat');
    pushMessage('bot', languageConfirmation(language ?? 'English'));
  }

  async function handleApprovedEmail(emailInput: string): Promise<void> {
    const email = emailInput.trim();
    if (!isValidEmail(email)) {
      pushMessage('error', 'Please enter a valid email address (example: name@example.com).');
      return;
    }
    if (!pendingDecision) {
      pushMessage('error', 'No approved refund decision was found. Please start over.');
      setPhase('done');
      return;
    }

    emailSendAttempts.current += 1;
    const attempt = emailSendAttempts.current;

    setBusy(true);
    pushMessage('bot', `Sending approval confirmation to ${email}...`);
    try {
      const result = await sendRefundApprovedEmail(email, pendingCase, pendingDecision);
      if (result.ok) {
        pushMessage('bot', `Refund Approved confirmation email sent to ${email}.`);
        finishChat();
        return;
      }

      pushMessage(
        'error',
        `Refund Approved, but the email could not be sent. ${result.error ?? 'Unknown error.'}`,
      );
      if (attempt < 2) {
        pushMessage('bot', 'Please enter a corrected email address to try again (one retry only).');
        return;
      }

      pushMessage('bot', `Decision: Refund Approved.\nReason: ${pendingDecision.reason}`);
      finishChat();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      pushMessage('error', `Refund Approved, but the email could not be sent. ${detail}`);
      if (attempt < 2) {
        pushMessage('bot', 'Please enter a corrected email address to try again (one retry only).');
        return;
      }
      pushMessage('bot', `Decision: Refund Approved.\nReason: ${pendingDecision.reason}`);
      finishChat();
    } finally {
      setBusy(false);
    }
  }

  async function handleManagerName(nameInput: string): Promise<void> {
    const name = nameInput.trim();
    if (!name) {
      pushMessage('error', 'Please enter the customer name so I can notify the manager.');
      return;
    }
    if (!pendingDecision) {
      pushMessage('error', 'No manager-approval case was found. Please start over.');
      setPhase('done');
      return;
    }

    const caseWithName: CaseFacts = { ...pendingCase, name };
    setPendingCase(caseWithName);

    setBusy(true);
    pushMessage('bot', `Sending manager approval request for ${name}...`);
    try {
      const result = await sendManagerEscalationEmail(name, caseWithName, pendingDecision);
      if (result.ok) {
        pushMessage(
          'bot',
          [
            `Email sent to manager for approval.`,
            `Subject: Refund Query : ${name}`,
            `Decision: Ask manager (pending manager approval).`,
            `Reason: ${pendingDecision.reason}`,
          ].join('\n'),
        );
      } else {
        pushMessage(
          'error',
          `Could not send the manager email. ${result.error ?? 'Unknown error.'}`,
        );
        pushMessage(
          'bot',
          [
            `Decision: Ask manager (pending manager approval).`,
            `Reason: ${pendingDecision.reason}`,
            'Please contact the manager manually.',
          ].join('\n'),
        );
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      pushMessage('error', `Could not send the manager email. ${detail}`);
      pushMessage(
        'bot',
        [
          `Decision: Ask manager (pending manager approval).`,
          `Reason: ${pendingDecision.reason}`,
          'Please contact the manager manually.',
        ].join('\n'),
      );
    } finally {
      setBusy(false);
      setPhase('done');
      finishChat();
    }
  }

  async function handleChatTurn(question: string): Promise<void> {
    history.current.push({ role: 'user', parts: [{ text: question }] });
    setBusy(true);
    const botId = nextId.current++;
    setMessages((current) => [...current, { id: botId, role: 'bot', text: '' }]);

    try {
      let raw = '';
      await askGeminiStream(history.current, language ?? 'English', (chunk) => {
        raw += chunk;
        const partial = raw;
        setMessages((current) =>
          current.map((m) => (m.id === botId ? { ...m, text: partial } : m)),
        );
      });

      const modelOutput = parseModelOutput(raw);
      const outcome = resolveOutcome(modelOutput);

      // Keep the latest known case facts (merge with what we already have).
      setPendingCase((prev) => ({
        name: outcome.case.name ?? prev.name,
        daysSincePurchase: outcome.case.daysSincePurchase ?? prev.daysSincePurchase,
        hasBill: outcome.case.hasBill ?? prev.hasBill,
        isOpened: outcome.case.isOpened ?? prev.isOpened,
        amount: outcome.case.amount ?? prev.amount,
      }));

      if (outcome.kind === 'collect') {
        const shown = outcome.reply;
        setMessages((current) =>
          current.map((m) => (m.id === botId ? { ...m, text: shown } : m)),
        );
        history.current.push({ role: 'model', parts: [{ text: shown }] });
        if (history.current.length > MAX_HISTORY_MESSAGES) {
          history.current = history.current.slice(-MAX_HISTORY_MESSAGES);
        }
        return;
      }

      // Final decision (determined by our SOP code).
      const decision = outcome.decision!;
      setPendingDecision(decision);
      history.current.push({ role: 'model', parts: [{ text: outcome.reply }] });
      if (history.current.length > MAX_HISTORY_MESSAGES) {
        history.current = history.current.slice(-MAX_HISTORY_MESSAGES);
      }

      if (outcome.kind === 'reject') {
        const shown = formatReject(decision);
        setMessages((current) =>
          current.map((m) => (m.id === botId ? { ...m, text: shown } : m)),
        );
        setPhase('done');
        finishChat();
        return;
      }

      if (outcome.kind === 'approve') {
        const shown = formatApprovePrompt(decision);
        setMessages((current) =>
          current.map((m) => (m.id === botId ? { ...m, text: shown } : m)),
        );
        emailSendAttempts.current = 0;
        setPhase('awaiting_email');
        return;
      }

      // ask_manager
      const shown = formatAskManagerPrompt(decision);
      setMessages((current) =>
        current.map((m) => (m.id === botId ? { ...m, text: shown } : m)),
      );
      setPhase('awaiting_name');
    } catch (error) {
      history.current.pop(); // Do not keep a failed turn in context.
      const detail = error instanceof Error ? error.message : String(error);
      setMessages((current) =>
        current
          .filter((m) => !(m.id === botId && m.text === ''))
          .concat({ id: nextId.current++, role: 'error', text: detail }),
      );
    } finally {
      setBusy(false);
    }
  }

  async function submit(text: string): Promise<void> {
    pushMessage('user', text);

    if (phase === 'language') {
      const selected = detectLanguage(text);
      setLanguage(selected);
      pushMessage('bot', languageConfirmation(selected));
      setPhase('chat');
      return;
    }

    if (phase === 'awaiting_email') {
      await handleApprovedEmail(text);
      return;
    }

    if (phase === 'awaiting_name') {
      await handleManagerName(text);
      return;
    }

    if (phase === 'done') {
      const answer = text.trim().toLowerCase();
      if (['a', 'yes', 'y', 'continue', 'another', 'new', 'sure', 'ok'].includes(answer)) {
        resetForNewCase();
        return;
      }
      if (['b', 'no', 'n', 'exit', 'quit', 'close'].includes(answer)) {
        pushMessage('bot', 'Goodbye.');
        exit();
        return;
      }
      pushMessage('bot', 'Please choose an option:\na) Yes, check another refund\nb) No, exit');
      return;
    }

    await handleChatTurn(text);
  }

  useInput(
    (value, key) => {
      if (key.ctrl && value.toLowerCase() === 'c') {
        exit();
        return;
      }
      if (busy) return;

      if (key.return) {
        const question = input.trim();
        setInput('');
        if (!question) return;
        if (question.toLowerCase() === 'exit' || question.toLowerCase() === 'quit') {
          exit();
          return;
        }
        void submit(question);
        return;
      }
      if (key.backspace || key.delete) {
        setInput((current) => current.slice(0, -1));
        return;
      }
      if (key.ctrl || key.meta || key.tab || key.escape) return;
      if (value.length > 0) setInput((current) => current + value);
    },
    { isActive: isRawModeSupported },
  );

  const visible = messages.slice(-MAX_VISIBLE_MESSAGES);

  return (
    <Box flexDirection="column" paddingX={1} paddingY={1}>
      <Box marginBottom={1}>
        <Text bold color="cyan">
          Chai Corner Cafe - Refund SOP Chatbot
        </Text>
      </Box>

      <Box flexDirection="column">
        {visible.map((message) => (
          <Box key={message.id} flexDirection="column" marginBottom={1}>
            <Text
              bold
              color={message.role === 'user' ? 'yellow' : message.role === 'error' ? 'red' : 'green'}
            >
              {message.role === 'user' ? 'You' : 'Bot'}
            </Text>
            <Text>{message.text}</Text>
          </Box>
        ))}
      </Box>

      {busy && (
        <Box marginBottom={1}>
          <Text color="gray">Bot: working...</Text>
        </Box>
      )}

      <Box>
        <Text color="cyan">{'> '}</Text>
        <Text>{input}</Text>
        <Text color="gray">{'|'}</Text>
      </Box>

      <Box marginTop={1}>
        <Text dimColor>Enter: send | Ctrl+C: exit | SOP answers only</Text>
      </Box>

      {!isRawModeSupported && (
        <Box marginTop={1}>
          <Text color="yellow">Run npm start in an interactive terminal.</Text>
        </Box>
      )}
    </Box>
  );
}
