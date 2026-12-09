const API_PATH = '/api/live/estimated-delivery';
const LOCAL_EDGE_FUNCTION_ORIGIN = 'http://127.0.0.1:7676';
const GENERIC_ERROR = 'Unable to check delivery right now.';

const DEFAULTS = {
  title: 'Check delivery to your area',
  cta: 'Check delivery',
};

// DummyJSON product ids (the live endpoint takes the id as `sku`)
const PRODUCTS = [
  { value: '34', label: 'Nescafe Coffee' },
  { value: '35', label: 'Potatoes' },
  { value: '46', label: 'Plant Pot' },
  { value: '11', label: 'Annibale Colombo Bed' },
  { value: '80', label: 'Huawei Matebook X Pro' },
  { value: '100', label: 'Apple Airpods' },
];

// Zippopotam country codes
const COUNTRIES = [
  { value: 'us', label: 'United States' },
  { value: 'ca', label: 'Canada' },
  { value: 'gb', label: 'United Kingdom' },
  { value: 'de', label: 'Germany' },
];

const isLocalDev = () => ['localhost', '127.0.0.1'].includes(window.location.hostname);

/**
 * Local dev (aem up) has no CDN routing, so call the edge function dev server directly.
 * Deployed, the relative path is routed to the edge function by the CDN.
 * @returns {string} default endpoint URL
 */
const getDefaultApiUrl = () => (isLocalDev() ? `${LOCAL_EDGE_FUNCTION_ORIGIN}${API_PATH}` : API_PATH);

/**
 * Reads authored rows by position (DA table):
 *   row 1: heading, row 2: button label, row 3 (optional): endpoint URL.
 * @param {Element} block
 */
function readContent(block) {
  const [title, cta, endpoint] = [...block.children]
    .map((row) => row.firstElementChild?.textContent.trim());
  return {
    title: title || DEFAULTS.title,
    cta: cta || DEFAULTS.cta,
    endpoint: endpoint || getDefaultApiUrl(),
  };
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.entries(props).forEach(([k, v]) => node.setAttribute(k, v));
  node.append(...children);
  return node;
}

function field(id, label, control) {
  return el('div', { class: 'live-delivery-field' }, el('label', { for: id }, label), control);
}

function select(id, name, options) {
  const node = el('select', { id, name });
  options.forEach((o) => node.append(el('option', { value: o.value }, o.label)));
  return node;
}

async function fetchDelivery(endpoint, params, signal) {
  const url = new URL(endpoint, window.location.href);
  url.search = new URLSearchParams(params).toString();
  const response = await fetch(url, { signal });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(body.message || GENERIC_ERROR);
    err.code = body.code;
    throw err;
  }
  return body;
}

function formatError(err) {
  if (err.code) return err.message;
  return isLocalDev()
    ? 'Could not reach the edge function. Is "aio aem edge-functions serve" running on http://127.0.0.1:7676?'
    : 'Could not check delivery right now. Please try again.';
}

function renderResult(data) {
  const status = data.inventoryStatus || '';
  return [
    el('h4', { class: 'live-delivery-product' }, data.productName || data.sku),
    el('p', { class: `live-delivery-status ${status}` }, `${status.replace(/-/g, ' ')}${data.qtyLeft !== undefined ? ` (${data.qtyLeft} left)` : ''}`),
    el('p', { class: 'live-delivery-eta' }, `Estimated delivery to ${data.fulfillmentRegion}: ${data.deliveryEta}`),
    el('p', { class: 'live-delivery-note' }, data.cutoffMessage || ''),
  ];
}

export default function decorate(block) {
  const { title, cta, endpoint } = readContent(block);

  const product = select('live-delivery-product', 'sku', PRODUCTS);
  const country = select('live-delivery-country', 'country', COUNTRIES);
  const postcode = el('input', {
    id: 'live-delivery-postcode', name: 'postcode', type: 'text', required: '', autocomplete: 'postal-code', placeholder: 'e.g. 90210',
  });
  const button = el('button', { type: 'submit' }, cta);
  const result = el('div', { class: 'live-delivery-result', 'aria-live': 'polite' });

  const form = el(
    'form',
    { class: 'live-delivery-form', novalidate: '' },
    field('live-delivery-product', 'Product', product),
    field('live-delivery-country', 'Country', country),
    field('live-delivery-postcode', 'Postcode', postcode),
    button,
  );

  const showError = (message) => {
    result.replaceChildren(el('p', { class: 'live-delivery-error', role: 'alert' }, message));
  };

  let activeRequest;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = postcode.value.trim();
    if (!code) {
      showError('Postcode required.');
      postcode.focus();
      return;
    }

    activeRequest?.abort();
    const controller = new AbortController();
    activeRequest = controller;

    button.disabled = true;
    result.classList.add('loading');
    result.replaceChildren(el('p', {}, 'Checking…'));
    try {
      const data = await fetchDelivery(
        endpoint,
        { sku: product.value, country: country.value, postcode: code },
        controller.signal,
      );
      result.replaceChildren(...renderResult(data));
    } catch (err) {
      if (err.name === 'AbortError') return;
      showError(formatError(err));
    } finally {
      if (activeRequest === controller) {
        button.disabled = false;
        result.classList.remove('loading');
      }
    }
  });

  block.replaceChildren(el('div', { class: 'live-delivery-inner' }, el('h3', {}, title), form, result));
}
