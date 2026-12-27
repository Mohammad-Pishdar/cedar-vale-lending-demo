'use strict';
const check = document.getElementById('check');
const result = document.getElementById('result');
check.onclick = async () => {
  check.disabled = true;
  result.textContent = 'Checking sample…';
  try {
    const res = await fetch('./api/v1/verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/soap+xml' },
      cache: 'no-store',
      redirect: 'error',
      mode: 'same-origin',
      referrerPolicy: 'same-origin',
      credentials: 'omit',
      body: '<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body><CheckIncome xmlns="urn:cedar:training"><Profile>salaried</Profile></CheckIncome></s:Body></s:Envelope>',
    });
    if (!res.ok || !res.headers.get('content-type')?.startsWith('application/soap+xml'))
      throw Error();
    const xml = new DOMParser().parseFromString(await res.text(), 'application/xml');
    if (xml.getElementsByTagNameNS('urn:cedar:training', 'Status')[0]?.textContent !== 'Verified')
      throw Error();
    result.textContent = 'Sample income verified';
  } catch {
    result.textContent = 'Income verification is unavailable.';
  } finally {
    check.disabled = false;
  }
};
