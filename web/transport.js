'use strict';
// No applicant identity, contact details or individual budget fields cross this boundary.
function createLendingLab() {
  function fixedProfile(d) {
    const standard = d.living === 2450 && d.commitments === 350;
    const profile =
      d.employment === 'independent'
        ? d.income === 5600
          ? 'self-employed'
          : null
        : new Map([
            [5600, 'salaried'],
            [3600, 'review'],
            [3000, 'limited'],
          ]).get(d.income);
    if (!standard || !profile) return null;
    return {
      profile,
      amount: d.amount,
      months: d.months,
      purpose: d.purpose,
      disclosure: d.disclosure,
    };
  }
  return async (method, path, body) => {
    if (!/^\/training\/quotes(?:\/Q-[0-9A-F]{12}\/(?:schedule|revise|apply|withdraw))?$/.test(path))
      throw Error('Unknown action');
    if (method === 'POST' && (path === '/training/quotes' || path.endsWith('/revise'))) {
      const details = fixedProfile(body.details || body);
      if (!details) return { status: 422, data: { error: 'training_profile' } };
      body = body.details ? { details, revision: body.revision } : details;
    }
    const res = await fetch(path.replace('/training/', '/api/v1/'), {
      method,
      mode: 'same-origin',
      referrerPolicy: 'same-origin',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.headers.get('content-type')?.startsWith('application/json'))
      throw Error('Unexpected response');
    return { status: res.status, data: await res.json() };
  };
}
