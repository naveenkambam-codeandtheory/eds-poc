const DEFAULTS = {
  title: 'When will it arrive?',
  cta: 'Check estimated delivery',
  endpoint: '/api/frescopa/estimated-delivery',
};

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
    endpoint: endpoint || DEFAULTS.endpoint,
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

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = new URL(endpoint, window.location.href);
    url.searchParams.set('sku', select.value);
    url.searchParams.set('postcode', postcode.value.trim());

    button.disabled = true;
    result.classList.add('loading');
    result.replaceChildren(el('p', {}, 'Checking…'));
    try {
      const resp = await fetch(url);
      const data = await resp.json();
      if (!resp.ok) {
        result.replaceChildren(el('p', { className: 'estimated-delivery-error', role: 'alert' }, data.message || 'Something went wrong.'));
      } else {
        renderResult(result, data);
      }
    } catch (err) {
      result.replaceChildren(el('p', { className: 'estimated-delivery-error', role: 'alert' }, 'Could not check delivery right now. Please try again.'));
    } finally {
      button.disabled = false;
      result.classList.remove('loading');
    }
  });

  block.replaceChildren(el('div', { className: 'estimated-delivery-inner' }, el('h3', {}, title), form, result));
}
