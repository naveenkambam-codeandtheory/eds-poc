import { createOptimizedPicture } from '../../scripts/aem.js';

const BLOCK = 'hero-dark-overlay';

/**
 * Optimizes same-origin, non-SVG images; keeps external/SVG pictures as authored.
 * @param {Element} scope container holding pictures
 * @param {boolean} eager load eagerly (LCP candidate)
 */
function optimizePictures(scope, eager) {
  scope.querySelectorAll('picture > img').forEach((img) => {
    const url = new URL(img.src, window.location.href);
    if (url.origin !== window.location.origin || /\.svg$/i.test(url.pathname)) return;
    img.closest('picture').replaceWith(createOptimizedPicture(img.src, img.alt, eager, [
      { media: '(min-width: 900px)', width: '2000' },
      { width: '750' },
    ]));
  });
}

/**
 * True when a cell holds only picture(s) and no text or headings.
 * @param {Element} cell
 */
function isMediaCell(cell) {
  return !!cell.querySelector('picture')
    && !cell.querySelector('h1, h2, h3, h4, h5, h6, a')
    && !cell.textContent.trim();
}

/**
 * Tags eyebrow, decorative accent image and CTA paragraphs inside the content.
 * @param {Element} content
 */
function decorateContent(content) {
  const kids = [...content.children];
  const headingIdx = kids.findIndex((el) => /^H[1-6]$/.test(el.tagName));
  kids.forEach((el, idx) => {
    const beforeHeading = idx < headingIdx;
    if (el.tagName === 'P' && el.querySelector('picture') && !el.textContent.trim()) {
      // decorative accent (e.g. short bar image above the eyebrow)
      el.classList.add(`${BLOCK}-accent`);
      el.querySelectorAll('img').forEach((img) => {
        if (!img.alt) img.setAttribute('aria-hidden', 'true');
      });
      return;
    }
    if (el.tagName === 'P' && beforeHeading && !el.querySelector('a')) {
      el.classList.add(`${BLOCK}-eyebrow`);
      return;
    }
    const links = el.querySelectorAll('a');
    if (el.tagName === 'P' && links.length
      && [...links].map((a) => a.textContent).join('').trim() === el.textContent.trim()) {
      el.classList.add(`${BLOCK}-cta`);
    }
  });
}

/**
 * loads and decorates the block
 * @param {Element} block The block element
 */
export default function decorate(block) {
  const cells = [...block.querySelectorAll(':scope > div > div')];
  const mediaCell = cells.find(isMediaCell);

  const media = document.createElement('div');
  media.className = `${BLOCK}-media`;
  const content = document.createElement('div');
  content.className = `${BLOCK}-content`;

  if (mediaCell) media.append(...mediaCell.querySelectorAll('picture'));
  cells.filter((cell) => cell !== mediaCell).forEach((cell) => {
    content.append(...cell.childNodes);
  });

  // first section hero is the LCP candidate
  const section = block.closest('.section');
  const eager = !section || !section.previousElementSibling;
  optimizePictures(media, eager);
  optimizePictures(content, false);
  decorateContent(content);

  block.replaceChildren();
  if (media.children.length) {
    block.append(media);
  } else {
    block.classList.add('no-media');
  }
  if (content.childNodes.length) block.append(content);
}
