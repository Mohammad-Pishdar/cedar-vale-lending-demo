'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const nav = [...document.querySelectorAll('.services button')];
  function show(button) {
    for (const tab of nav) {
      const section = $(tab.getAttribute('aria-controls'));
      section.hidden = tab !== button;
      if (section.hidden) tab.removeAttribute('aria-current');
      else tab.setAttribute('aria-current', 'page');
    }
    const selected = button.getAttribute('aria-controls');
    $('restart').classList.toggle('inactive', selected !== 'application');
    if (selected === 'products') void load();
    // Appending an empty iframe creates an untitled about:blank accessibility tree.
    if (selected === 'tools' && !$('incomeFrame')) {
      const frame = document.createElement('iframe');
      frame.id = 'incomeFrame';
      frame.title = 'Income verification';
      frame.src = './income-check';
      $('incomePanel').append(frame);
    }
    $(selected).querySelector('h1').focus({ preventScroll: true });
  }
  for (const tab of nav) tab.addEventListener('click', () => show(tab));
  document.querySelector('.skip').onclick = () => show(nav[0]);
  let products = [];
  function filter() {
    const query = $('search').value.trim().toLowerCase();
    const matches = products.filter(p => p.name.toLowerCase().includes(query));
    const rows = document.createDocumentFragment();
    for (const product of matches) {
      const group = document.createElement('article');
      const title = document.createElement('h3');
      title.textContent = product.name;
      const select = document.createElement('button');
      select.className = 'secondary';
      select.type = 'button';
      select.textContent = 'Choose';
      select.addEventListener('click', () => {
        $('selection').textContent = product.name + ' selected for your next application.';
        $('purpose').dataset.product = product.code;
        $('purpose').value = product.code;
        $('purpose').dispatchEvent(new Event('change', { bubbles: true }));
      });
      const ns = 'http://www.w3.org/2000/svg';
      const icon = document.createElementNS(ns, 'svg');
      icon.setAttribute('aria-hidden', 'true');
      icon.setAttribute('viewBox', '0 0 24 24');
      icon.classList.add('icon');
      const glyph = document.createElementNS(ns, 'use');
      glyph.setAttribute('href', '#i-' + product.code);
      icon.append(glyph);
      group.append(icon, title, select);
      rows.append(group);
    }
    $('catalogue').replaceChildren(rows);
    $('count').textContent =
      matches.length === 0
        ? 'No matching products'
        : matches.length + (matches.length === 1 ? ' product found' : ' products found');
  }
  async function load() {
    $('count').textContent = 'Loading products…';
    $('catalogue').replaceChildren();
    $('selection').textContent = '';
    $('search').disabled = true;
    try {
      const res = await fetch('./api/v1/products', {
        redirect: 'error',
        mode: 'same-origin',
        credentials: 'omit',
        cache: 'no-store',
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      if (
        !Array.isArray(data.products) ||
        data.products.length !== 4 ||
        data.products.some(
          p =>
            typeof p.name !== 'string' ||
            !['vehicle', 'study', 'travel', 'renovation'].includes(p.code)
        )
      )
        throw Error();
      products = data.products;
      filter();
      $('search').disabled = false;
    } catch {
      $('count').textContent = 'Products are unavailable. Reopen Loan products to try again.';
    }
  }
  $('search').oninput = filter;
  for (const button of document.querySelectorAll('[data-evidence]')) {
    button.onclick = () => {
      $('fileTitle').textContent = button.closest('tr').querySelector('th').textContent + ' review';
      $('instruction').textContent = button.dataset.evidence;
      $('file').showModal();
    };
  }
  $('dismiss').onclick = () => $('file').close();
  class Calculator extends HTMLElement {
    constructor() {
      super();
      const root = this.attachShadow({ mode: 'open' });
      root.append($('calculator').content.cloneNode(true));
      const result = root.getElementById('estimateResult');
      root.getElementById('estimate').oninput = () => {
        result.textContent = '';
      };
      root.getElementById('estimate').onsubmit = e => {
        e.preventDefault();
        const amount = root.getElementById('principal').valueAsNumber;
        const term = Number(root.getElementById('term').value);
        const payment = (amount * 0.005) / (1 - Math.pow(1.005, -term));
        const value = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' }).format(
          payment
        );
        result.textContent = 'Estimated monthly payment ' + value;
      };
    }
  }
  customElements.define('cedar-calculator', Calculator);
})();
