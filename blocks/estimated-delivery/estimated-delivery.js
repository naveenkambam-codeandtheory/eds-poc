const API_PATH = '/api/frescopa/estimated-delivery';
const LOCAL_EDGE_FUNCTION_ORIGIN = 'http://127.0.0.1:7676';
const GENERIC_ERROR = 'Unable to check estimated delivery right now.';

const DEFAULTS = {
  title: 'When will it arrive?',
  cta: 'Check estimated delivery',
};

let defaultApiUrl;

/**
 * Local dev (aem up) has no CDN routing, so call the edge function dev server directly.
 * Deployed, the relative path is routed to the edge function by the CDN (cdn.yaml).
 * @returns {string} default endpoint URL
 */
function getDefaultApiUrl() {
  if (!defaultApiUrl) {
    const { hostname } = window.location;
    const isLocalDev = hostname === 'localhost' || hostname === '127.0.0.1';
    defaultApiUrl = isLocalDev ? `${LOCAL_EDGE_FUNCTION_ORIGIN}${API_PATH}` : API_PATH;
  }
  return defaultApiUrl;
}

const PRODUCTS = [
  { value: 'house-blend-medium-roast', label: 'House Blend - Medium Roast' },
  { value: 'dark-roast-whole-bean', label: 'Dark Roast - Whole Bean' },
];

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
  Object.entries(props).forEach(([k, v]) => {
    if (k === 'className') node.className = v;
    else node.setAttribute(k, v);
  });
  node.append(...children);
  return node;
}

/**
 * Calls the edge function.
 * @param {string} endpoint endpoint URL
 * @param {string} sku product sku
 * @param {string} postcode delivery postcode
 * @param {AbortSignal} signal abort signal
 * @returns {Promise<object>} parsed response body
 */
async function fetchEstimatedDelivery(endpoint, sku, postcode, signal) {
  const url = new URL(endpoint, window.location.href);
  url.search = new URLSearchParams({ sku, postcode }).toString();
  // no-store: the response is personalized, never reuse a cached copy in the browser
  const response = await fetch(url, { signal, cache: 'no-store' });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(body.message || body.error || GENERIC_ERROR);
    err.code = body.code;
    throw err;
  }
  return body;
}

/**
 * Separates "function unreachable" from deliberate API errors (e.g. UNKNOWN_SKU).
 * @param {Error} err error to describe
 * @returns {string} message for the user
 */
function formatError(err) {
  if (err.code) return err.message;
  const { hostname } = window.location;
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return 'Could not reach the edge function. Is "aio aem edge-functions serve" running on http://127.0.0.1:7676?';
  }
  return 'Could not check delivery right now. Please try again.';
}

function renderResult(result, data) {
  const status = data.inventoryStatus || '';
  result.replaceChildren(
    el('h4', { className: 'estimated-delivery-product' }, data.productName || data.sku),
    el('p', { className: `estimated-delivery-status ${status}` }, status.replace(/-/g, ' ')),
    el('p', { className: 'estimated-delivery-eta' }, `Estimated delivery: ${data.deliveryEta}`),
    el('p', {}, data.cutoffMessage || ''),
  );
}

export default function decorate(block) {
  const { title, cta, endpoint } = readContent(block);

  const select = el('select', { name: 'sku', id: 'estimated-delivery-sku' });
  PRODUCTS.forEach((p) => select.append(el('option', { value: p.value }, p.label)));

  const postcode = el('input', {
    name: 'postcode', id: 'estimated-delivery-postcode', type: 'text', required: '', autocomplete: 'postal-code',
  });
  const button = el('button', { type: 'submit' }, cta);
  const result = el(
    'div',
    { className: 'estimated-delivery-result', 'aria-live': 'polite' },
    el('p', { className: 'estimated-delivery-placeholder' }, 'Select a product, enter your postcode, and click the button.'),
  );

  const form = el(
    'form',
    { className: 'estimated-delivery-form' },
    el('label', { for: 'estimated-delivery-sku' }, 'Product'),
    select,
    el('label', { for: 'estimated-delivery-postcode' }, 'Postcode'),
    postcode,
    button,
  );

  const showError = (message) => {
    result.replaceChildren(el('p', { className: 'estimated-delivery-error', role: 'alert' }, message));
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

    // cancel any in-flight request so a slow older response can't overwrite a newer one
    activeRequest?.abort();
    const controller = new AbortController();
    activeRequest = controller;

    button.disabled = true;
    result.classList.add('loading');
    result.replaceChildren(el('p', {}, 'Checking…'));
    try {
      const data = await fetchEstimatedDelivery(endpoint, select.value, code, controller.signal);
      renderResult(result, data);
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

  block.replaceChildren(el('div', { className: 'estimated-delivery-inner' }, el('h3', {}, title), form, result));
}
