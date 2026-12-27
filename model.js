'use strict';
// Original, deterministic training rules. This module has no I/O or persistent storage.
function createLendingLab({ quotes = new Map(), decisions = new Map(), day: initialDay = 0 } = {}) {
  const base = '/training/quotes';
  let day = initialDay;
  const date = n => new Date(Date.UTC(2028, 4, 1 + n)).toISOString().slice(0, 10);
  const id = prefix =>
    prefix +
    '-' +
    Array.from(crypto.getRandomValues(new Uint8Array(6)), n => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  const result = (status, data) => ({ status, data: JSON.parse(JSON.stringify(data)) });
  const invalid = (field, rule, details = {}) =>
    result(422, { error: 'validation', field, rule, ...details });
  const fail = (status, error, details = {}) => result(status, { error, ...details });
  const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const keys = (obj, fields) =>
    object(obj) &&
    Object.keys(obj).length === fields.length &&
    fields.every(k => Object.hasOwn(obj, k));
  const integer = (n, low, high) => Number.isSafeInteger(n) && n >= low && n <= high;
  const validName = v => typeof v === 'string' && /^[A-Za-z][A-Za-z '-]{0,38}[A-Za-z]$/.test(v);

  function validate(details) {
    if (
      !keys(details, [
        'applicant',
        'purpose',
        'amount',
        'months',
        'employment',
        'income',
        'living',
        'commitments',
        'disclosure',
      ])
    )
      return invalid('request', 'shape');
    const {
      applicant,
      amount,
      months,
      purpose,
      employment,
      income,
      living,
      commitments,
      disclosure,
    } = details;
    if (!integer(amount, 2000, 50000))
      return invalid('amount', 'range', { minimum: 2000, maximum: 50000 });
    if (amount % 100) return invalid('amount', 'increment', { increment: 100 });
    if (![12, 24, 36, 48, 60].includes(months)) return invalid('months', 'term');
    if (!['renovation', 'vehicle', 'travel', 'study'].includes(purpose))
      return invalid('purpose', 'choice');
    if (!keys(applicant, ['given', 'family', 'email'])) return invalid('applicant', 'shape');
    if (!validName(applicant.given)) return invalid('given', 'name');
    if (!validName(applicant.family)) return invalid('family', 'name');
    if (
      typeof applicant.email !== 'string' ||
      !/^[a-z0-9][a-z0-9._+-]{0,40}@example\.test$/i.test(applicant.email)
    )
      return invalid('email', 'fictional_address');
    if (!['employee', 'independent'].includes(employment)) return invalid('employment', 'choice');
    if (!integer(income, 1, 50000)) return invalid('income', 'range');
    if (!integer(living, 0, 50000)) return invalid('living', 'range');
    if (!integer(commitments, 0, 50000)) return invalid('commitments', 'range');
    if (disclosure !== true) return invalid('disclosure', 'required');
    return null;
  }

  function calculate(amount, months) {
    // The fictional monthly rate is exactly 1/200. Work in whole cents.
    const principal = amount * 100;
    const power = 201n ** BigInt(months);
    const denominator = 200n * (power - 200n ** BigInt(months));
    const regular = Number((2n * BigInt(principal) * power + denominator) / (2n * denominator));
    let outstanding = principal;
    let interest = 0;
    const rows = [];
    for (let sequence = 1; sequence <= months; sequence++) {
      const charge = Math.floor((outstanding + 100) / 200);
      const payment = sequence === months ? outstanding + charge : regular;
      const capital = payment - charge;
      outstanding -= capital;
      interest += charge;
      rows.push({
        sequence,
        payment_cents: payment,
        principal_cents: capital,
        interest_cents: charge,
        balance_cents: outstanding,
      });
    }
    const fee = 9900;
    return {
      rows,
      terms: {
        currency: 'AUD',
        amount,
        months,
        rate_bps: 600,
        regular_cents: regular,
        last_cents: rows.at(-1).payment_cents,
        interest_cents: interest,
        fee_cents: fee,
        repayable_cents: principal + interest + fee,
      },
    };
  }

  function issue(details, previous) {
    const error = validate(details);
    if (error) return error;
    if (!previous && quotes.size >= 64) return fail(409, 'capacity');
    const { amount, months, purpose, employment, income, living, commitments } = details;
    const { rows, terms } = calculate(amount, months);
    const ref = previous ? previous.summary.id : id('Q');
    if (!previous && quotes.has(ref)) return fail(409, 'retry');
    const summary = {
      id: ref,
      revision: previous ? previous.summary.revision + 1 : 1,
      state: 'quoted',
      purpose,
      ...terms,
      issued: date(day),
      expires: date(day + 14),
      training: true,
    };
    // Store no names, contact details, or individual income and expense figures.
    const capacity = (income - living - commitments) * 100 - terms.regular_cents;
    quotes.set(ref, { summary, rows, capacity, independent: employment === 'independent' });
    return result(previous ? 200 : 201, summary);
  }

  function submit(entry, body) {
    const { summary: q, capacity, independent } = entry;
    if (!keys(body, ['revision', 'accept', 'consent', 'request_id']))
      return invalid('request', 'shape');
    if (body.accept !== true) return invalid('accept', 'required');
    if (body.consent !== true) return invalid('consent', 'required');
    const key = body.request_id;
    if (typeof key !== 'string' || !/^[A-Za-z0-9-]{4,48}$/.test(key))
      return invalid('request_id', 'format');
    if (q.state === 'withdrawn') return fail(409, 'withdrawn');
    const prior = decisions.get(key);
    if (prior) {
      if (prior.id === q.id && prior.revision === body.revision) return result(200, q);
      return fail(409, 'request_conflict');
    }
    if (q.state !== 'quoted') return fail(409, 'already_submitted');
    if (q.revision !== body.revision) return fail(409, 'stale', { current: q.revision });
    if (capacity < 0) {
      q.state = 'declined';
      q.reason = 'outside_budget';
      q.conditions = [];
    } else if (independent || capacity < 50000) {
      q.state = 'review';
      q.reason = independent ? 'income_check' : 'budget_check';
      q.conditions = [independent ? 'Confirm income history' : 'Review monthly budget'];
    } else {
      q.state = 'conditional';
      q.reason = 'sample_conditions';
      q.conditions = ['Verify identity', 'Confirm income', 'Complete final checks'];
    }
    q.application = id('A');
    q.revision++;
    decisions.set(key, { id: q.id, revision: body.revision });
    return result(201, q);
  }

  return function request(method, path, body) {
    if (method === 'POST' && path === '/training/clock') {
      if (!keys(body, ['days']) || !integer(body.days, 1, 30) || day + body.days > 365)
        return invalid('days', 'range');
      day += body.days;
      return result(200, { date: date(day) });
    }
    if (method === 'POST' && path === base) return issue(body, null);
    const match = path.match(
      /^\/training\/quotes\/(Q-[A-F0-9]{12})(?:\/(schedule|revise|apply|withdraw))?$/
    );
    if (!match || !quotes.has(match[1])) return fail(404, 'not_found');
    const [, ref, action] = match;
    const entry = quotes.get(ref);
    const q = entry.summary;
    if (q.state === 'quoted' && q.expires <= date(day)) q.state = 'expired';
    if (method === 'GET' && !action) return result(200, q);
    if (q.state === 'expired') return fail(410, 'expired');
    if (method === 'GET' && action === 'schedule')
      return result(200, { id: q.id, revision: q.revision, rows: entry.rows });
    if (method !== 'POST' || !['revise', 'apply', 'withdraw'].includes(action))
      return fail(405, 'method');
    if (!object(body) || !integer(body.revision, 1, 10000)) return invalid('revision', 'integer');
    if (action === 'apply') return submit(entry, body);
    if (q.revision !== body.revision) return fail(409, 'stale', { current: q.revision });
    if (action === 'revise') {
      if (q.state !== 'quoted') return fail(409, 'already_submitted');
      if (!keys(body, ['revision', 'details'])) return invalid('request', 'shape');
      if (q.revision >= 100) return fail(409, 'revision_limit');
      return issue(body.details, entry);
    }
    if (!keys(body, ['revision', 'confirm']) || body.confirm !== true)
      return invalid('confirm', 'required');
    if (!['conditional', 'review'].includes(q.state)) return fail(409, 'not_withdrawable');
    q.state = 'withdrawn';
    q.conditions = [];
    q.reason = 'applicant_request';
    q.revision++;
    return result(200, q);
  };
}

if (typeof module !== 'undefined' && module.exports) module.exports = createLendingLab;
