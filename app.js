'use strict';
(() => {
  const request = createLendingLab();
  let quoteRevision;
  const $ = id => document.getElementById(id);
  const set = (id, value) => {
    $(id).textContent = value;
  };
  const screens = ['person', 'finances', 'offer', 'outcome'];
  const numeric = ['amount', 'income', 'living', 'commitments'];
  const formatter = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });
  const aud = cents => formatter.format(cents / 100);
  const whole = new Intl.NumberFormat('en-AU', {
    style: 'currency',
    currency: 'AUD',
    maximumFractionDigits: 0,
  });
  const date = value =>
    new Intl.DateTimeFormat('en-AU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(value + 'T00:00:00Z'));
  const terms = ['given', 'family', 'email', 'employment', 'purpose', 'months', ...numeric];
  let quote = null,
    requestId = '',
    busy = false;
  const errors = {
    given: 'Enter a fictional first name using at least two letters.',
    family: 'Enter a fictional last name using at least two letters.',
    email: 'Use a fictional address ending in @example.test.',
    employment: 'Select an employment type.',
    amount: 'Enter $2,000 to $50,000 in steps of $100.',
    months: 'Select a loan term.',
    purpose: 'Select a loan purpose.',
    income: 'Enter monthly income from $1 to $50,000.',
    living: 'Enter living costs from $0 to $50,000.',
    commitments: 'Enter existing repayments from $0 to $50,000.',
    disclosure: 'Confirm that these are fictional details to continue.',
  };
  function clearError() {
    $('error').hidden = true;
    $('error').textContent = '';
    for (const field of document.querySelectorAll('[aria-invalid]')) {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-errormessage');
    }
  }
  function problem(message, field) {
    set('error', message);
    $('error').hidden = false;
    if (field) {
      $(field).setAttribute('aria-invalid', 'true');
      $(field).setAttribute('aria-errormessage', 'error');
      $(field).focus({ preventScroll: true });
    }
    $('error').scrollIntoView({ block: 'center' });
  }
  function move(index) {
    clearError();
    $('confirmReset').hidden = true;
    $('confirmWithdraw').hidden = true;
    screens.forEach((id, i) => {
      $(id).hidden = i !== index;
      const indicator = $('progress').children[i];
      if (i === index) indicator.setAttribute('aria-current', 'step');
      else indicator.removeAttribute('aria-current');
      indicator.classList.toggle('done', i < index);
      indicator.firstElementChild.textContent = i < index ? '✓' : String(i + 1);
    });
    const heading = $(screens[index]).querySelector('h2');
    heading.focus({ preventScroll: true });
    if ($('progress').getBoundingClientRect().top < 0)
      $('progress').scrollIntoView({ block: 'start' });
  }
  function values() {
    const data = {};
    for (const id of terms) data[id] = $(id).value.trim();
    return data;
  }
  function identity() {
    const { given, family, email, employment } = values();
    for (const field of ['given', 'family']) {
      if (!/^[A-Za-z][A-Za-z '-]{0,38}[A-Za-z]$/.test($(field).value.trim()))
        return problem(errors[field], field);
    }
    if (!/^[a-z0-9][a-z0-9._+-]{0,40}@example\.test$/i.test(email))
      return problem(errors.email, 'email');
    if (!employment) return problem(errors.employment, 'employment');
    return { given, family, email };
  }
  function currentBudget() {
    const data = values();
    const valid = (field, low) =>
      /^\d{1,5}$/.test(data[field]) && Number(data[field]) >= low && Number(data[field]) <= 50000;
    if (!valid('amount', 2000) || Number(data.amount) % 100 !== 0)
      return problem(errors.amount, 'amount');
    if (!data.months) return problem(errors.months, 'months');
    if (!data.purpose) return problem(errors.purpose, 'purpose');
    for (const field of ['income', 'living', 'commitments']) {
      if (!valid(field, field === 'income' ? 1 : 0)) return problem(errors[field], field);
    }
    if (!$('disclosure').checked) return problem(errors.disclosure, 'disclosure');
    return {
      applicant: { given: data.given, family: data.family, email: data.email },
      amount: Number(data.amount),
      months: Number(data.months),
      purpose: data.purpose,
      employment: data.employment,
      income: Number(data.income),
      living: Number(data.living),
      commitments: Number(data.commitments),
      disclosure: true,
    };
  }
  function refreshProduct() {
    const amount = Number($('amount').value);
    set(
      'amountLabel',
      amount >= 2000 && amount <= 50000 && amount % 100 === 0
        ? whole.format(amount)
        : '$2,000 – $50,000'
    );
    set('termLabel', $('months').value ? $('months').value + ' months' : '1 to 5 years');
  }
  function enableAssessment() {
    $('apply').disabled = busy || !$('accept').checked || !$('consent').checked;
  }
  function lock(yes) {
    busy = yes;
    for (const field of document.querySelectorAll('button,input,select')) field.disabled = yes;
    enableAssessment();
  }
  async function action(method, path, payload, done) {
    if (busy) return;
    clearError();
    lock(true);
    let response;
    try {
      response = await request(method, path, payload);
    } catch {
      problem('The simulator did not respond. Check its state before repeating any action.');
      return;
    } finally {
      lock(false);
    }
    const { status, data } = response;
    if (status >= 400) {
      if (data.error === 'training_profile')
        return problem(
          'Choose a training budget from the list above. Use the sample values for living costs and repayments.',
          'income'
        );
      if (data.error === 'capacity')
        return problem(
          'This practice session has reached eight quotes. Wait for the 30-minute session to end before requesting another.'
        );
      if (status === 429)
        return problem('The practice service is busy. Wait a minute before trying again.');
      if (status === 404)
        return problem('This practice session has ended. Start again for a new quote.');
      if (data.field && Object.hasOwn(errors, data.field))
        return problem(errors[data.field], data.field);
      if (status === 410)
        return problem('The practice quote expired. Start again for a new quote.');
      if (status === 409)
        return problem('The quote has changed. Start again to get the current terms.');
      return problem('The simulator could not complete this request.');
    }
    done(data);
  }
  function renderQuote(data) {
    quote = data;
    quoteRevision = data.revision;
    requestId = 'request-' + quote.id + '-' + quote.revision;
    set(
      'recipient',
      'Prepared for ' +
        $('given').value.trim() +
        ' ' +
        $('family').value.trim() +
        ' · ' +
        quote.months +
        ' months'
    );
    set('quoteReference', quote.id);
    set('instalment', aud(quote.regular_cents));
    set(
      'scheduleSummary',
      quote.months -
        1 +
        ' instalments of ' +
        aud(quote.regular_cents) +
        ' and a final payment of ' +
        aud(quote.last_cents)
    );
    set('principal', whole.format(quote.amount));
    set('interest', aud(quote.interest_cents));
    set('fee', aud(quote.fee_cents));
    set('total', aud(quote.repayable_cents));
    set(
      'validity',
      'Issued ' +
        date(quote.issued) +
        ' · Expires ' +
        date(quote.expires) +
        ' · Revision ' +
        quote.revision
    );
    $('accept').checked = $('consent').checked = false;
    enableAssessment();
    collapseSchedule();
    refreshProduct();
    move(2);
  }
  function collapseSchedule() {
    $('rows').replaceChildren();
    $('scheduleWrap').hidden = true;
    $('schedule').setAttribute('aria-expanded', 'false');
    set('schedule', 'View repayment schedule');
  }
  function showSchedule(data) {
    const fragment = document.createDocumentFragment();
    for (const row of data.rows) {
      const tr = document.createElement('tr');
      for (const value of [
        row.sequence,
        row.payment_cents,
        row.principal_cents,
        row.interest_cents,
        row.balance_cents,
      ]) {
        const cell = document.createElement(tr.children.length ? 'td' : 'th');
        if (!tr.children.length) cell.scope = 'row';
        cell.textContent = tr.children.length ? aud(value) : String(value);
        tr.append(cell);
      }
      fragment.append(tr);
    }
    $('rows').replaceChildren(fragment);
    $('scheduleWrap').hidden = false;
    $('schedule').setAttribute('aria-expanded', 'true');
    set('schedule', 'Hide repayment schedule');
  }

  function showDecision(data) {
    quote = data;
    const outcomes = {
      conditional: [
        'Conditional pre-approval',
        'This sample application meets the training rules, subject to the checks below. This is not a final approval.',
      ],
      review: [
        'Manual review required',
        data.reason === 'income_check'
          ? 'The simulation requires a review of self-employed income.'
          : 'The simulation requires a review of the remaining monthly budget.',
      ],
      declined: [
        'Outside the sample budget',
        'The proposed repayment exceeds the available income in this fictional scenario.',
      ],
      withdrawn: ['Application withdrawn', 'This practice application is closed.'],
    };
    const [title, reason] = outcomes[quote.state];
    set('decision', title);
    set('reason', reason);
    set('applicationReference', quote.application);
    set('quoted', quote.id);
    set('requested', whole.format(quote.amount));
    set('monthly', aud(quote.regular_cents));
    $('conditions').replaceChildren();
    for (const condition of quote.conditions) {
      const li = document.createElement('li');
      li.textContent = condition;
      $('conditions').append(li);
    }
    $('requirements').hidden = quote.conditions.length === 0;
    $('withdraw').hidden = !['conditional', 'review'].includes(quote.state);
    move(3);
  }
  function download() {
    const copy = document.implementation.createHTMLDocument('Practice loan quote');
    const meta = copy.createElement('meta');
    meta.setAttribute('http-equiv', 'Content-Security-Policy');
    meta.content =
      "default-src 'none'; style-src 'sha256-j/RumhrwcNTy1wdbkphIYXcBe9xL36y9s7vet+bhWwc='; form-action 'none'; base-uri 'none'";
    const printStyle =
      '<style>body{max-width:44rem;margin:3rem auto;padding:1.5rem;font:1rem/1.6 system-ui,sans-serif;color:#153632}h1{color:#005448;border-bottom:3px solid #005448;padding-bottom:1rem}p{margin:.6rem 0}h2{margin-top:2rem}p:first-of-type{color:#814b06;font-weight:700}p:last-of-type{border-top:1px solid #ccc;margin-top:1.5rem;padding-top:1rem;color:#50645f}</style>';
    const charset = copy.createElement('meta');
    charset.setAttribute('charset', 'utf-8');
    copy.head.prepend(charset, meta);
    copy.documentElement.lang = 'en-AU';
    function line(tag, value) {
      const node = copy.createElement(tag);
      node.textContent = value;
      copy.body.append(node);
    }
    line('h1', 'Cedar Vale · Electronic quote');
    line('p', 'TRAINING SIMULATION ONLY. This is not an offer of credit.');
    line('p', 'Quote ' + quote.id + ' · ' + $('validity').textContent);
    line(
      'p',
      'Personal loan · ' +
        $('purpose').selectedOptions[0].textContent +
        ' · ' +
        quote.months +
        ' months · AUD'
    );
    line('h2', 'Repayments');
    line('p', $('scheduleSummary').textContent);
    for (const item of document.querySelectorAll('#offer dl > div'))
      line('p', item.firstElementChild.textContent + ' — ' + item.lastElementChild.textContent);
    line(
      'p',
      'The up-front fee is separate from the monthly payments. The dates use a fictional clock.'
    );
    line(
      'p',
      'No application has been sent to a lender. No names or contact details are included.'
    );
    const file = new Blob(
      [
        '<!doctype html>\n',
        copy.documentElement.outerHTML.replace('</head>', printStyle + '</head>'),
      ],
      {
        type: 'text/html;charset=utf-8',
      }
    );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = 'training-' + quote.id + '-v' + quoteRevision + '.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  $('sample').onclick = () => {
    const example = {
      given: 'Avery',
      family: 'Parker',
      email: 'avery.parker@example.test',
      employment: 'employee',
      amount: '12000',
      months: '24',
      purpose: $('purpose').dataset.product || 'renovation',
      income: '5600',
      living: '2450',
      commitments: '350',
    };
    for (const [key, value] of Object.entries(example)) $(key).value = value;
    $('disclosure').checked = false;
    refreshProduct();
    clearError();
    set('update', 'Sample details filled. Review the loan and budget before continuing.');
    $('given').focus();
  };
  $('identity').onsubmit = event => {
    event.preventDefault();
    clearError();
    if (identity()) move(1);
  };
  $('back').onclick = () => move(0);
  $('amount').oninput = $('months').onchange = refreshProduct;
  $('budget').onsubmit = event => {
    event.preventDefault();
    clearError();
    const details = currentBudget();
    if (!details) return;
    if (quote)
      action(
        'POST',
        '/training/quotes/' + quote.id + '/revise',
        { revision: quote.revision, details },
        renderQuote
      );
    else action('POST', '/training/quotes', details, renderQuote);
  };
  $('accept').onchange = $('consent').onchange = enableAssessment;
  $('edit').onclick = () => {
    $('disclosure').checked = false;
    move(1);
  };
  $('apply').onclick = () => {
    if (!$('accept').checked || !$('consent').checked) return;
    action(
      'POST',
      '/training/quotes/' + quote.id + '/apply',
      { revision: quote.revision, accept: true, consent: true, request_id: requestId },
      showDecision
    );
  };
  $('schedule').onclick = () => {
    if (!$('scheduleWrap').hidden) return collapseSchedule();
    action('GET', '/training/quotes/' + quote.id + '/schedule', undefined, showSchedule);
  };
  $('download').onclick = $('downloadCopy').onclick = download;
  $('withdraw').onclick = () => {
    $('confirmWithdraw').hidden = false;
    $('cancelWithdrawal').focus();
  };
  $('cancelWithdrawal').onclick = () => {
    $('confirmWithdraw').hidden = true;
    $('withdraw').focus();
  };
  $('confirmWithdrawal').onclick = () =>
    action(
      'POST',
      '/training/quotes/' + quote.id + '/withdraw',
      { confirm: true, revision: quote.revision },
      showDecision
    );
  $('restart').onclick = () => {
    $('confirmReset').hidden = false;
    $('cancelReset').focus();
  };
  $('cancelReset').onclick = () => {
    $('confirmReset').hidden = true;
    $('restart').focus();
  };
  $('clear').onclick = () => location.reload();
  window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload();
  });
  $('identity').reset();
  $('budget').reset();
  enableAssessment();
})();
