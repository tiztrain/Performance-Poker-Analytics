// ---------- AI chat backend: pure logic ----------
// Everything that decides who may chat, what it costs and what is sent to the model lives here,
// with no AWS or network code, so it can be tested with stand-ins. handler.js wires in the real
// services (DynamoDB, SSM Parameter Store, SNS, and the Claude API).
//
// Flow for one message:
//   1. API Gateway has already checked the login token's signature (JWT authorizer, using
//      Cognito's public keys). We only read its claims.
//   2. Validate the request body.
//   3. Refuse if this month's spend has reached the budget.
//   4. Count the message against the user's daily allowance (free or full tier).
//   5. Ask the model.
//   6. Add the cost to the month's spend; email the owner the first time 50%, 80% and 100% of
//      the budget are passed.

// Dollars per million tokens. Cache writes cost 1.25× input; cache reads are listed separately.
// Unknown models are priced as Opus, the most expensive here, so spend is never under-counted.
export const PRICES = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

export const THRESHOLDS = [50, 80, 100];

export const SYSTEM_PROMPT = [
  'You are a poker coach helping a tournament player review their own hands after the session is over.',
  'The hand below comes from the player’s hand-history review app. Opponents are anonymised as Villain 1, 2 and so on.',
  'Amounts, pot odds, required equity and bet sizes in it were calculated by the app; rely on them rather than recalculating.',
  'Give direct judgements with your reasoning: what the opponent’s range likely was at each decision, whether the',
  'player’s action was good, and what to consider next time. Judge decisions, not results.',
  'Keep answers focused and readable on a phone: short paragraphs, no more than about 300 words unless asked for more.',
  'Only help with reviewing past hands. If asked for help with a hand that is still being played, decline.',
].join(' ');

// The "Analyse biggest areas for improvement" button: Claude reads the player's leak table, stats
// and a sample of hands, and suggests possible leaks, each written as a rule the app can check on
// every hand itself (the format is engine/leaks/rules.js in the site; the site checks every rule
// again before running it). The model's job is the ideas; the measuring is done by the app.
export const ANALYSE_SYSTEM_PROMPT = [
  'You are a poker coach looking for leaks in a tournament player’s game, after the session is over.',
  'You get the leaks the player’s review app already tracks, with their measured cost, the player’s stats, and a',
  'sample of hands (opponents anonymised as Villain 1, 2 and so on; amounts in big blinds).',
  'Suggest up to 6 new possible leaks the app does not already track, the ones most likely to cost the most bb.',
  'Write each one you can as a rule, so the app can find every hand where it happened and measure the cost against',
  'folding. Rule fields:',
  'street: preflop, flop, turn, river or postflop (any of the three).',
  'action: the action that may be the mistake: call, raise, bet (preflop only) or continue (call or raise).',
  'positions: Hero’s seats, from SB, BB, UTG, UTG+1, UTG+2, MP, MP+1, HJ, CO, BTN.',
  'raisesBefore {min,max}: preflop only, raises before this action of Hero’s, Hero’s own raises included (0 =',
  'unopened, 1 = facing an open, 2 = facing a 3-bet, 3 = facing a 4-bet). Every preflop decision of Hero’s counts, so',
  '"opened, then called a 3-bet" is raisesBefore 2 with heroBetFirst true.',
  'facingBet: postflop only, and must be true: a postflop rule is only measurable when folding was an option.',
  'cards {pair, suited, minHigh, maxHigh, minLow, maxLow}: Hero’s hole cards, ranks 2 to 14 (ace 14).',
  'made: postflop only, Hero’s made hand, from noPair, topPair, otherPair, twoPairPlus.',
  'betShare {min,max}: the bet faced as a share of the pot before it (0.5 = half pot).',
  'toCallBB {min,max}: chips to call in big blinds. stackBB {min,max}: Hero’s starting stack in big blinds.',
  'players: headsUp or multiway. heroRaisedPreflop: postflop only, Hero made the last preflop raise.',
  'heroBetFirst: Hero bet or raised earlier on the same street, so the bet faced raises Hero (preflop: Hero opened',
  'or 3-bet before).',
  'heroBetShare {min,max}: postflop only, the size of that bet of Hero’s as a share of the pot (implies heroBetFirst).',
  'Leave out any field you don’t need. Keep rules broad enough to match at least 20 hands in a few thousand.',
  'The rule must describe exactly the situation in your title and explanation: the app shows the player both, and',
  'a rule that leaves out a condition you describe measures a different, broader spot. If a condition you need',
  'isn’t one of the fields, give the suggestion as an idea to study instead.',
  'The sample is weighted to the player’s biggest losses, so a few big losing hands in one spot do not make it a leak:',
  'big pots lose big even when the play is right. Suggest spots you expect to lose on average over many hands,',
  'and say so in the explanation when the sample alone can’t tell.',
  'When an idea can’t be written with these fields (for example a betting frequency, sizing or a read on a',
  'player), give it as an idea to study with no rule. Titles under 80 characters, advice under 300, why under 500.',
  'The app measures every rule on all the player’s hands, so suggest what you think is likely, not only what is',
  'proven by the sample.',
].join(' ');

const RANGE_SCHEMA = {
  type: 'object',
  properties: { min: { type: 'number' }, max: { type: 'number' } },
  additionalProperties: false,
};

// The JSON shape Claude must answer in (structured outputs). Optional rule fields are left out
// of `required`; the site validates every rule again before using it.
export const ANALYSE_SCHEMA = {
  type: 'object',
  properties: {
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          why: { type: 'string' },
          advice: { type: 'string' },
          rule: {
            anyOf: [
              { type: 'null' },
              {
                type: 'object',
                properties: {
                  street: { type: 'string', enum: ['preflop', 'flop', 'turn', 'river', 'postflop'] },
                  action: { type: 'string', enum: ['call', 'raise', 'bet', 'continue'] },
                  positions: { type: 'array', items: { type: 'string' } },
                  raisesBefore: RANGE_SCHEMA,
                  facingBet: { type: 'boolean' },
                  cards: {
                    type: 'object',
                    properties: {
                      pair: { type: 'boolean' },
                      suited: { type: 'boolean' },
                      minHigh: { type: 'integer' },
                      maxHigh: { type: 'integer' },
                      minLow: { type: 'integer' },
                      maxLow: { type: 'integer' },
                    },
                    additionalProperties: false,
                  },
                  made: {
                    type: 'array',
                    items: { type: 'string', enum: ['noPair', 'topPair', 'otherPair', 'twoPairPlus'] },
                  },
                  betShare: RANGE_SCHEMA,
                  toCallBB: RANGE_SCHEMA,
                  stackBB: RANGE_SCHEMA,
                  players: { type: 'string', enum: ['headsUp', 'multiway'] },
                  heroRaisedPreflop: { type: 'boolean' },
                  heroBetFirst: { type: 'boolean' },
                  heroBetShare: RANGE_SCHEMA,
                },
                required: ['street', 'action'],
                additionalProperties: false,
              },
            ],
          },
        },
        required: ['title', 'why', 'advice', 'rule'],
        additionalProperties: false,
      },
    },
  },
  required: ['suggestions'],
  additionalProperties: false,
};

const MAX_ANALYSE_CONTEXT = 120000;

export function validateAnalyseBody(body) {
  if (!body || typeof body !== 'object') return 'Body must be JSON.';
  if (typeof body.context !== 'string' || !body.context.trim()) return 'Missing stats and hands.';
  if (body.context.length > MAX_ANALYSE_CONTEXT) return `Too much to analyse (over ${MAX_ANALYSE_CONTEXT} characters).`;
  return null;
}

export function buildAnalyseRequest(model, body) {
  return {
    model,
    max_tokens: 6000,
    system: [{ type: 'text', text: ANALYSE_SYSTEM_PROMPT }],
    messages: [{ role: 'user', content: body.context }],
    output_config: { format: { type: 'json_schema', schema: ANALYSE_SCHEMA } },
  };
}

// Estimated cost in millionths of a dollar ("micro-dollars", whole numbers so totals add exactly).
export function costMicros(model, usage) {
  const p = PRICES[model] || PRICES['claude-opus-5-5'];
  const input = usage.input_tokens || 0;
  const cacheWrite = usage.cache_creation_input_tokens || 0;
  const cacheRead = usage.cache_read_input_tokens || 0;
  const output = usage.output_tokens || 0;
  // tokens × $/million = micro-dollars
  return Math.ceil(input * p.input + cacheWrite * p.input * 1.25 + cacheRead * p.cacheRead + output * p.output);
}

// Tier from the login token's groups claim: members of the "full" group get the higher limit.
export function tierFor(claims) {
  const raw = claims['cognito:groups'];
  const groups = Array.isArray(raw)
    ? raw
    : String(raw || '')
        .replace(/^\[|\]$/g, '')
        .split(/[\s,]+/);
  return groups.includes('full') ? 'full' : 'free';
}

const MAX_CONTEXT = 20000;
const MAX_MESSAGES = 40;
const MAX_MESSAGE = 4000;

// Returns an error message, or null when the body is fine.
export function validateBody(body) {
  if (!body || typeof body !== 'object') return 'Body must be JSON.';
  if (typeof body.context !== 'string' || !body.context.trim()) return 'Missing hand context.';
  if (body.context.length > MAX_CONTEXT) return `Hand context is too long (over ${MAX_CONTEXT} characters).`;
  const m = body.messages;
  if (!Array.isArray(m) || !m.length) return 'Missing messages.';
  if (m.length > MAX_MESSAGES) return `Conversation is too long (over ${MAX_MESSAGES} messages); start a new one.`;
  for (let i = 0; i < m.length; i++) {
    const msg = m[i];
    const want = i % 2 === 0 ? 'user' : 'assistant';
    if (!msg || msg.role !== want) return 'Messages must alternate, starting and ending with the user.';
    if (typeof msg.content !== 'string' || !msg.content.trim()) return 'Messages must have text.';
    if (msg.content.length > MAX_MESSAGE) return `A message is too long (over ${MAX_MESSAGE} characters).`;
  }
  if (m[m.length - 1].role !== 'user') return 'The last message must be from the user.';
  return null;
}

// The request sent to the model. The instructions and the hand go in the system prompt, marked
// for prompt caching: they stay identical for the whole conversation, so later messages read
// them from the cache at a fraction of the price.
export function buildModelRequest(model, body) {
  return {
    model,
    max_tokens: 2000,
    system: [
      { type: 'text', text: SYSTEM_PROMPT },
      { type: 'text', text: 'The hand:\n\n' + body.context, cache_control: { type: 'ephemeral' } },
    ],
    messages: body.messages.map(m => ({ role: m.role, content: m.content })),
  };
}

const json = (statusCode, payload) => ({
  statusCode,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(payload),
});

// deps: { config, store, ask, notify, now }
//   config: { model, budgetMicros, limits: { free, full }, analyseLimits: { free, full } }
// A body with mode: 'analyse' is the "Analyse biggest areas for improvement" button: same login,
// budget and spend tracking, its own daily limit, and a JSON answer ({ suggestions }).
//   store:  getSpend(month) -> { micros, notified[] }
//           takeDailySlot(userId, day, limit) -> { ok, count }
//           addSpend(month, micros) -> new total micros
//           markNotified(month, threshold) -> true the first time only
//   ask(request) -> { text, usage, model, refused, stopReason }
//   notify(subject, message)
export async function handleChat(event, deps) {
  const { config, store, ask, notify, now } = deps;
  const claims =
    event.requestContext && event.requestContext.authorizer && event.requestContext.authorizer.jwt
      ? event.requestContext.authorizer.jwt.claims
      : null;
  if (!claims || !claims.sub) return json(401, { error: 'Sign in to use the chat.' });

  let body;
  try {
    body = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString() : event.body || '');
  } catch {
    return json(400, { error: 'Body must be JSON.' });
  }
  const analyse = body && body.mode === 'analyse';
  const invalid = analyse ? validateAnalyseBody(body) : validateBody(body);
  if (invalid) return json(400, { error: invalid });

  const date = new Date(now());
  const month = date.toISOString().slice(0, 7);
  const day = date.toISOString().slice(0, 10);

  const spend = await store.getSpend(month);
  if (spend.micros >= config.budgetMicros) {
    return json(503, { error: 'The chat has reached this month’s spending limit. It resets next month.' });
  }

  const tier = tierFor(claims);
  // An analysis is a bigger request than a chat message, so it has its own, smaller daily limit.
  const limits = analyse ? config.analyseLimits || { free: 1, full: 3 } : config.limits;
  const limit = limits[tier];
  const slot = await store.takeDailySlot((analyse ? 'analyse#' : '') + claims.sub, day, limit);
  if (!slot.ok && analyse) {
    return json(429, {
      error:
        `You’ve used today’s ${limit} analys${limit === 1 ? 'is' : 'es'}` +
        (tier === 'free' ? ' on a free account' : '') +
        '. It resets at midnight UTC.',
    });
  }
  if (!slot.ok) {
    return json(429, {
      error:
        `You’ve used today’s ${limit} message${limit === 1 ? '' : 's'}` +
        (tier === 'free' ? ' on a free account' : '') +
        '. It resets at midnight UTC.',
    });
  }

  let answer;
  try {
    answer = await ask(analyse ? buildAnalyseRequest(config.model, body) : buildModelRequest(config.model, body));
  } catch (e) {
    return json(502, { error: 'The AI service didn’t answer. Try again in a moment.', detail: String(e.message || e) });
  }

  const cost = costMicros(answer.model || config.model, answer.usage || {});
  const total = await store.addSpend(month, cost);
  const pct = (100 * total) / config.budgetMicros;
  for (const t of THRESHOLDS) {
    if (pct >= t && (await store.markNotified(month, t))) {
      await notify(
        `Poker chat: ${t}% of the monthly budget used`,
        `The AI chat has used $${(total / 1e6).toFixed(2)} of its $${(config.budgetMicros / 1e6).toFixed(2)} budget ` +
          `for ${month} (${Math.round(pct)}%).` +
          (t >= 100 ? ' New messages are refused until next month.' : ''),
      );
    }
  }

  if (analyse) {
    if (answer.refused || answer.stopReason === 'schema_enforcement_failed' || answer.stopReason === 'max_tokens') {
      return json(502, { error: 'The analysis didn’t come back complete. Try again later.' });
    }
    let parsed;
    try {
      parsed = JSON.parse(answer.text);
    } catch {
      return json(502, { error: 'The analysis came back in the wrong shape. Try again later.' });
    }
    return json(200, {
      suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [],
      model: answer.model || config.model,
      tier,
      remainingToday: Math.max(0, limit - slot.count),
    });
  }

  return json(200, {
    reply: answer.refused
      ? 'The model declined to answer this one. Try rephrasing, or ask about a specific decision in the hand.'
      : answer.text,
    model: answer.model || config.model,
    tier,
    remainingToday: Math.max(0, limit - slot.count),
  });
}
